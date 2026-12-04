// Cutting a picture from the PDF again: the area around it on its page, with a box the admin
// drags and resizes. The new picture is cut from the PDF itself (so it can also be made bigger).
// Pictures with no PDF behind them (uploaded by hand, older imports) can only be made smaller:
// those are cut in the browser.
import React, { useEffect, useRef, useState } from 'react';
import { ApiError, fileUrl, get, post, upload } from './api';
import { Dialog, btnGhost, btnPrimary } from './ui';

interface Box { x: number; y: number; x2: number; y2: number }
interface Ctx { image: string; ctx: Box; box: Box; fromPdf: boolean }
export interface CropResult { path: string; url: string; fw: number; fh: number }

const MAX_W = 700, MAX_H = 440;
type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export function CropDialog({ path, onSave, onClose }: { path: string; onSave: (r: CropResult) => void; onClose: () => void }) {
  const [c, setC] = useState<Ctx | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ g: Grip; x: number; y: number; b: Box } | null>(null);

  useEffect(() => {
    get<{ image: string; ctx: Box; box: Box }>('/crops/context?path=' + encodeURIComponent(path))
      .then((r) => (setC({ ...r, fromPdf: true }), setBox(r.box)))
      .catch(() => {
        // no PDF behind it: work on the picture itself
        const u = fileUrl('/uploads/' + path) ?? '';
        const im = new Image();
        im.onload = () => {
          const b = { x: 0, y: 0, x2: im.naturalWidth, y2: im.naturalHeight };
          setC({ image: u, ctx: b, box: b, fromPdf: false });
          setBox(b);
        };
        im.onerror = () => setErr('تصویر باز نشد.');
        im.src = u;
      });
  }, [path]);

  if (!c || !box)
    return (
      <Dialog title="کراپ تصویر" width={760} onClose={onClose} err={err}>
        <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#857685', fontSize: 13 }}>{err ? '' : 'در حال آماده‌سازی…'}</div>
      </Dialog>
    );

  // context units (PDF points or image pixels) → screen pixels
  const cw = c.ctx.x2 - c.ctx.x, ch = c.ctx.y2 - c.ctx.y;
  const k = Math.min(MAX_W / cw, MAX_H / ch, 4);
  const W = cw * k, H = ch * k;
  const px = (b: Box) => ({ left: (b.x - c.ctx.x) * k, top: (b.y - c.ctx.y) * k, width: (b.x2 - b.x) * k, height: (b.y2 - b.y) * k });
  const min = 4 / k;

  const down = (g: Grip) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { g, x: e.clientX, y: e.clientY, b: box };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / k, dy = (e.clientY - d.y) / k;
    let { x, y, x2, y2 } = d.b;
    if (d.g === 'move') {
      const w = x2 - x, h = y2 - y;
      x = Math.min(Math.max(c.ctx.x, x + dx), c.ctx.x2 - w);
      y = Math.min(Math.max(c.ctx.y, y + dy), c.ctx.y2 - h);
      x2 = x + w;
      y2 = y + h;
    } else {
      if (d.g.includes('w')) x = Math.min(Math.max(c.ctx.x, x + dx), x2 - min);
      if (d.g.includes('e')) x2 = Math.max(Math.min(c.ctx.x2, x2 + dx), x + min);
      if (d.g.includes('n')) y = Math.min(Math.max(c.ctx.y, y + dy), y2 - min);
      if (d.g.includes('s')) y2 = Math.max(Math.min(c.ctx.y2, y2 + dy), y + min);
    }
    setBox({ x, y, x2, y2 });
  };
  const up = () => void (drag.current = null);

  const save = async () => {
    setBusy(true);
    setErr(null);
    const fw = (box.x2 - box.x) / (c.box.x2 - c.box.x), fh = (box.y2 - box.y) / (c.box.y2 - c.box.y);
    try {
      if (c.fromPdf) {
        const r = await post<{ path: string; url: string }>('/crops/recut', { path, box });
        onSave({ ...r, fw, fh });
      } else {
        const im = imgRef.current!;
        const cv = document.createElement('canvas');
        cv.width = Math.round(box.x2 - box.x);
        cv.height = Math.round(box.y2 - box.y);
        cv.getContext('2d')!.drawImage(im, box.x, box.y, cv.width, cv.height, 0, 0, cv.width, cv.height);
        const blob = await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
        const r = await upload<{ path: string; url: string }>('/crops/upload', new File([blob], 'crop.png', { type: 'image/png' }));
        onSave({ ...r, fw, fh });
      }
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'کراپ ذخیره نشد.');
    } finally {
      setBusy(false);
    }
  };

  const r = px(box);
  const grip = (g: Grip, s: React.CSSProperties) => (
    <div onPointerDown={down(g)} style={{ position: 'absolute', width: 14, height: 14, borderRadius: 4, background: '#fff', boxShadow: '0 0 0 2px #C23174', ...s }} />
  );
  return (
    <Dialog
      title="کراپ تصویر"
      width={760}
      onClose={onClose}
      err={err}
      footer={
        <>
          <button onClick={onClose} style={btnGhost}>انصراف</button>
          <button onClick={() => setBox(c.box)} style={btnGhost}>برگشت به کادر اول</button>
          <button onClick={save} disabled={busy} style={{ ...btnPrimary, opacity: busy ? 0.5 : 1 }}>ذخیره‌ی کراپ</button>
        </>
      }
    >
      <div style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.8 }}>
        {c.fromPdf
          ? 'کادر رو بکش یا از گوشه‌ها و لبه‌هاش کوچیک و بزرگش کن. تصویر جدید از خود PDF با کیفیت کامل بریده می‌شه، پس می‌تونی کادر رو بزرگ‌تر هم بکنی.'
          : 'این تصویر از PDF نیومده؛ فقط می‌شه کوچیک‌ترش کرد. کادر رو از گوشه‌ها و لبه‌ها جابه‌جا کن.'}
      </div>
      <div dir="ltr" style={{ display: 'flex', justifyContent: 'center' }}>
        <div onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ position: 'relative', width: W, height: H, overflow: 'hidden', borderRadius: 10, background: '#fff', touchAction: 'none', userSelect: 'none' }}>
          <img ref={imgRef} src={c.image} crossOrigin="anonymous" alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: W, height: H }} />
          <div onPointerDown={down('move')} style={{ position: 'absolute', ...r, cursor: 'move', boxShadow: '0 0 0 9999px rgba(42,31,45,.45)', outline: '2px solid #C23174' }}>
            {grip('nw', { left: -7, top: -7, cursor: 'nwse-resize' })}
            {grip('ne', { right: -7, top: -7, cursor: 'nesw-resize' })}
            {grip('sw', { left: -7, bottom: -7, cursor: 'nesw-resize' })}
            {grip('se', { right: -7, bottom: -7, cursor: 'nwse-resize' })}
            {grip('n', { left: 'calc(50% - 7px)', top: -7, cursor: 'ns-resize' })}
            {grip('s', { left: 'calc(50% - 7px)', bottom: -7, cursor: 'ns-resize' })}
            {grip('w', { left: -7, top: 'calc(50% - 7px)', cursor: 'ew-resize' })}
            {grip('e', { right: -7, top: 'calc(50% - 7px)', cursor: 'ew-resize' })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
