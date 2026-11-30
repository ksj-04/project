// 다국어 사전 검사 도구
//   node tools/i18n-check.mjs                 → 전체 요약(누락 키·형식 오류·남은 한국어 문자열 개수)
//   node tools/i18n-check.mjs <파일> [<파일>…] → 해당 파일의 상세(누락 키, t() 밖에 남은 한국어 문자열 위치)
//
// 검사 항목
//   1) 사전 항목 형식: 번역 4개(en, zh, ja, ar)가 모두 비어 있지 않은지, {자리표시자}가 원문과 같은지
//   2) t()/tj()/ssrT()/tl()/tjl() 호출에 쓴 문자열 리터럴이 사전에 있는지
//   3) t() 에 템플릿 문자열(`${x}`)을 넘긴 곳(사전에서 찾을 수 없음 → {자리표시자} 로 바꿔야 함)
//   4) t() 밖에 남은 한국어 문자열 중 사전에도 없는 것(주석·console 제외) — 화면에 나오면 번역이 필요하다
//      (사전에 있는 문자열은 표시할 때 t() 하는 데이터로 보고 제외. 단 그 표시 지점에 실제로 t() 가 있는지는 직접 확인)
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DICT_DIR = path.join(ROOT, "lib", "i18n", "dict");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/;
const SKIP_DIRS = /[\\/](node_modules|\.next|i18n)[\\/]|[\\/]app[\\/](animdev|bossdev|fxdev|mondev|mapdev|perfdev|uidev|cstest)[\\/]/;

// ── 사전 읽기(TS → JS 변환 후 실행) ──
function loadDictFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", "require", js)(mod, mod.exports, () => ({}));
  return mod.exports.default ?? {};
}
const dictFiles = fs.readdirSync(DICT_DIR).filter((f) => f.endsWith(".ts") && f !== "index.ts" && f !== "pages.ts");
const merged = {}; const owner = {}; const problems = [];
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
for (const f of dictFiles) {
  let d;
  try { d = loadDictFile(path.join(DICT_DIR, f)); } catch (e) { problems.push(`[사전 오류] ${f}: ${e.message}`); continue; }
  for (const [k, v] of Object.entries(d)) {
    if (!Array.isArray(v) || v.length !== 4 || v.some((s) => typeof s !== "string" || !s.trim())) problems.push(`[형식] ${f}: "${k}" → 번역 4개(en, zh, ja, ar)가 모두 필요`);
    else {
      const want = ph(k);
      v.forEach((s, i) => { if (ph(s) !== want) problems.push(`[자리표시자] ${f}: "${k}" → ${["en", "zh", "ja", "ar"][i]} 번역의 {…} 가 원문과 다름`); });
      v.forEach((s, i) => { if (HANGUL.test(s)) problems.push(`[한글 잔존] ${f}: "${k}" → ${["en", "zh", "ja", "ar"][i]} 번역에 한글이 있음`); });
    }
    if (k in merged && JSON.stringify(merged[k]) !== JSON.stringify(v) && f !== "core.ts" && owner[k] !== "core.ts") problems.push(`[중복·불일치] "${k}" — ${owner[k]} 와 ${f} 의 번역이 다름`);
    if (!(k in merged) || f === "core.ts") { merged[k] = v; owner[k] = f; }
  }
}

// ── 숫자 자동 매칭(lib/i18n/core.ts 와 같은 규칙) ──
const TOKEN = /\{(\w+)\}|\d+(?:[.,]\d+)*/g, NUM = /\d+(?:[.,]\d+)*/g;
const patIdx = new Map();
for (const k of Object.keys(merged)) {
  if (!/\d|\{\w+\}/.test(k)) continue;
  const norm = k.replace(TOKEN, () => "\u0000");
  if (!patIdx.has(norm)) patIdx.set(norm, []);
  patIdx.get(norm).push(k);
}
function has(key) {
  if (!HANGUL.test(key)) return true;
  if (key in merged || key.trim() in merged) return true;
  const norm = key.replace(TOKEN, () => "\u0000");
  if (patIdx.has(norm)) return true;
  return patIdx.has(key.replace(NUM, () => "\u0000"));
}

// ── 소스 검사 ──
function walkDir(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP_DIRS.test(p + path.sep)) continue;
    if (e.isDirectory()) walkDir(p, out);
    else if (/\.(tsx?|mts)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}
const T_FIRST = new Set(["t", "tj", "ssrT"]);
const T_SECOND = new Set(["tl", "tjl"]);
function scan(file) {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const missing = [], templ = [], leftovers = [];
  const inT = new Set();
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const calleeName = (c) => ts.isIdentifier(c.expression) ? c.expression.text : ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : "";
  const visit = (n) => {
    if (ts.isCallExpression(n)) {
      const name = calleeName(n);
      const idx = T_FIRST.has(name) ? 0 : T_SECOND.has(name) ? 1 : -1;
      if (idx >= 0 && n.arguments[idx]) {
        const a = n.arguments[idx];
        if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) { inT.add(a); if (!has(a.text)) missing.push({ line: line(a), text: a.text }); }
        else if (ts.isTemplateExpression(a) && HANGUL.test(a.getText())) { inT.add(a); templ.push({ line: line(a), text: a.getText().slice(0, 80) }); }
      }
      // console.* 안의 한국어(개발용 로그)는 제외
      if (ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === "console") { n.arguments.forEach((x) => markAll(x)); }
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || ts.isJsxText(n)) && !inT.has(n) && !skip.has(n)) {
      const text = ts.isJsxText(n) ? n.text.replace(/\s+/g, " ").trim() : ts.isTemplateExpression(n) ? n.getText() : n.text;
      // 사전에 이미 있는 문자열(표시할 때 t() 하는 데이터)은 제외 — 사전에도 없는 것만 "번역 안 됨"으로 본다
      if (HANGUL.test(text) && !(n.parent && ts.isImportDeclaration(n.parent)) && (ts.isTemplateExpression(n) || !has(text))) leftovers.push({ line: line(n), text: text.slice(0, 90) });
    }
    ts.forEachChild(n, visit);
  };
  const skip = new Set();
  const markAll = (x) => { skip.add(x); ts.forEachChild(x, markAll); };
  visit(sf);
  return { missing, templ, leftovers };
}

const args = process.argv.slice(2);
const files = args.length ? args.map((a) => path.resolve(ROOT, a)) : [...walkDir(path.join(ROOT, "app")), ...walkDir(path.join(ROOT, "lib"))];
let totalMissing = 0, totalLeft = 0, totalTempl = 0;
const rows = [];
for (const f of files) {
  if (!fs.existsSync(f)) { console.log(`파일 없음: ${f}`); continue; }
  const r = scan(f);
  totalMissing += r.missing.length; totalLeft += r.leftovers.length; totalTempl += r.templ.length;
  const rel = path.relative(ROOT, f);
  if (args.length) {
    console.log(`\n■ ${rel}`);
    if (r.missing.length) { console.log(`  [사전에 없는 키 ${r.missing.length}]`); r.missing.forEach((m) => console.log(`    L${m.line}: ${JSON.stringify(m.text)}`)); }
    if (r.templ.length) { console.log(`  [t()에 템플릿 문자열 ${r.templ.length} — {자리표시자}로 바꿀 것]`); r.templ.forEach((m) => console.log(`    L${m.line}: ${m.text}`)); }
    if (r.leftovers.length) { console.log(`  [t() 밖 한국어 문자열 ${r.leftovers.length} — 화면에 나오는지 확인]`); r.leftovers.forEach((m) => console.log(`    L${m.line}: ${m.text}`)); }
    if (!r.missing.length && !r.templ.length && !r.leftovers.length) console.log("  OK");
  } else if (r.missing.length || r.leftovers.length || r.templ.length) rows.push({ rel, m: r.missing.length, tp: r.templ.length, l: r.leftovers.length });
}
if (!args.length) {
  rows.sort((a, b) => b.m - a.m || b.l - a.l);
  console.log("파일별: 누락 키 / 템플릿 / t() 밖 한국어");
  rows.forEach((r) => console.log(`  ${String(r.m).padStart(4)} ${String(r.tp).padStart(3)} ${String(r.l).padStart(5)}  ${r.rel}`));
}
console.log(`\n사전 항목 ${Object.keys(merged).length}개 · 사전 문제 ${problems.length}개 · 누락 키 ${totalMissing} · 템플릿 ${totalTempl} · t() 밖 한국어 ${totalLeft}`);
if (problems.length) { console.log("\n[사전 문제]"); problems.slice(0, 200).forEach((p) => console.log("  " + p)); }
process.exitCode = problems.length || totalMissing || totalTempl ? 1 : 0;
