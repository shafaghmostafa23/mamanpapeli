// Question body shared by the exam session and the review screen.
import React from 'react';
import { Image, Text, View } from 'react-native';
import { C, STATEMENT_LABELS, fa, fitFontSize, optionColumns, parseOption, stemParts, textBlocks, type DifficultyView, type ImgRef, type OptionValue, type QuestionDTO } from '@mp/shared';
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
      style={{ width: img.w * scale, maxWidth: '100%', aspectRatio: img.w / Math.max(1, img.h), alignSelf: 'flex-start' }}
      resizeMode="contain"
    />
  );
}

/** Stem with auto-emphasised negative words, isolated LTR math runs and cut-out formulas. */
export function Stem({ text, s, w }: { text: string; s: number; w: Weight }) {
  const blocks = textBlocks(text);
  if (blocks.length > 1 || blocks[0]?.k === 'img')
    return (
      <View style={{ gap: 6 }}>
        {blocks.map((b, i) => (b.k === 'img' ? <InlineImg key={i} img={b} scale={s / 16} /> : <StemText key={i} text={b.t} s={s} w={w} />))}
      </View>
    );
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
          <T s={s} lh={1.9} style={{ flex: 1 }}>{t}</T>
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
      <View onLayout={onLayout} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, flexShrink: 1, flexGrow: 1 }}>
        {blocks.map((b, i) => (b.k === 'img' ? <InlineImg key={i} img={b} scale={s / 16} /> : <IsolatedText key={i} text={b.t} s={s} w={w} lh={lh} />))}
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
