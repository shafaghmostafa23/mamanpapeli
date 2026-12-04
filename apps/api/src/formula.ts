// Formulas typed by the admin (LaTeX, with \ce{…} for chemistry) → crisp SVG pictures.
// The SVG is saved under uploads/formulas (named by a hash, so the same formula is stored once)
// and the question keeps a picture token that also carries the LaTeX, so it can be edited later:
//   [[img:formulas/<hash>.svg|<w>|<h>|tex=<encoded LaTeX>]]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { imgToken } from '@mp/shared';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document('', {
  InputJax: new TeX({ packages: AllPackages.filter((p) => p !== 'bussproofs'), formatError: (_jax: unknown, err: Error) => { throw err; } }),
  OutputJax: new SVG({ fontCache: 'none' }),
});

/** display size of 1em at the app's base text size (px) */
const EM_PX = 17;

export class FormulaError extends Error {}

export function renderTex(tex: string): { svg: string; w: number; h: number } {
  const src = tex.trim();
  if (!src) throw new FormulaError('فرمول خالیه.');
  if (src.length > 2000) throw new FormulaError('فرمول خیلی طولانیه.');
  let node;
  try {
    // Persian numbers («۰/۰۵», «۱۲») as one text run: no operator spacing around their «/»
    const fa = /\\ce\b/.test(src) ? src : src.replace(/[۰-۹]+(?:[/٫.][۰-۹]+)*/g, (m) => `\\text{${m}}`);
    // full-size fractions and limits, as printed in textbooks
    node = doc.convert('\\displaystyle ' + fa, { display: false, em: 16, ex: 8, containerWidth: 1280 });
  } catch (e) {
    throw new FormulaError('فرمول خونده نشد: ' + String((e as Error).message).slice(0, 160));
  }
  const svgEl = adaptor.firstChild(node) as never;
  let svg = adaptor.outerHTML(svgEl);
  // a MathJax error box comes back as an SVG too: treat it as an error
  if (/data-mjx-error/.test(svg)) {
    const m = /data-mjx-error="([^"]*)"/.exec(svg);
    throw new FormulaError('فرمول خونده نشد: ' + (m?.[1] ?? ''));
  }
  // ex-based size → px at the base text size (1ex ≈ 0.5em in MathJax's font)
  const exOf = (attr: string) => Number(new RegExp(attr + '="([\\d.]+)ex"').exec(svg)?.[1] ?? 0);
  const w = Math.max(4, Math.round(exOf('width') * 0.5 * EM_PX));
  const h = Math.max(4, Math.round(exOf('height') * 0.5 * EM_PX));
  // standalone file: explicit pixel size, namespace, ink in the app's text colour
  svg = svg
    .replace(/width="[\d.]+ex"/, `width="${w}"`)
    .replace(/height="[\d.]+ex"/, `height="${h}"`)
    .replace(/style="[^"]*"/, '')
    .replace(/currentColor/g, '#2A1F2D');
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return { svg, w, h };
}

/** Renders and stores a formula; returns its token and file path (relative to uploads). */
export function saveFormula(uploadsDir: string, tex: string): { token: string; path: string; w: number; h: number } {
  const { svg, w, h } = renderTex(tex);
  const name = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 24) + '.svg';
  const rel = 'formulas/' + name;
  const abs = path.resolve(uploadsDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!fs.existsSync(abs)) fs.writeFileSync(abs, svg);
  return { token: imgToken(rel, w, h, tex.trim()), path: rel, w, h };
}
