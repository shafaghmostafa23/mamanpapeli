// App texts editable from the admin (App Experience → Texts).
//
// Every visible Persian text in the app is written as `tr('…')`. The text itself is the key:
// when the admin saved a different wording for it, that wording is shown instead.
// Leading / trailing spaces stay where the code put them, so `fa(n) + tr(' سؤال')` keeps its gap.
// `scripts/gen-app-texts.mjs` collects every tr() call into packages/shared/src/appTexts.ts (grouped by page).
let overrides: Record<string, string> = {};
const listeners = new Set<() => void>();

export function setTextOverrides(map: Record<string, string> | null | undefined) {
  overrides = map ?? {};
  listeners.forEach((l) => l());
}
export const onTextsChange = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function tr(text: string): string {
  const key = text.trim();
  const o = overrides[key];
  if (o == null || o === key) return text;
  const lead = text.slice(0, text.length - text.trimStart().length);
  const trail = text.slice(text.trimEnd().length);
  return lead + o + trail;
}
