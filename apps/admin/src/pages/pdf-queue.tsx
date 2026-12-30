import { useEffect, useState } from 'react';
import { fa } from '@mp/shared';
import { ApiError, get, post } from '../api';
import { linkBtn } from '../ui';

export interface JobStatus {
  id: number;
  file: string;
  status: 'cancelled' | 'cancelling' | 'queued' | 'processing' | 'extracted' | 'failed' | 'committed';
  queuePosition: number | null;
  progress: { total:number; done:number; failed:number } | null;
  error: string | null;
}
export interface Recent extends JobStatus {
  created_at: string;
  lesson: string | null;
  questions: number | null;
}

const row = { display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' as const };
const active = (j:JobStatus) => ['queued','processing','cancelling'].includes(j.status);
const date = new Intl.DateTimeFormat('fa-IR', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });

export function Meter({label, value}:{label:string; value:number}) {
  return <div style={{width:'100%',display:'grid',gap:5}}>
    <div style={{...row,justifyContent:'space-between',fontSize:12}}>
      <span>{label}</span><strong>{fa(value)}٪</strong>
    </div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
      style={{background:'#EEE6ED',height:6,borderRadius:6,overflow:'hidden'}}>
      <div style={{width:value+'%',height:'100%',background:'#C23174',borderRadius:6,transition:'width .3s ease'}} />
    </div>
  </div>;
}

export function FileStatus({job, refresh}:{job:JobStatus; refresh?:()=>void}) {
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState(false);
  const {status,progress:p,queuePosition:pos} = job;
  useEffect(()=>{ if (!active(job)) setStopping(false); },[job]);
  const canStop = !stopping && (status === 'queued' || status === 'processing');
  const action = status === 'queued' ? 'خروج از صف' : 'لغو پردازش';
  const label = {
    queued: 'در صف' + (pos ? ' · نوبت فعلی ' + fa(pos) : ''),
    processing: p && p.done >= p.total ? 'آماده‌سازی سؤال‌ها و شکل‌ها' : 'در حال خواندن صفحه‌ها',
    cancelling:'در حال توقف پردازش…', cancelled:'لغو شد', failed:'پردازش ناموفق',
    committed:'ثبت شد', extracted:'آمادهٔ بررسی',
  }[status];
  const stop = async () => {
    setSending(true);
    setError('');
    try {
      await post('/pdf-imports/'+job.id+'/cancel');
      setStopping(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'لغو انجام نشد. دوباره تلاش کن.');
    } finally {
      setSending(false);
      setConfirm(false);
      refresh?.();
    }
  };
  const color = status === 'extracted' ? '#14695D' : status === 'failed' ? '#9A2E48' : active(job) ? '#A11F5C' : '#675B68';
  return <div style={{display:'grid',gap:8,width:'100%',fontSize:13}}>
    <div style={{...row,justifyContent:'space-between'}}>
      <strong role="status" style={{color,background:color+'0D',padding:'4px 10px',borderRadius:10}}>{stopping && active(job) ? 'در حال توقف…' : label}</strong>
      {canStop && !confirm && <button type="button" style={{...linkBtn,color:'#96304A'}} onClick={()=>setConfirm(true)}>{action}</button>}
    </div>
    {p && p.total > 0 && active(job) && <Meter
      label={fa(p.done)+' از '+fa(p.total)+' صفحه بررسی شده'}
      value={Math.min(100,Math.floor(p.done*100/p.total))} />}
    {p && p.failed > 0 && <div style={{color:'#9A2E48'}}>{fa(p.failed)} صفحه خوانده نشد. با فایل اصلی مقایسه کن.</div>}
    {canStop && confirm && <div style={{padding:12,background:'#FFF5F6',borderRadius:10,lineHeight:1.9}}>
      {status==='queued' ? 'این فایل از صف خارج شود؟' : 'پردازش این فایل متوقف شود؟'} فایل و سؤال‌های بانک پاک نمی‌شوند. می‌توانی دوباره شروع کنی.
      <div style={row}>
        <button type="button" style={linkBtn} disabled={sending} onClick={()=>void stop()}>{sending ? 'در حال ارسال…' : 'بله، '+action}</button>
        <button type="button" style={{...linkBtn,color:'#504451'}} disabled={sending} onClick={()=>setConfirm(false)}>انصراف</button>
      </div>
    </div>}
    {error && <div role="alert" style={{color:'#9A2E48'}}>{error}</div>}
  </div>;
}

export function PdfQueue({openFile}:{openFile:(item:Recent)=>void}) {
  const [files,setFiles] = useState<Recent[]>([]);
  const [expanded,setExpanded] = useState<boolean>();
  const [failed,setFailed] = useState(false);
  const [revision,setRevision] = useState(0);
  const refresh = () => setRevision(n=>n+1);
  useEffect(()=>{
    let valid = true;
    let timer:ReturnType<typeof setTimeout>;
    async function update() {
      let delay = 4000;
      try {
        const list = await get<Recent[]>('/pdf-imports');
        if (!valid) return;
        setFiles(list);
        setFailed(false);
        setExpanded(prev=>prev ?? list.some(active));
        if (!list.some(active)) delay = 15000;
      } catch {
        if (valid) setFailed(true);
      }
      if (valid) timer = setTimeout(update,delay);
    }
    void update();
    return ()=>{ valid=false; clearTimeout(timer); };
  },[revision]);
  if (!files.length && !failed) return null;
  const count = files.filter(active).length;
  return <section style={{background:'#FAF6F9',borderRadius:16,padding:12,fontSize:13}}>
    <button type="button" aria-expanded={!!expanded} style={{...linkBtn,...row,color:'#392B3B',width:'100%'}} onClick={()=>setExpanded(!expanded)}>
      <span aria-hidden>{expanded ? '▾' : '◂'}</span> فایل‌های اخیر من ({fa(files.length)})
      <span style={{color:'#A11F5C',marginInlineStart:'auto'}}>{failed ? 'وضعیت نامشخص' : count ? fa(count)+' فایل فعال' : 'صف من خالی است'}</span>
    </button>
    {failed && <div role="alert">وضعیت به‌روز نشد. <button style={linkBtn} onClick={refresh}>تلاش دوباره</button></div>}
    {expanded && <>
      <p style={{color:'#685B6B',fontSize:12,lineHeight:1.9,margin:'6px 0 10px'}}>هر بار یک فایل پردازش می‌شود. نوبت بین ادمین‌ها می‌چرخد. بعد از ارسال می‌توانی پنجره را ببندی و از همین‌جا ادامه بدهی.</p>
      <div style={{maxHeight:300,overflowY:'auto',display:'grid',gap:10}}>
        {files.map(f=><article key={f.id} style={{background:'white',border:'1px solid #ECE4EA',borderRadius:12,padding:12,display:'grid',gap:8,overflowWrap:'anywhere',minWidth:0}}>
          <bdi dir="auto" style={{fontWeight:600,lineHeight:1.7,textAlign:'right'}}>{f.file}</bdi>
          <div style={{...row,color:'#6E5F6F',fontSize:12}}>
            <span>شماره {fa(f.id)}</span><time dateTime={f.created_at}>{date.format(new Date(f.created_at))}</time>
            {f.lesson && <span>{f.lesson}</span>}
            {f.progress && <span>{fa(f.progress.total)} صفحه</span>}
            {f.questions != null && <span>{fa(f.questions)} سؤال</span>}
          </div>
          <FileStatus job={f} refresh={refresh}/>
          {f.error && <div style={{color:'#9A2E48'}}>{f.error}</div>}
          {f.status !== 'cancelling' && <button type="button" style={{...linkBtn,justifySelf:'start'}} onClick={()=>openFile(f)}>
            {f.status==='cancelled' ? 'شروع دوباره' : f.status==='failed' ? 'تلاش دوباره' : f.status==='extracted' ? 'بررسی سؤال‌ها' : 'نمایش جزئیات'}
          </button>}
        </article>)}
      </div>
    </>}
  </section>;
}
