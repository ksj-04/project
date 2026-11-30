// ---------------------------------------------------------------------------
// 다국어(i18n) 핵심 — 서버/클라이언트 공용 순수 로직(React·DOM 의존 없음)
//
// 방식: "한국어 원문 = 키". 소스의 한국어 문자열을 그대로 키로 쓰고, 사전(lib/i18n/dict/*)에
//       [영어, 중국어, 일본어, 아랍어] 번역을 둔다. 사전에 없으면 한국어 원문을 그대로 돌려준다.
//
// 자리표시자: 키에 {name} 을 쓰고 vars 로 값을 넣는다.  t("아이디: {id}", { id })
// 숫자 자동 매칭: 이미 숫자가 들어간 완성 문장("전체 데미지 +12%")도 사전 키 "전체 데미지 +{n}%" 와 맞춰
//       번역한다(숫자 덩어리 ↔ {자리표시자} 를 순서대로 대응). 그래서 화면에 표시하는 쪽에서 t(문장) 만 해도 된다.
// ---------------------------------------------------------------------------

export type Lang = "ko" | "en" | "zh" | "ja" | "ar";

/** 언어 목록 — label 은 그 언어 자체 표기(언어 선택 메뉴용), html 은 <html lang> 값 */
export const LANGS: readonly { code: Lang; label: string; html: string }[] = [
  { code: "ko", label: "한국어", html: "ko" },
  { code: "en", label: "English", html: "en" },
  { code: "zh", label: "中文", html: "zh-CN" },
  { code: "ja", label: "日本語", html: "ja" },
  { code: "ar", label: "العربية", html: "ar" },
];

export const DEFAULT_LANG: Lang = "ko";
/** 사용자가 고른 언어를 저장하는 쿠키 이름(서버 렌더링이 읽는다) */
export const LANG_COOKIE = "pandus_lang";

export function isLang(v: unknown): v is Lang {
  return v === "ko" || v === "en" || v === "zh" || v === "ja" || v === "ar";
}
export const isRtl = (lang: Lang) => lang === "ar";
export const htmlLang = (lang: Lang) => LANGS.find((l) => l.code === lang)?.html ?? lang;

/** 사전 한 항목 — [영어, 중국어(간체), 일본어, 아랍어] */
export type Entry = readonly [en: string, zh: string, ja: string, ar: string];
export type Dict = Record<string, Entry>;
export type Vars = Record<string, string | number>;

const COL = { en: 0, zh: 1, ja: 2, ar: 3 } as const;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/;

export function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

// ── 숫자 자동 매칭 인덱스 ──
// 키의 {name} 과 숫자 리터럴을 모두 \u0000 으로 바꾼 "정규형" → 원래 키 목록
const TOKEN = /\{(\w+)\}|\d+(?:[.,]\d+)*/g;
const NUM = /\d+(?:[.,]\d+)*/g;
type Pat = { key: string; slots: (string | null)[]; lits: (string | null)[] };
const indexCache = new WeakMap<Dict, Map<string, Pat[]>>();

function patternIndex(dict: Dict): Map<string, Pat[]> {
  let idx = indexCache.get(dict);
  if (idx) return idx;
  idx = new Map();
  for (const key of Object.keys(dict)) {
    if (!/\d|\{\w+\}/.test(key)) continue;
    const slots: (string | null)[] = [], lits: (string | null)[] = [];
    const norm = key.replace(TOKEN, (tok: string, name?: string) => {
      slots.push(name ?? null); lits.push(name ? null : tok); return "\u0000";
    });
    const arr = idx.get(norm);
    if (arr) arr.push({ key, slots, lits }); else idx.set(norm, [{ key, slots, lits }]);
  }
  indexCache.set(dict, idx);
  return idx;
}

function lookupPattern(dict: Dict, text: string, col: number): string | undefined {
  if (!/\d/.test(text)) return undefined;
  const vals: string[] = [];
  const norm = text.replace(NUM, (n: string) => { vals.push(n); return "\u0000"; });
  const cands = patternIndex(dict).get(norm);
  if (!cands) return undefined;
  for (const p of cands) {
    const vars: Vars = {};
    let ok = true;
    for (let i = 0; i < p.slots.length; i++) {
      const name = p.slots[i];
      if (name) vars[name] = vals[i];
      else if (p.lits[i] !== vals[i]) { ok = false; break; }
    }
    if (ok) return interpolate(dict[p.key][col] || text, vars);
  }
  return undefined;
}

// 개발 중 누락 번역 알림(같은 문장은 한 번만)
const missing = new Set<string>();
function reportMissing(text: string) {
  if (process.env.NODE_ENV === "production" || missing.has(text)) return;
  missing.add(text);
  if (typeof window !== "undefined") {
    (window as unknown as { __i18nMissing?: Set<string> }).__i18nMissing = missing;
    console.warn("[i18n] 번역 없음:", JSON.stringify(text));
  }
}

/** 사전 기반 번역 — 한국어거나 한글이 없는 문자열이면 그대로(자리표시자만 채움) */
export function translate(dict: Dict, lang: Lang, text: string, vars?: Vars): string {
  if (lang === "ko" || !text || !HANGUL.test(text)) return interpolate(text, vars);
  const col = COL[lang];
  const hit = dict[text];
  if (hit) return interpolate(hit[col] || text, vars);
  // 앞뒤 공백(JSX 텍스트 등)은 떼고 찾은 뒤 다시 붙인다
  const trimmed = text.trim();
  if (trimmed !== text) {
    const inner = translate(dict, lang, trimmed, vars);
    if (inner !== interpolate(trimmed, vars)) return text.slice(0, text.indexOf(trimmed)) + inner + text.slice(text.indexOf(trimmed) + trimmed.length);
  }
  const p = lookupPattern(dict, vars ? interpolate(text, vars) : text, col);
  if (p !== undefined) return p;
  reportMissing(text);
  return interpolate(text, vars);
}

/** Accept-Language 헤더에서 지원 언어 고르기. 헤더가 없으면(검색엔진 봇 등) 한국어, 지원 언어가 없으면 영어 */
export function pickFromAcceptLanguage(header: string | null | undefined): Lang {
  if (!header || !header.trim()) return DEFAULT_LANG;
  const prefs = header.split(",").map((part, i) => {
    const [tag, ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return { tag, q: q ? Number(q.slice(2)) || 0 : 1, i };
  }).filter((p) => p.tag && p.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of prefs) {
    const base = tag.split("-")[0];
    if (isLang(base)) return base;
  }
  return "en";
}
