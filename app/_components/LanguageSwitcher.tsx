"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LANGS, setLang, type Lang } from "@/lib/i18n";
import { useLang } from "@/lib/i18n/react";

// 언어 선택(로그인 화면 좌측 상단) — 고르면 쿠키에 저장하고 새로고침해 게임 전체를 그 언어로 다시 그린다
export default function LanguageSwitcher({ className = "" }: { className?: string }) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const cur = LANGS.find((l) => l.code === lang) ?? LANGS[0];

  // 바깥 클릭·ESC 로 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  const pick = (code: Lang) => {
    setOpen(false);
    if (code !== lang) setLang(code);
  };

  return (
    <div ref={ref} className={`relative inline-block text-left ${className}`}>
      <button
        type="button" onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-label="Language"
        className="flex items-center gap-2 rounded-lg border border-cyan-300/40 bg-[#070e22]/80 px-3 py-2 text-[0.85rem] font-bold text-cyan-50 shadow-[0_4px_14px_rgba(0,0,0,0.5),0_0_12px_rgba(56,189,248,0.2)] backdrop-blur-sm transition hover:border-cyan-200/70 hover:bg-[#0a1430]/90"
      >
        <GlobeIcon />
        <span lang={cur.html}>{cur.label}</span>
        <svg viewBox="0 0 12 12" className={`h-2.5 w-2.5 text-cyan-300 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <ul
          id={listId} role="listbox" aria-label="Language"
          className="absolute left-0 top-full z-50 mt-1.5 w-44 overflow-hidden rounded-lg border border-cyan-300/35 bg-[#060c1d]/95 py-1 shadow-[0_10px_28px_rgba(0,0,0,0.65),0_0_16px_rgba(56,189,248,0.18)] backdrop-blur"
        >
          {LANGS.map((l) => {
            const on = l.code === lang;
            return (
              <li key={l.code} role="option" aria-selected={on}>
                <button
                  type="button" onClick={() => pick(l.code)} lang={l.html} dir={l.code === "ar" ? "rtl" : "ltr"}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-[0.88rem] font-semibold transition ${on ? "bg-cyan-400/15 text-cyan-100" : "text-slate-200 hover:bg-white/[0.06] hover:text-cyan-100"}`}
                >
                  <span>{l.label}</span>
                  {on && (
                    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-cyan-300" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="m3 8.5 3.2 3L13 4.5" />
                    </svg>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-cyan-300" aria-hidden>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19M12 2.5c2.6 2.6 4 6 4 9.5s-1.4 6.9-4 9.5c-2.6-2.6-4-6-4-9.5s1.4-6.9 4-9.5Z" />
    </svg>
  );
}
