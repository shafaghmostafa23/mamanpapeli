import {HttpError} from './core.ts';
import {createHash} from 'node:crypto';
export function admission(){
 const store=new Map<string,{n:number,until:number}>();
 return (key:string,cap:number,now=Date.now())=>{
   const id=createHash('sha256').update(key).digest('hex');
   if(!cap){store.delete(id);return;}
   const first=store.get(id);
   if(first && first.until>now){
     if(++first.n>cap)throw new HttpError(429,'rate_limit','درخواست‌ها زیاد شده. یک دقیقه بعد دوباره امتحان کن.');
     return;
   }
   if(store.size>=8192){
     for(const [k,v] of store)if(v.until<=now)store.delete(k);
     if(store.size>=8192)throw new HttpError(429,'rate_limit','کمی بعد تلاش کن.');
   }
   store.set(id,{n:1,until:now+60000});
 };
}
