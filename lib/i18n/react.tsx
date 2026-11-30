"use client";

// 다국어 — React 훅/프로바이더
// 서버에서도 렌더링되는 클라이언트 컴포넌트는 useT() 를 쓴다(서버 HTML 과 하이드레이션 결과를 같은 언어로).
// 로그인 뒤에만 그려지는 게임 화면은 lib/i18n 의 t() 를 바로 써도 된다.

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { getLang, tl, tjl, isRtl, type Lang, type Vars } from "./index";

const LangCtx = createContext<Lang | null>(null);

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangCtx.Provider value={lang}>{children}</LangCtx.Provider>;
}

export function useLang(): Lang {
  return useContext(LangCtx) ?? getLang();
}

export function useT() {
  const lang = useLang();
  return useMemo(() => ({
    lang,
    rtl: isRtl(lang),
    t: (text: string, vars?: Vars) => tl(lang, text, vars),
    tj: (text: string, nodes: Record<string, ReactNode>) => tjl(lang, text, nodes),
  }), [lang]);
}
