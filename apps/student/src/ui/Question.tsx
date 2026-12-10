// Question body shared by the exam session and the review screen.
import React from 'react';
import { Image, Platform, ScrollView, Text, View } from 'react-native';
import { C, STATEMENT_LABELS, boldParts, fa, parseDoc, fitFontSize, optionColumns, parseOption, stemParts, textBlocks, type DifficultyView, type ImgRef, type OptionValue, type QuestionDTO } from '@mp/shared';
import { fileUrl } from '../api';
import { FAMILY, Icon, T, type Weight } from './base';

/** A formula or small picture cut from the PDF, shown at its own size (never wider than the card). */
export function InlineImg({ img, scale = 1 }: { img: ImgRef; scale?: number }) {
  const u = fileUrl('/uploads/' + img.path);
  if (!u) return null;
  return (
    <Image
      source={{ uri: u }}
      accessibilityLabel="فرمول"
      style={{ width: img.w * scale, maxWidth: '100%', aspectRatio: img.w / Math.max(1, img.h), alignSelf: 'flex-start', ...(Platform.OS === 'web' ? ({ mixBlendMode: 'multiply' } as object) : null) }}
      resizeMode="contain"
    />
  );
}

/** A formula cut from the PDF, sitting inside a line of text like a word (scaled with the text). */
function ImgInText({ img, scale }: { img: ImgRef; scale: number }) {
  const u = fileUrl('/uploads/' + img.path);
  if (!u) return null;
  const w = img.w * scale, h = img.h * scale;
  const pic = <Image source={{ uri: u }} accessibilityLabel="فرمول" style={{ width: w, height: h, maxWidth: '100%' }} resizeMode="contain" />;
  if (Platform.OS !== 'web') return pic;
  // web: an inline box in the text flow, centred on the line
  // multiply: the crop's white paper disappears on tinted cards
  return <View style={{ display: 'inline-flex' as never, verticalAlign: 'middle', width: w, maxWidth: '100%', height: h, marginHorizontal: 2, mixBlendMode: 'multiply' } as never}>{pic}</View>;
}

/** pictures taller than this (at the base size) are figures on their own line, not inline formulas */
const INLINE_MAX_H = 90;

/** Text with inline formula pictures; big pictures break out onto their own line. */
function Flow({ text, s, w, lh, emph, md, c }: { text: string; s: number; w: Weight; lh: number; emph?: boolean; md?: boolean; c?: string }) {
  const blocks = textBlocks(text);
  const groups: (typeof blocks)[] = [[]];
  for (const b of blocks) {
    if (b.k === 'img' && b.h > INLINE_MAX_H) groups.push([b], []);
    else groups[groups.length - 1]!.push(b);
  }
  const out = groups.filter((g) => g.length);
  const para = (g: typeof blocks, key: number) => {
    if (g.length === 1 && g[0]!.k === 'img' && g[0]!.h > INLINE_MAX_H) return <InlineImg key={key} img={g[0]!} scale={s / 16} />;
    return (
      <T key={key} s={s} w={w} lh={lh} c={c} style={{ flexShrink: 1 }}>
        {g.map((b, i) =>
          b.k === 'img' ? (
            <ImgInText key={i} img={b} scale={s / 16} />
          ) : (
            (md ? boldParts(b.t) : [{ t: b.t, b: false }]).map((bp, k) => (
            <Text key={i + '/' + k} style={bp.b ? { fontFamily: FAMILY[800] } : undefined}>{stemParts(bp.t).map((p, j) =>
              p.em && emph ? (
                <Text key={i + '.' + j} style={{ fontFamily: FAMILY[800], textDecorationLine: 'underline' }}>{p.t}</Text>
              ) : p.ltr ? (
                <Text key={i + '.' + j}>{'⁦' + p.t.replace(/ /g, ' ') + '⁩'}</Text>
              ) : (
                <Text key={i + '.' + j}>{(i && j === 0 && !/^\s/.test(p.t) ? ' ' : '') + p.t}</Text>
              ),
            )}</Text>
            ))
          ),
        )}
      </T>
    );
  };
  if (out.length === 1) return para(out[0]!, 0);
  return <View style={{ gap: 6 }}>{out.map(para)}</View>;
}

/** Answers and explanations: headings, lists, tables, bold, pictures and formulas (see shared/doc.ts). */
export function RichBlock({ text, s, lh = 1.95 }: { text: string; s: number; lh?: number }) {
  const blocks = parseDoc(text);
  return (
    <View style={{ gap: 4 }}>
      {blocks.map((b, i) => {
        if (b.k === 'gap') return <View key={i} style={{ height: s * 0.4 }} />;
        if (b.k === 'hr') return <View key={i} style={{ height: 1, backgroundColor: 'rgba(42,31,45,.12)', marginVertical: 6 }} />;
        if (b.k === 'h') return <View key={i} style={{ marginTop: i ? 6 : 0 }}><Flow text={b.t} s={s + 1.5} w={800} lh={1.7} md /></View>;
        if (b.k === 'li')
          return (
            <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              {b.n == null ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.lilacDeep, marginTop: s * lh * 0.5 - 3 }} /> : <T s={s} w={700} lh={lh} c={C.lilacDeep}>{fa(b.n)}.</T>}
              <View style={{ flex: 1, minWidth: 0 }}><Flow text={b.t} s={s} w={400} lh={lh} md /></View>
            </View>
          );
        if (b.k === 'table') return <DocTable key={i} rows={b.rows} head={b.head} s={s - 1} />;
        return <Flow key={i} text={b.t} s={s} w={400} lh={lh} md />;
      })}
    </View>
  );
}

/** a table inside an answer; scrolls sideways when it is wider than the card */
function DocTable({ rows, head, s }: { rows: string[][]; head: boolean; s: number }) {
  const cols = rows[0]?.length ?? 1;
  const narrow = cols <= 3;
  const body = (
    <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(42,31,45,.14)', backgroundColor: '#fff', ...(narrow ? null : { minWidth: cols * 110 }) }}>
      {rows.map((r, i) => {
        const h = head && i === 0;
        return (
          <View key={i} style={{ flexDirection: 'row', backgroundColor: h ? 'rgba(218,191,234,.45)' : i % 2 ? 'rgba(42,31,45,.025)' : '#fff', borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(42,31,45,.1)' }}>
            {r.map((c, j) => (
              <View key={j} style={{ flex: 1, minWidth: 0, paddingVertical: 7, paddingHorizontal: 8, borderLeftWidth: j < r.length - 1 ? 1 : 0, borderLeftColor: 'rgba(42,31,45,.1)' }}>
                <Flow text={c || ' '} s={s} w={h ? 700 : 400} lh={1.7} md />
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
  if (narrow) return <View style={{ marginVertical: 4 }}>{body}</View>;
  return <ScrollView horizontal showsHorizontalScrollIndicator style={{ marginVertical: 4 }} contentContainerStyle={{ flexGrow: 1 }}>{body}</ScrollView>;
}

/** Stem with auto-emphasised negative words, isolated LTR math runs and formulas inside the sentence. */
export function Stem({ text, s, w }: { text: string; s: number; w: Weight }) {
  if (textBlocks(text).some((b) => b.k === 'img')) return <Flow text={text} s={s} w={w} lh={2} emph />;
  return <StemText text={text} s={s} w={w} />;
}

function StemText({ text, s, w }: { text: string; s: number; w: Weight }) {
  return (
    <T s={s} w={w} lh={2}>
      {stemParts(text).map((p, i) =>
        p.em ? (
          <Text key={i} style={{ fontFamily: FAMILY[800], textDecorationLine: 'underline' }}>{p.t}</Text>
        ) : p.ltr ? (
          // U+2066 LEFT-TO-RIGHT ISOLATE … U+2069; non-breaking spaces keep the run on one line
          <Text key={i}>{'⁦' + p.t.replace(/ /g, ' ') + '⁩'}</Text>
        ) : (
          <Text key={i}>{p.t}</Text>
        ),
      )}
    </T>
  );
}

export function Statements({ list, s }: { list: string[]; s: number }) {
  if (!list.length) return null;
  return (
    <View style={{ gap: 6, marginTop: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,.6)', borderWidth: 1, borderColor: C.glassBorder }}>
      {list.map((t, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          <T s={s} w={700} c={C.lilacDeep} lh={1.9}>{STATEMENT_LABELS[i]})</T>
          <View style={{ flex: 1 }}><Flow text={t} s={s} w={400} lh={1.9} /></View>
        </View>
      ))}
    </View>
  );
}

export function Figure({ url }: { url: string | null }) {
  const u = fileUrl(url);
  if (!u) return null;
  return (
    <View style={{ marginTop: 12, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(42,31,45,.06)', padding: 12 }} accessibilityRole="image" accessibilityLabel="شکل سؤال">
      <Image source={{ uri: u }} style={{ width: '100%', height: 200 }} resizeMode="contain" />
    </View>
  );
}

/**
 * Stacked fraction or option text. Long options get the largest size that keeps them within three
 * lines (never below 82% of the normal size).
 */
export function OptionText({ o, s: base, w = 500, lh = 1.7 }: { o: OptionValue; s: number; w?: Weight; lh?: number }) {
  const p = parseOption(o);
  const [width, setWidth] = React.useState(0);
  const s = p.frac ? base : fitFontSize(p.text, width, base, Math.round(base * 0.82 * 2) / 2);
  const onLayout = (e: { nativeEvent: { layout: { width: number } } }) => {
    const v = Math.round(e.nativeEvent.layout.width);
    if (Math.abs(v - width) > 4) setWidth(v);
  };
  if (p.frac)
    return (
      <View style={{ alignItems: 'center', alignSelf: 'flex-start' }}>
        <T s={15} w={600} lh={1.25} style={{ paddingHorizontal: 6 }}>{p.num}</T>
        <View style={{ alignSelf: 'stretch', height: 1.5, backgroundColor: C.ink, borderRadius: 1 }} />
        <T s={15} w={600} lh={1.25} style={{ paddingHorizontal: 6 }}>{p.den}</T>
      </View>
    );
  const blocks = textBlocks(p.text);
  if (blocks.length === 1 && blocks[0]!.k === 'text' && /[\u0600-\u06FF]/.test(p.text) && /[A-Za-z₀-₉⁰-⁹]/.test(p.text))
    return (
      <View onLayout={onLayout} style={{ flexShrink: 1, flexGrow: 1 }}>
        <IsolatedText text={p.text} s={s} w={w} lh={lh} />
      </View>
    );
  if (blocks.some((b) => b.k === 'img'))
    return (
      <View onLayout={onLayout} style={{ flexShrink: 1, flexGrow: 1 }}>
        <Flow text={p.text} s={s} w={w} lh={lh} />
      </View>
    );
  // an option with no Persian letters («ΔP = ΔP' > ΔP''») is a left-to-right run: isolate it so
  // its trailing marks don't jump to the other end
  const t = /[\u0600-\u06FF]/.test(p.text.replace(/[۰-۹٫،]/g, '')) ? p.text : '⁦' + p.text + '⁩';
  return (
    <View onLayout={onLayout} style={{ flexShrink: 1, flexGrow: 1 }}>
      <T s={s} w={w} lh={lh}>{t}</T>
    </View>
  );
}

/** Persian text with each Latin / formula run isolated left-to-right. */
function IsolatedText({ text, s, w, lh }: { text: string; s: number; w: Weight; lh: number }) {
  return (
    <T s={s} w={w} lh={lh} style={{ flexShrink: 1 }}>
      {stemParts(text).map((p, i) => <Text key={i}>{p.ltr ? '⁦' + p.t + '⁩' : p.t}</Text>)}
    </T>
  );
}

/** Source chip, topic chip, question-source chip and the difficulty dots. */
export function QuestionMeta({ q, src, diff }: { q: QuestionDTO; src: string; diff: DifficultyView | null }) {
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <View style={{ backgroundColor: 'rgba(255,255,255,.75)', borderWidth: 1, borderColor: C.glassBorder, paddingVertical: 5, paddingHorizontal: 12, borderRadius: 10 }}>
          <T s={12.5} w={700} c={C.body2}>{src}</T>
        </View>
        {q.topic || q.chapter ? (
          <View style={{ backgroundColor: 'rgba(187,231,225,.5)', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 10 }}>
            <T s={12} w={600} c={C.mintDeep}>{q.topic || q.chapter}</T>
          </View>
        ) : null}
      </View>
      {q.source || diff ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          {q.source ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(42,31,45,.05)', paddingVertical: 4, paddingHorizontal: 9, borderRadius: 9 }}>
              <Icon name="menu_book" size={14} color={C.body2} w={400} />
              <T s={11.5} w={600} c={C.body2}>{q.source}{q.year ? ' · ' + fa(q.year) : ''}</T>
            </View>
          ) : null}
          {diff ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: diff.bg, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 9 }}>
              <View style={{ flexDirection: 'row', gap: 2 }}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: i <= diff.level ? diff.fg : 'rgba(42,31,45,.15)' }} />
                ))}
              </View>
              <T s={11.5} w={700} c={diff.fg}>{diff.label}</T>
            </View>
          ) : null}
          {diff && diff.weight !== 1 ? <T s={11} c={C.muted}>امتیاز × {fa(diff.weight)}</T> : null}
        </View>
      ) : null}
    </>
  );
}

export const colsOf = (q: QuestionDTO) => optionColumns(q.options, q.cols);

/** Lays children out in a 1/2/4-column grid with the design's gaps. */
export function OptionGrid({ cols, children }: { cols: 1 | 2 | 4; children: React.ReactNode[] }) {
  const gap = cols === 4 ? 6 : 9;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, marginTop: 18 }}>
      {children.map((c, i) => (
        <View key={i} style={{ width: cols === 1 ? '100%' : `${(100 - (cols === 4 ? 6 : 3)) / cols}%`, flexGrow: 1 }}>{c}</View>
      ))}
    </View>
  );
}

export { Icon };
