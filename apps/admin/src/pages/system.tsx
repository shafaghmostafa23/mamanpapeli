import React,{useEffect,useState} from 'react';
import {get} from '../api';
import {useAdmin} from '../app';
import {btnGhost} from '../ui';

type Snapshot={
 worker:string;queue:{active:number;oldestSeconds:number};free:number;rss:number;
 p50:number;p95:number;p99:number;count:number;errors:number;lagMs:number;
 media:{failed:number;bytes:number};rps:number;
 incidents:{at:number;id:string;status:number}[];
};
export default function System(){
 const {setTitle,toast}=useAdmin();
 const [data,set]=useState<Snapshot>();
 const [at,stamp]=useState('');
 const [offline,mark]=useState(false);
 const [tick,bump]=useState(0);
 useEffect(()=>setTitle('وضعیت سیستم','گزارش API و پردازش فایل'),[setTitle]);
 useEffect(()=>{
   let alive=true;
   let timer:number;
   async function load(){
     try{
       if(!document.hidden){
         const next=await get<Snapshot>('/system');
         if(alive){set(next);stamp(new Date().toLocaleTimeString('fa-IR'));mark(false)}
       }
     }catch{if(alive)mark(true)}
     finally{if(alive)timer=window.setTimeout(load,30000)}
   }
   void load();
   return ()=>{alive=false;clearTimeout(timer)};
 },[tick]);
 const cards=data?[
  ['پردازشگر PDF',data.worker==='stale'?'بدون پیام سلامت':data.worker==='online'?'فعال':'داخلی'],
  ['کارهای فعال',data.queue.active],['قدیمی‌ترین انتظار',data.queue.oldestSeconds+' ثانیه'],
  ['فضای آزاد دیسک',(data.free/2**30).toFixed(1)+' GiB'],['حافظهٔ API',Math.round(data.rss/2**20)+' MiB'],
  ['خطای ذخیره‌سازی',data.media.failed],['نرخ میانگین درخواست',data.rps.toFixed(1)+' در ثانیه'],
  ['درخواست و خطای سرور',data.count+' / '+data.errors],
  ['تأخیر حلقهٔ رویداد P99',data.lagMs+' ms'],
  ['زمان پاسخ P50 / P95 / P99',[data.p50,data.p95,data.p99].join(' / ')+' ms']
 ]:[];
 return <section dir="rtl">
   <button style={btnGhost} onClick={()=>bump(n=>n+1)}>به‌روزرسانی</button> {at&&'آخرین دریافت '+at}
   {offline&&<p role="alert">دریافت آمار ممکن نشد. داده‌های قبلی ممکن است قدیمی باشند.</p>}
   {!data&&!offline&&<p>در حال دریافت وضعیت…</p>}
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:12,marginBlock:18}}>
    {cards.map(([title,val])=><div key={title} style={{background:'white',padding:18,borderRadius:18,border:'1px solid #eee'}}>
     <div>{title}</div><strong dir="auto" style={{fontSize:18,display:'block',textAlign:'right'}}>{val}</strong>
    </div>)}
   </div>
   <p>صدک‌ها از حداکثر ۲۰۴۸ درخواست اخیر محاسبه می‌شوند. شمارنده‌های API از آخرین شروع سرویس هستند.</p>
   <h3>خطاهای اخیر سرور</h3>
   {data?.incidents.length===0&&<p>خطایی ثبت نشده است.</p>}
   {data?.incidents.map(i=><p key={i.id}>{new Date(i.at).toLocaleString('fa-IR')} · HTTP {i.status} <bdi>{i.id}</bdi>{' '}
     <button style={btnGhost} onClick={async()=>{
       try{await navigator.clipboard.writeText([new Date(i.at).toISOString(),i.status,i.id].join(' '));toast('شناسه و زمان خطا کپی شد')}
       catch{toast('شناسه را دستی کپی کنید')}
     }}>کپی برای پشتیبانی</button>
   </p>)}
 </section>
}
