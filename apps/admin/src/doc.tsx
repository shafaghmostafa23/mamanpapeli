// Answers and explanations as the app shows them: headings, lists, tables, bold, pictures and
// formulas (format in shared/doc.ts). Used for previews in the panel.
import React from 'react';
import { boldParts, fa, parseDoc, stemParts, textBlocks } from '@mp/shared';
import { fileUrl } from './api';

/** one line: **bold**, isolated LTR math runs and [[img:…]] pictures */
export function DocLine({ text, scale = 0.8 }: { text: string; scale?: number }) {
  return (
    <>
      {textBlocks(text).map((b, i) =>
        b.k === 'img' ? (
          <img key={i} src={fileUrl('/uploads/' + b.path) ?? ''} alt={b.tex ? 'فرمول' : 'عکس'} style={b.h > 90 ? { width: b.w * scale, maxWidth: '100%', height: 'auto', display: 'block', margin: '4px 0' } : { width: b.w * scale, maxWidth: '100%', height: 'auto', display: 'inline-block', verticalAlign: 'middle', margin: '0 2px', mixBlendMode: 'multiply' }} />
        ) : (
          <React.Fragment key={i}>
            {boldParts(b.t).map((bp, k) => (
              <span key={k} style={bp.b ? { fontWeight: 800 } : undefined}>
                {stemParts(bp.t).map((p, j) => (p.ltr ? <span key={j} style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{p.t}</span> : p.t))}
              </span>
            ))}
          </React.Fragment>
        ),
      )}
    </>
  );
}

export function RichDoc({ text, size = 13, scale = 0.75 }: { text: string; size?: number; scale?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: size, lineHeight: 1.9, minWidth: 0 }}>
      {parseDoc(text).map((b, i) => {
        if (b.k === 'gap') return <div key={i} style={{ height: 4 }} />;
        if (b.k === 'hr') return <hr key={i} style={{ border: 0, borderTop: '1px solid rgba(42,31,45,.14)', margin: '4px 0', width: '100%' }} />;
        if (b.k === 'h') return <div key={i} style={{ fontSize: size + 1.5, fontWeight: 800, marginTop: i ? 4 : 0 }}><DocLine text={b.t} scale={scale} /></div>;
        if (b.k === 'li')
          return (
            <div key={i} style={{ display: 'flex', gap: 7, alignItems: 'flex-start' }}>
              {b.n == null ? <span style={{ flex: 'none', width: 6, height: 6, borderRadius: 3, background: '#7B52B0', marginTop: size * 0.95 - 3 }} /> : <b style={{ flex: 'none', color: '#7B52B0' }}>{fa(b.n)}.</b>}
              <span style={{ minWidth: 0 }}><DocLine text={b.t} scale={scale} /></span>
            </div>
          );
        if (b.k === 'table')
          return (
            <div key={i} style={{ overflowX: 'auto', maxWidth: '100%' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', background: '#fff', fontSize: size - 0.5, lineHeight: 1.7 }}>
                <tbody>
                  {b.rows.map((r, ri) => (
                    <tr key={ri} style={{ background: b.head && ri === 0 ? 'rgba(218,191,234,.45)' : ri % 2 ? 'rgba(42,31,45,.025)' : '#fff' }}>
                      {r.map((c, ci) => {
                        const C = b.head && ri === 0 ? 'th' : 'td';
                        return <C key={ci} style={{ border: '1px solid rgba(42,31,45,.14)', padding: '5px 8px', textAlign: 'right', verticalAlign: 'top', fontWeight: C === 'th' ? 700 : 400 }}><DocLine text={c} scale={scale} /></C>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        return <div key={i} style={{ whiteSpace: 'pre-wrap' }}><DocLine text={b.t} scale={scale} /></div>;
      })}
    </div>
  );
}
