import {AsyncLocalStorage} from 'node:async_hooks';
import {setTimeout as delay} from 'node:timers/promises';
export const jobScope=new AsyncLocalStorage<AbortSignal>();
export function retryAfter(raw:string|null){
 if(!raw)return 0;
 const ms=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-Date.now();
 return isNaN(ms)?0:Math.max(0,ms);
}
export async function retry<T>(task:(remaining:number)=>Promise<T>,budget:number,
  classify:(e:unknown)=>number|null,max=2,sleep?:(ms:number)=>Promise<void>){
 const end=performance.now()+budget;
 for(let attempt=0;;attempt++){
   jobScope.getStore()?.throwIfAborted();
   const left=Math.ceil(end-performance.now());
   if(left<1)throw Error('deadline');
   try{return await task(left)}catch(e){
     const wait=classify(e);
     if(wait==null || attempt>=Math.min(max,2))throw e;
     const pause=Math.max(wait,Math.floor(Math.random()*500*2**attempt));
     if(performance.now()+pause>=end)throw e;
     if(sleep)await sleep(pause);
     else await delay(pause,undefined,{signal:jobScope.getStore()});
   }
 }
}
export function combined(signal:AbortSignal){
 const job=jobScope.getStore();
 return job?AbortSignal.any([job,signal]):signal;
}
