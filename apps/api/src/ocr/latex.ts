// LaTeX fragments that some editors leave in the PDF text ("$۳\times {{۱۰}^{-۲}}$") → readable
// Unicode ("۳×۱۰⁻²"). Only the simple constructs that konkur booklets use are handled; anything left
// over loses its backslashes and braces rather than showing raw markup to students.
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' };
const FA = '۰۱۲۳۴۵۶۷۸۹';
const ascii = (s: string) => s.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)));
const script = (s: string, map: Record<string, string>, mark: string) => {
  const a = ascii(s.trim());
  return [...a].every((c) => map[c]) ? [...a].map((c) => map[c]).join('') : mark + '(' + s.trim() + ')';
};

const SYMBOLS: [RegExp, string][] = [
  [/\\times/g, '×'], [/\\cdot/g, '·'], [/\\div/g, '÷'], [/\\pm/g, '±'], [/\\simeq|\\approx/g, '≈'], [/\\neq?/g, '≠'],
  [/\\leq?/g, '≤'], [/\\geq?/g, '≥'], [/\\to|\\rightarrow/g, '→'], [/\\leftrightarrow|\\rightleftharpoons/g, '⇌'],
  [/\\Delta/g, 'Δ'], [/\\delta/g, 'δ'], [/\\rho/g, 'ρ'], [/\\alpha/g, 'α'], [/\\beta/g, 'β'], [/\\gamma/g, 'γ'], [/\\theta/g, 'θ'],
  [/\\lambda/g, 'λ'], [/\\mu/g, 'μ'], [/\\pi/g, 'π'], [/\\omega/g, 'ω'], [/\\Omega/g, 'Ω'], [/\\infty/g, '∞'], [/\\circ/g, '°'],
  [/\\log/g, 'log'], [/\\ln/g, 'ln'], [/\\sin/g, 'sin'], [/\\cos/g, 'cos'], [/\\tan/g, 'tan'], [/\\sqrt/g, '√'],
  [/\\left|\\right/g, ''], [/\\[,;:.!]/g, ' '], [/\\quad|\\qquad/g, ' '], [/~/g, ' '],
];

/** Innermost {…} group (no nested braces). */
const G = '\\{([^{}]*)\\}';

function convertMath(m: string): string {
  let s = m;
  for (const [re, v] of SYMBOLS) s = s.replace(re, v);
  s = s.replace(/\\(?:mathrm|text|mathbf|mathit|operatorname|textrm)\s*/g, '');
  // resolve from the inside out
  for (let guard = 0; guard < 20; guard++) {
    const before = s;
    s = s
      .replace(new RegExp('\\\\d?frac\\s*' + G + '\\s*' + G, 'g'), (_, a: string, b: string) => (a.length > 1 && /[^\d۰-۹]/.test(a) ? '(' + a + ')' : a) + '/' + (b.length > 1 && /[^\d۰-۹]/.test(b) ? '(' + b + ')' : b))
      .replace(new RegExp('\\^\\s*' + G, 'g'), (_, a: string) => script(a, SUP, '^'))
      .replace(new RegExp('_\\s*' + G, 'g'), (_, a: string) => script(a, SUB, '_'))
      .replace(/\^\s*([^\s{])/g, (_, a: string) => script(a, SUP, '^'))
      .replace(/_\s*([^\s{])/g, (_, a: string) => script(a, SUB, '_'))
      .replace(new RegExp(G, 'g'), '$1');
    if (s === before) break;
  }
  return s.replace(/\\[A-Za-z]+/g, '').replace(/[{}\\]/g, '').replace(/\s*([×·÷±≈≠≤≥→⇌])\s*/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

/** Does the text carry LaTeX markup? */
export const hasLatex = (s: string) => /\$[^$]*\$|\\[A-Za-z]{2,}|\^\{|_\{/.test(s);

/** Replaces $…$ spans (and stray LaTeX commands) with readable text. */
export function latexToText(s: string): string {
  if (!hasLatex(s) && !s.includes('$')) return s;
  let out = s.replace(/\$([^$]*)\$/g, (_, m: string) => convertMath(m));
  if (/\\[A-Za-z]|\^\{|_\{/.test(out)) out = convertMath(out);
  return out.replace(/\$/g, '').replace(/\s{2,}/g, ' ').trim();
}
