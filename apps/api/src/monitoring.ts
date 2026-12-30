import {statfs} from 'node:fs/promises';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import type {FastifyInstance} from 'fastify';
import type {DB} from './db.ts';
import {makeGuards} from './core.ts';
export function monitor(app:FastifyInstance,db:DB,root:string,external:boolean){
 const lag=monitorEventLoopDelay({resolution:50});
 lag.enable();
 const started=Date.now(), times:number[]=[];
 let count=0, errors=0;
 const incidents:{id:string;at:number;status:number}[]=[];
 app.addHook('onClose',async()=>{lag.disable()});
 app.addHook('onRequest',async(req,rep)=>{
   rep.header('x-request-id',req.id);
   if(req.url.startsWith('/api/')) rep.header('cache-control','private, no-store');
 });
 app.addHook('onResponse',async(req,rep)=>{
   if(req.staff && !['GET','HEAD','OPTIONS'].includes(req.method) && req.routeOptions.url){
     try{
       db.prepare('INSERT INTO audit_event(actor,operation,request_id,status) VALUES(?,?,?,?)')
         .run(req.staff.id,req.method+' '+req.routeOptions.url,req.id,rep.statusCode);
     }catch{app.log.warn({requestId:req.id},'audit unavailable')}
   }
   times[count++%2048]=rep.elapsedTime;
   if(rep.statusCode>=500){
     errors++;
     incidents.unshift({id:req.id,at:Date.now(),status:rep.statusCode});
     if(incidents.length>50) incidents.pop();
   }
   if(rep.statusCode>=400 || rep.elapsedTime>300)
     app.log.info({requestId:req.id,route:req.routeOptions.url,method:req.method,status:rep.statusCode,ms:Math.round(rep.elapsedTime)},'request');
 });
 async function health(){
   const disk=await statfs(root);
   const free=disk.bavail*disk.bsize;
   const queue=db.prepare(`SELECT count(*) active,
    coalesce(max(unixepoch()-unixepoch(created_at)) FILTER (WHERE status='queued'),0) oldestSeconds
    FROM pdf_imports WHERE status IN ('queued','processing','cancelling')`).get();
   const beat=db.prepare('SELECT seen FROM worker_health WHERE id=1').get() as {seen:number}|undefined;
   return {ok:free>256*1024**2,free,queue,worker:external?(beat&&Date.now()-beat.seen<45000?'online':'stale'):'embedded'};
 }
 app.get('/api/v1/ready',async(_,rep)=>{
   try {if((await health()).ok)return {ok:true}}catch{}
   return rep.code(503).send({ok:false});
 });
 app.get('/api/v1/admin/system',{preHandler:makeGuards(db).staff},async(req,rep)=>{
   if(req.staff?.role!=='Owner')return rep.code(403).send({error:'forbidden'});
   const sorted=[...times].sort((a,b)=>a-b);
   const pct=(n:number)=>Math.round(sorted[Math.ceil(n*sorted.length)-1]??0);
   const media=db.prepare("SELECT count(*) FILTER(WHERE status='failed') failed,coalesce(sum(size) FILTER(WHERE status='ready'),0) bytes FROM media").get();
   return {...await health(),media,count,errors,incidents,rps:count*1000/Math.max(1,Date.now()-started),
     p50:pct(.5),p95:pct(.95),p99:pct(.99),lagMs:Math.round(lag.percentile(99)/1e6),
     rss:process.memoryUsage().rss,cpu:process.cpuUsage()};
 });
}
