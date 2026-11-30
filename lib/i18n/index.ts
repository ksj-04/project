// ---------------------------------------------------------------------------
// 다국어 — 앱 어디서나 쓰는 번역 함수
//
//   t("로그인")                        → 현재 언어 번역(클라이언트: <html data-lang>, 서버: 항상 한국어)
//   t("아이디: {id}", { id })           → 자리표시자 채우기
//   tl(lang, "로그인")                 → 언어를 직접 지정(서버 컴포넌트에서 getT() 대신 쓸 때)
//   tj("「{name}」 획득!", { name: <b>…</b> }) → 자리표시자에 React 노드를 넣어 JSX 로 반환
//
// 언어는 페이지를 새로 불러올 때 정해진다(언어 변경 = 쿠키 저장 후 새로고침). 그래서 모듈 최상단의
// 상수(t() 로 감싼 데이터 표)도 클라이언트에서는 고른 언어로 만들어진다.
//
// 주의: 서버에서 렌더링되는 클라이언트 컴포넌트(로그인 확인 전 화면·푸터 등)는 t() 대신
//       useT()(lib/i18n/react)를 써야 서버 HTML 과 하이드레이션 결과가 일치한다.
// ---------------------------------------------------------------------------

import { createElement, Fragment, type ReactNode } from "react";
import { DICT } from "./dict";
import { DEFAULT_LANG, LANG_COOKIE, isLang, translate, type Lang, type Vars } from "./core";

export * from "./core";

let current: Lang | null = null;

/** 현재 언어 — 클라이언트는 서버가 <html data-lang> 에 적어 둔 값, 서버는 기본(한국어) */
export function getLang(): Lang {
  if (current) return current;
  if (typeof document === "undefined") return DEFAULT_LANG;
  const v = document.documentElement.dataset.lang;
  current = isLang(v) ? v : DEFAULT_LANG;
  return current;
}

/** 언어 변경 — 쿠키(1년)에 저장하고 새로고침(모든 화면·데이터를 새 언어로 다시 만든다) */
export function setLang(lang: Lang) {
  if (typeof document === "undefined") return;
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}

export function t(text: string, vars?: Vars): string {
  return translate(DICT, getLang(), text, vars);
}

export function tl(lang: Lang, text: string, vars?: Vars): string {
  return translate(DICT, lang, text, vars);
}

/** 자리표시자 자리에 React 노드(링크·강조 등)를 끼워 넣는 번역 */
export function tjl(lang: Lang, text: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = translate(DICT, lang, text).split(/\{(\w+)\}/);
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? (p in nodes ? nodes[p] : `{${p}}`) : p)));
}

export function tj(text: string, nodes: Record<string, ReactNode>): ReactNode {
  return tjl(getLang(), text, nodes);
}
