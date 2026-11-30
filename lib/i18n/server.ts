import "server-only";

// 다국어 — 서버 컴포넌트/메타데이터용. 요청의 쿠키(사용자가 고른 언어) → Accept-Language → 한국어 순으로 정한다.
// 사용: const { t, tj, lang } = await getT();
// 서버 사전 = 게임 사전(DICT) + 안내 페이지 본문 사전(pages1·pages2 — 클라이언트 번들에 넣지 않으려고 분리)

import { createElement, Fragment, type ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { DICT } from "./dict";
import pages1 from "./dict/pages1";
import pages2 from "./dict/pages2";
import { LANG_COOKIE, isLang, isRtl, pickFromAcceptLanguage, translate, type Dict, type Lang, type Vars } from "./core";

const SERVER_DICT: Dict = { ...pages1, ...pages2, ...DICT };

export async function getServerLang(): Promise<Lang> {
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLang(c)) return c;
  return pickFromAcceptLanguage((await headers()).get("accept-language"));
}

export function serverT(lang: Lang) {
  const t = (text: string, vars?: Vars) => translate(SERVER_DICT, lang, text, vars);
  const tj = (text: string, nodes: Record<string, ReactNode>): ReactNode => {
    const parts = t(text).split(/\{(\w+)\}/);
    return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? (p in nodes ? nodes[p] : `{${p}}`) : p)));
  };
  return { lang, rtl: isRtl(lang), t, tj };
}

export async function getT() {
  return serverT(await getServerLang());
}
