import { useEffect, useState } from 'react';
import { fa } from '@mp/shared';
import { openDocument, ApiError, del, fileUrl, get, post } from '../api';
import { linkBtn } from '../ui';

export interface JobStatus {
  history?: {status:JobStatus['status'];at:number}[];
  id: number;
  file: string;
  status: 'cancelled' | 'cancelling' | 'queued' | 'processing' | 'extracted' | 'failed' | 'committed' | 'rejected';
  queuePosition: number | null;
  progress: { total:number; done:number; failed:number } | null;
  error: string | null;
}
export interface Recent extends JobStatus {
  original:string|null;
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
  const labels = {
    queued: 'در صف' + (pos ? ' · نوبت فعلی ' + fa(pos) : ''),
    processing: p && p.done >= p.total ? 'آماده‌سازی سؤال‌ها و شکل‌ها' : 'در حال خواندن صفحه‌ها',
    cancelling:'در حال توقف پردازش…', cancelled:'لغو شد', failed:'پردازش ناموفق',
    committed:'ثبت در بانک', extracted:'در انتظار تأیید', rejected:'رد شد',
  };
  const label=labels[status];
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
  const color = status === 'extracted' ? '#85510A' : status === 'committed' ? '#14695D' : status === 'failed' ? '#9A2E48' : active(job) ? '#A11F5C' : '#675B68';
  return <div style={{display:'grid',gap:8,width:'100%',fontSize:13}}>
    <div style={{...row,justifyContent:'space-between'}}>
      <strong role="status" style={{color,background:color+'0D',padding:'4px 10px',borderRadius:10}}>{stopping && active(job) ? 'در حال توقف…' : label}</strong>
      {canStop && !confirm && <button type="button" style={{...linkBtn,color:'#96304A'}} onClick={()=>setConfirm(true)}>{action}</button>}
    </div>
    {!!job.history?.length && <details>
      <summary style={{cursor:'pointer'}}>تاریخچهٔ فایل</summary>
      <ol>{job.history.map(({status:s,at},i)=><li key={i}>
        {date.format(at*1000)} · {s==='queued'?'در صف':s==='processing'?'شروع پردازش':labels[s]}
      </li>)}</ol>
    </details>}
    {p && p.total > 0 && status === 'processing' && <Meter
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

type Action = 'reject' | 'delete';
const tabs = { all:'همه', active:'صف و پردازش', pending:'در انتظار تأیید', closed:'بسته‌شده' };
type Group = keyof typeof tabs;
type Result = { files:Recent[]; counts:Record<Group,number>; limit:number };
const button = {...linkBtn,fontSize:12.5,borderRadius:9,padding:'0 10px',height:36};
const primary = {...button,background:'#C23174',color:'#fff'};
const neutral = {...button,background:'#F4F0F4',color:'#4E4250'};

export function Decision({job,action,done,cancel}:{
  job:JobStatus; action:Action; done:(message:string)=>void; cancel:()=>void;
}) {
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const erase = action==='delete';
  async function submit() {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      const url = '/pdf-imports/'+job.id;
      if (erase) {
        const result = await del<{cleanupPending:boolean}>(url+'?status='+job.status);
        done(result.cleanupPending ? 'رکورد حذف شد. پاک‌سازی فایل‌ها دوباره انجام می‌شود.' : 'فایل و نتیجهٔ پردازش آن حذف شدند.');
      } else {
        await post(url+'/reject');
        done('فایل رد شد. از «بسته‌شده» می‌توانی دوباره شروع کنی.');
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'درخواست انجام نشد. دوباره تلاش کن.');
      setSending(false);
    }
  }
  return <div role="group" aria-label={erase?'تأیید حذف دائمی':'تأیید رد فایل'} style={{display:'grid',gap:9,lineHeight:1.9,padding:14,borderRadius:12,background:erase?'#FFF2F3':'#FFF8ED'}}>
    <strong style={{overflowWrap:'anywhere'}}>{erase?'حذف دائمی':'رد فایل'} شماره {fa(job.id)} · <bdi>{job.file}</bdi></strong>
    <div>{erase ? 'این کار برگشت ندارد. PDF، نتیجهٔ پردازش و عکس‌های اختصاصی آن پاک می‌شوند. برای شروع دوباره باید فایل را دوباره بفرستی.' :
      'هیچ سؤالی وارد بانک نمی‌شود. ویرایش‌های ثبت‌نشده از دست می‌روند. فایل برای شروع دوباره در «بسته‌شده» می‌ماند.'}</div>
    {error && <div role="alert" style={{color:'#9A2E48'}}>{error}</div>}
    <div style={row}>
      <button type="button" disabled={sending} style={neutral} onClick={cancel}>انصراف</button>
      <button type="button" disabled={sending} style={{...primary,background:'#A52843'}} onClick={()=>void submit()}>
        {sending?'در حال انجام…':erase?'بله، برای همیشه حذف کن':'بله، فایل را رد کن'}
      </button>
    </div>
  </div>;
}

function FileRow({job:f,openFile,refresh}:{job:Recent;openFile:(item:Recent)=>void;refresh:(message?:string)=>void}) {
  const [action,setAction] = useState<Action|null>(null);
  const pending = f.status==='extracted';
  const retry = ['cancelled','failed','rejected'].includes(f.status);
  const removable = pending || retry || f.status==='queued';
  const open = pending ? (f.questions ? 'بررسی و تأیید' : null) : retry ? (f.progress ? 'شروع دوباره' : null) : active(f) ? 'نمایش جزئیات' : null;
  const dateValue = new Date(f.created_at);
  const url = fileUrl(f.original);
  return <article style={{padding:'14px 4px',display:'grid',gap:8,borderBottom:'1px solid #EEE7ED',minWidth:0,overflowWrap:'anywhere'}}>
    <div style={{...row,flexWrap:'nowrap'}}>
      <span aria-hidden style={{color:'#B22962',background:'#FCEBF3',borderRadius:10,padding:'10px 8px',fontWeight:800,fontSize:11}}>PDF</span>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:13.5,fontWeight:700,lineHeight:1.7}}><bdi>{f.file}</bdi></div>
        <div style={{...row,color:'#6E5F6F',fontSize:12,gap:'3px 10px'}}>
          <span>شماره {fa(f.id)}</span>
          {Number.isFinite(dateValue.getTime()) && <time dateTime={f.created_at}>{date.format(dateValue)}</time>}
          {f.lesson && <span>{f.lesson}</span>}
          {f.progress && <span>{fa(f.progress.total)} صفحه</span>}
          {f.questions != null && <span>{fa(f.questions)} سؤال</span>}
        </div>
      </div>
    </div>
    {action ? <Decision job={f} action={action} cancel={()=>setAction(null)} done={msg=>{ setAction(null); refresh(msg); }}/> : <>
      <FileStatus job={f} refresh={()=>refresh()}/>
      {pending && !f.questions && <div>سؤالی پیدا نشد. فایل اصلی را بررسی کن و در صورت نیاز، آن را رد کن.</div>}
      {f.error && <div style={{color:'#9A2E48'}}>{f.error}</div>}
      {f.status==='cancelling' && <small>بعد از توقف، می‌توانی فایل را از «بسته‌شده» حذف کنی.</small>}
      <div style={{...row,gap:6}}>
        {open && f.status!=='cancelling' && <button type="button" style={pending ? primary : neutral} onClick={()=>openFile(f)}>{open}</button>}
        {url && <a onClick={e=>void openDocument(e,url)} href={url} target="_blank" rel="noopener noreferrer" style={{...button,textDecoration:'none'}}>مشاهده PDF ↗</a>}
        {pending && <button type="button" style={neutral} onClick={()=>setAction('reject')}>رد فایل</button>}
        {removable && <button type="button" style={{...button,color:'#992538',marginInlineStart:'auto'}} onClick={()=>setAction('delete')}>حذف دائمی</button>}
      </div>
    </>}
  </article>;
}

export function PdfQueue({openFile}:{openFile:(item:Recent)=>void}) {
  const [result,setResult] = useState<Result>();
  const [expanded,setExpanded] = useState<boolean>();
  const [group,setGroup] = useState<Group>('all');
  const [page,setPage] = useState(1);
  const [notice,setNotice] = useState('');
  const [failed,setFailed] = useState(false);
  const [revision,setRevision] = useState(0);
  const refresh = (message='') => { setNotice(message); setRevision(n=>n+1); };
  useEffect(()=>{
    let valid = true;
    let timer:ReturnType<typeof setTimeout>;
    async function update() {
      let delay=4000;
      try {
        const data = await get<Result>('/pdf-imports?group='+group+'&page='+page);
        if (!valid) return;
        if (!data.files.length && page>1) { setPage(page-1); return; }
        setResult(data);
        setFailed(false);
        setExpanded(prev=>prev ?? data.counts.active>0);
        if (!data.counts.active) delay=20000;
      } catch { if (valid) setFailed(true); }
      if (valid) timer=setTimeout(update,delay);
    }
    void update();
    return ()=>{ valid=false; clearTimeout(timer); };
  },[revision,group,page]);
  const counts=result?.counts;
  const pages=result ? Math.ceil(result.counts[group]/result.limit) : 0;
  const navigate = (g:Group,n:number)=>{
    setGroup(g); setPage(n); setNotice(''); setResult(undefined);
  };
  if (!counts && !expanded && !failed) return null;
  return <section style={{border:'1px solid #EDE1EA',borderRadius:16,fontSize:13,overflow:'hidden'}}>
    <button type="button" aria-expanded={!!expanded} style={{...linkBtn,...row,height:'auto',padding:'12px 14px',color:'#392B3B',width:'100%',background:'#FAF6F9'}} onClick={()=>setExpanded(!expanded)}>
      <span aria-hidden>{expanded ? '▾' : '◂'}</span> فایل‌های من
      {counts && <span style={{color:'#A11F5C',fontSize:12,marginInlineStart:'auto'}}>{fa(counts.active)} فعال · {fa(counts.pending)} در انتظار تأیید</span>}
    </button>
    {failed && <div role="alert" style={{padding:10}}>وضعیت به‌روز نشد. <button style={linkBtn} onClick={()=>refresh()}>تلاش دوباره</button></div>}
    {notice && <div role="status" style={{padding:10,color:'#14695D'}}>{notice}</div>}
    {expanded && <div style={{padding:'8px 12px'}}>
      <div style={{...row,gap:4}}>
        {(Object.keys(tabs) as Group[]).map(g=><button type="button" key={g} aria-pressed={group===g} onClick={()=>navigate(g,1)}
          style={{...button,background:g===group?'#FCEBF3':'transparent',color:g===group?'#A11F5C':'#6E5F6F'}}>
          {tabs[g]} {counts && fa(counts[g])}
        </button>)}
      </div>
      <div key={group+page} style={{maxHeight:350,overflowY:'auto'}}>
        {!result ? <p>در حال دریافت…</p> : result.files.length ? result.files.map(f=>
          <FileRow key={f.id+f.status} job={f} openFile={openFile} refresh={refresh}/>
        ) : <p style={{textAlign:'center',color:'#6E5F6F'}}>فایلی در این بخش نیست.</p>}
      </div>
      {pages>1 && <div style={{...row,justifyContent:'space-between',paddingTop:6}}>
        <button type="button" style={neutral} disabled={page===1} onClick={()=>navigate(group,page-1)}>قبلی</button>
        <span>صفحه {fa(page)} از {fa(pages)}</span>
        <button type="button" style={neutral} disabled={page>=pages} onClick={()=>navigate(group,page+1)}>بعدی</button>
      </div>}
    </div>}
  </section>;
}
