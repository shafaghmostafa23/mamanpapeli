#!/usr/bin/env node
// One-off codemod (safe to re-run): wraps the student app's visible Persian texts in tr('…').
// Only rendering contexts are touched: JSX text, text-like props, string branches inside JSX
// expressions, toast()/withBusy()/setErr() messages and label-like object fields.
// Data values (grade names in comparisons, includes(), switch cases…) are left alone.
//
//   node scripts/extract-app-texts.mjs            # rewrite files
//   node scripts/extract-app-texts.mjs --dry      # only count
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const APP = path.join(ROOT, 'apps/student');
const FILES = ['src/screens', 'src/sheets'].flatMap((d) => fs.readdirSync(path.join(APP, d)).filter((f) => f.endsWith('.tsx')).map((f) => path.join(APP, d, f)));
FILES.push(path.join(APP, 'src/store.tsx'));
const DRY = process.argv.includes('--dry');

const FA = /[؀-ۿ]/;
const ATTRS = new Set(['label', 'title', 'sub', 'placeholder', 'msg', 'text']);
const CALLS = new Set(['toast', 'withBusy', 'setErr', 'fail']);
const PROPS = new Set(['label', 'sub', 't', 'b', 'l', 'title', 'text', 'tag', 'note', 'msg']);
const q = (s) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'";

/** JSX text as React renders it (multi-line text is trimmed per line and joined by spaces). */
function jsxText(raw) {
  if (!raw.includes('\n')) return raw;
  const lines = raw.split('\n');
  const out = [];
  lines.forEach((l, i) => {
    let t = l.replace(/\t/g, ' ');
    if (i !== 0) t = t.replace(/^ +/, '');
    if (i !== lines.length - 1) t = t.replace(/ +$/, '');
    if (t) out.push(t);
  });
  return out.join(' ');
}

const isTr = (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === 'tr' || n.expression.text === 'tx');
const calleeName = (c) => (ts.isIdentifier(c.expression) ? c.expression.text : ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : '');

/** Is this string literal rendered (and not a data value)? */
function renderedLiteral(node) {
  let n = node;
  for (;;) {
    const p = n.parent;
    if (!p) return false;
    if (isTr(p)) return false;
    if (ts.isJsxExpression(p)) return true;
    if (ts.isJsxAttribute(p)) return ATTRS.has(p.name.getText());
    if (ts.isConditionalExpression(p)) {
      if (p.condition === n) return false;
      n = p;
      continue;
    }
    if (ts.isBinaryExpression(p)) {
      if (p.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        n = p;
        continue;
      }
      // e.name = 'پیام خطا'
      if (p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === n && ts.isPropertyAccessExpression(p.left)) return true;
      if ((p.operatorToken.kind === ts.SyntaxKind.BarBarToken || p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) && p.right === n) {
        n = p;
        continue;
      }
      return false;
    }
    if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p)) {
      n = p;
      continue;
    }
    if (ts.isCallExpression(p)) return CALLS.has(calleeName(p)) && p.arguments[0] === n;
    if (ts.isPropertyAssignment(p) && p.initializer === n) {
      const name = p.name.getText().replace(/['"]/g, '');
      if (PROPS.has(name)) return true;
      // setErr({ name: '…' }) / thrown field errors
      const obj = p.parent;
      if (obj && obj.parent && ts.isCallExpression(obj.parent) && CALLS.has(calleeName(obj.parent))) return true;
      return false;
    }
    if (ts.isArrayLiteralExpression(p)) {
      // [key, label] pairs: ['login', 'ورود'] → the label
      const i = p.elements.indexOf(n);
      const first = p.elements[0];
      if (i >= 1 && first && ts.isStringLiteral(first) && !FA.test(first.text)) return true;
      return false;
    }
    return false;
  }
}

let total = 0;
for (const file of FILES) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isJsxText(node) && FA.test(node.text)) {
      const t = jsxText(node.text);
      if (t.trim()) {
        // keep JSX's own leading/trailing line breaks out of the key
        edits.push([node.getStart(sf), node.end, '{tr(' + q(t) + ')}']);
      }
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && FA.test(node.initializer.text) && ATTRS.has(node.name.getText())) {
      edits.push([node.initializer.getStart(sf), node.initializer.end, '{tr(' + q(node.initializer.text) + ')}']);
      return;
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && FA.test(node.text) && !ts.isJsxAttribute(node.parent) && renderedLiteral(node)) {
      edits.push([node.getStart(sf), node.end, 'tr(' + q(node.text) + ')']);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) continue;
  total += edits.length;
  console.log(path.relative(ROOT, file), edits.length);
  if (DRY) continue;
  let out = src;
  for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + r + out.slice(b);
  if (!/from '(\.\.\/|\.\/)i18n'/.test(out)) {
    const rel = path.relative(path.dirname(file), path.join(APP, 'src/i18n')).replace(/\\/g, '/');
    const imp = "import { tr } from '" + (rel.startsWith('.') ? rel : './' + rel) + "';\n";
    // after the last import
    const m = [...out.matchAll(/^import [^;]+;\n/gms)].pop();
    const at = m ? m.index + m[0].length : 0;
    out = out.slice(0, at) + imp + out.slice(at);
  }
  fs.writeFileSync(file, out);
}
console.log('texts wrapped:', total);
