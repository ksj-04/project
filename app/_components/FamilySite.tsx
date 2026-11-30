"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n/react";

// FAMILY SITE — 누르면 버튼 위쪽으로 목록이 펼쳐진다.
// 링크 목록은 접혀 있어도 항상 HTML 에 렌더링되고(검색엔진·스크린리더 대상), 화면에서만 CSS 로 숨긴다.
const FAMILY_SITES: { label: string; href: string }[] = [
  { label: "원클릭에이아이", href: "https://oneclickai.co.kr" },
  ...[
    "detourai.co.kr", "itcert-study.kr", "refrirecipe.kr", "mustock.kr", "meowbow.co.kr", "zombisurvival.com",
    "pianote.kr", "internetmuseum.kr", "msgcase.kr", "giftfinder.kr", "capsulepop.co.kr", "whereto.co.kr",
    "https://www.salarytinythief.com", "https://www.seeunext.co.kr", "bcourse.co.kr", "https://www.goblin-suriver.kr",
    "tripdart.kr", "lasttrain.kr", "nutrivida.kr", "1q2w3e4r5t.com", "https://www.carryaout.co.kr/",
  ].map((u) => {
    const href = /^https?:\/\//.test(u) ? u : `https://${u}`;
    return { label: u.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, ""), href };
  }),
];

export default function FamilySite({ className = "" }: { className?: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();

  // 바깥 클릭·ESC 로 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className={`relative inline-block text-left ${className}`}>
      {/* 목록 — 항상 DOM 에 존재. 접힘: 투명 + 클릭/탭 불가 + 스크린리더 숨김 */}
      <ul id={listId} aria-label={t("패밀리 사이트")} aria-hidden={!open}
        className={`absolute bottom-full right-0 z-50 mb-1.5 max-h-[min(60vh,420px)] w-56 overflow-y-auto rounded-[3px] border py-1 text-[12px] font-semibold shadow-[0_-8px_24px_rgba(0,0,0,0.6)] transition duration-150 ${open ? "visible translate-y-0 opacity-100" : "invisible pointer-events-none translate-y-1 opacity-0"}`}
        style={{ borderColor: "#5f4b2e", background: "rgba(15,13,11,0.97)" }}>
        {FAMILY_SITES.map((s) => (
          <li key={s.href}>
            <a href={s.href} target="_blank" rel="noopener noreferrer" tabIndex={open ? 0 : -1}
              className="block truncate px-3 py-1.5 text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-amber-300">
              {t(s.label)}
            </a>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={listId}
        className="inline-flex items-center gap-1.5 rounded-[3px] border px-3 py-1 text-[11px] font-bold tracking-[0.12em] text-slate-300 transition-colors hover:text-amber-300"
        style={{ borderColor: "#5f4b2e", background: "rgba(15,13,11,0.85)" }}>
        FAMILY SITE
        <svg viewBox="0 0 12 12" className={`h-2.5 w-2.5 transition-transform ${open ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 7.5 6 4l3.5 3.5" />
        </svg>
      </button>
    </div>
  );
}
