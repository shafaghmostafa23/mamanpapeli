// Ready-made formula buttons for the admin's formula editor, per lesson group.
// `tex` is LaTeX; «#?» marks a box to fill in (the editor jumps to it), «#@» takes the selection.
// The admin can add their own buttons to any group (saved in settings.formulaSnippets).

export type FormulaGroup = 'math' | 'physics' | 'chemistry' | 'custom';
export interface FormulaSnippet {
  /** short caption on the button (LaTeX shown when empty) */
  label?: string;
  tex: string;
}
export type FormulaSnippets = Record<FormulaGroup, FormulaSnippet[]>;

export const FORMULA_GROUPS: [FormulaGroup, string][] = [
  ['math', 'ریاضی'],
  ['physics', 'فیزیک'],
  ['chemistry', 'شیمی'],
  ['custom', 'سفارشی'],
];

export const DEFAULT_FORMULA_SNIPPETS: FormulaSnippets = {
  math: [
    { tex: '\\frac{#@}{#?}' },
    { tex: '#@^{#?}' },
    { tex: '#@_{#?}' },
    { tex: '\\sqrt{#?}' },
    { tex: '\\sqrt[#?]{#?}' },
    { tex: '\\left(#?\\right)' },
    { tex: '\\left|#?\\right|' },
    { tex: '\\pm' },
    { tex: '\\times' },
    { tex: '\\div' },
    { tex: '\\neq' },
    { tex: '\\leq' },
    { tex: '\\geq' },
    { tex: '\\approx' },
    { tex: '\\infty' },
    { tex: '\\pi' },
    { tex: '\\sin #?' },
    { tex: '\\cos #?' },
    { tex: '\\tan #?' },
    { tex: '\\log_{#?} #?' },
    { tex: '\\ln #?' },
    { tex: '\\lim_{#? \\to #?} #?' },
    { tex: '\\sum_{#?}^{#?} #?' },
    { tex: '\\int_{#?}^{#?} #? \\, d#?' },
    { tex: "#?'" },
    { tex: '\\overline{#?}' },
    { tex: '\\begin{bmatrix} #? & #? \\\\ #? & #? \\end{bmatrix}', label: 'ماتریس' },
    { tex: '\\begin{cases} #? \\\\ #? \\end{cases}', label: 'دستگاه' },
    { tex: '\\in' },
    { tex: '\\cup' },
    { tex: '\\cap' },
    { tex: '\\Rightarrow' },
    { tex: '\\Leftrightarrow' },
  ],
  physics: [
    { tex: '\\vec{#?}' },
    { tex: '\\Delta #?' },
    { tex: '\\frac{\\Delta #?}{\\Delta t}' },
    { tex: '\\vec{F}=m\\vec{a}', label: 'F = ma' },
    { tex: '\\frac{1}{2}mv^{2}', label: 'انرژی جنبشی' },
    { tex: 'v=v_{0}+at' },
    { tex: 'x=\\frac{1}{2}at^{2}+v_{0}t+x_{0}' },
    { tex: 'x=A\\cos(\\omega t)' },
    { tex: '\\omega=\\frac{2\\pi}{T}' },
    { tex: '\\mathrm{m/s}', label: 'm/s' },
    { tex: '\\mathrm{m/s^{2}}', label: 'm/s²' },
    { tex: '\\mathrm{N}', label: 'N' },
    { tex: '\\mathrm{J}', label: 'J' },
    { tex: '\\mathrm{kg}', label: 'kg' },
    { tex: '\\mathrm{Hz}', label: 'Hz' },
    { tex: '^{\\circ}\\mathrm{C}', label: '°C' },
    { tex: '\\Omega' },
    { tex: '\\mu' },
    { tex: '\\lambda' },
    { tex: '\\theta' },
    { tex: '\\alpha' },
    { tex: '\\rho' },
    { tex: '\\hat{i}' },
    { tex: '\\hat{j}' },
    { tex: '#? \\times 10^{#?}', label: '× ۱۰ⁿ' },
  ],
  chemistry: [
    { tex: '\\ce{#?}', label: 'فرمول شیمی' },
    { tex: '\\ce{H2O}' },
    { tex: '\\ce{CO2}' },
    { tex: '\\ce{H2SO4}' },
    { tex: '\\ce{NaCl}' },
    { tex: '\\ce{#? -> #?}', label: '→ واکنش' },
    { tex: '\\ce{#? <=> #?}', label: '⇌ تعادل' },
    { tex: '\\ce{#? ->[\\Delta] #?}', label: 'گرما' },
    { tex: '\\ce{SO4^2-}', label: 'یون' },
    { tex: '\\ce{Fe^3+}' },
    { tex: '\\ce{(aq)}', label: '(aq)' },
    { tex: '\\ce{(s)}', label: '(s)' },
    { tex: '\\ce{(l)}', label: '(l)' },
    { tex: '\\ce{(g)}', label: '(g)' },
    { tex: '\\ce{^{14}_{6}C}', label: 'ایزوتوپ' },
    { tex: '\\Delta H', label: 'ΔH' },
    { tex: '\\mathrm{mol}', label: 'mol' },
    { tex: '\\mathrm{mol\\,L^{-1}}', label: 'mol/L' },
    { tex: '\\ce{#? ^}', label: 'گاز ↑' },
    { tex: '\\ce{#? v}', label: 'رسوب ↓' },
  ],
  custom: [],
};

/** Admin buttons merged after the built-in ones. */
export function mergeSnippets(custom: Partial<FormulaSnippets> | null | undefined): FormulaSnippets {
  const out = {} as FormulaSnippets;
  for (const [g] of FORMULA_GROUPS) out[g] = [...DEFAULT_FORMULA_SNIPPETS[g], ...(custom?.[g] ?? [])];
  return out;
}
