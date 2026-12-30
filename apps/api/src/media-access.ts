import type {FastifyInstance} from 'fastify';
import type {DB} from './db.ts';
import {makeGuards,notFound,requireArea} from './core.ts';

export function protectUploads(app:FastifyInstance,db:DB) {
  const {staff}=makeGuards(db);
  app.addHook('onRequest',async(req,rep)=>{
    if(!req.routeOptions.url?.startsWith('/uploads/'))return;
    rep.header('cache-control','private, no-store');
    const key=(req.params as Record<string,string>)['*'] ?? '';
    if(!key || key.includes('/.') || /[%\\\x00]/.test(key) || key.split('/').some(x=>!x||x==='.'||x==='..'))throw notFound();
    const m=db.prepare('SELECT status FROM media WHERE path=?').get(key) as {status:string}|undefined;
    if(m&&m.status!=='ready')throw notFound();
    if(!/^(pdf|pdf-pages)\//i.test(key))return;
    await staff(req,rep);
    requireArea(req.staff!,'bank','full');
    const page=/^pdf-pages\/(\d+)\/[\w-]+\.(jpg|jpeg|png)$/.exec(key);
    const row=page?db.prepare('SELECT created_by FROM pdf_imports WHERE id=?').get(Number(page[1])):
      db.prepare('SELECT created_by FROM pdf_imports WHERE path=?').get(key);
    if(!row || ((row as {created_by:number}).created_by!==req.staff!.id && req.staff!.role!=='Owner')) throw notFound();
  });
}
