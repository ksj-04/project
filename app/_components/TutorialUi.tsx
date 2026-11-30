"use client";

// 튜토리얼 화면 — 훈련장 교관 대화창(TutorialGuide) · HUD 강조 테(TutHighlight) · 건너뛰기 확인(TutSkipConfirm)
// · 메뉴 안내 코치 마크(MenuTour). 글은 lib/game/tutorial.ts, 단계 진행은 엔진(engine3d.ts updateTutorial).
// 톤: mmoUi 와 같은 흑철 + 청동 글씨. 네온·맥동 없이 — 단계가 바뀔 때 한 번 스며드는 정도만.
import { useEffect, useLayoutEffect, useState } from "react";
import { TITLE_FONT, UI, IconTicket, CoinIcon } from "./mmoUi";
import { chamfer } from "./questUi";
import { MENU_TOUR, TUT_STEPS, TUTORIAL_REWARD, type TutStep } from "@/lib/game/tutorial";
import { t, tj } from "@/lib/i18n";

const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.45 0 0 0 0 0.38 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const RIM = "linear-gradient(180deg,#c9a45c 0%,#5a4022 40%,#2a1d0e 58%,#8a6a3a 100%)"; // 청동 테
const FILL = { backgroundColor: "rgba(14,11,8,0.94)", backgroundImage: `${NOISE}, linear-gradient(180deg,rgba(58,46,30,0.55),rgba(14,11,8,0.2) 55%)` };

export function TutStyles() {
  return <style>{`
    @keyframes tut-in{0%{opacity:0;transform:translateY(10px)}100%{opacity:1;transform:none}}
    @keyframes tut-stamp{0%{opacity:0;transform:scale(1.6) rotate(-14deg)}60%{opacity:1;transform:scale(0.94) rotate(-8deg)}100%{opacity:1;transform:scale(1) rotate(-8deg)}}
    @keyframes tut-frame{0%{opacity:0;transform:scale(1.06)}100%{opacity:1;transform:none}}
    .tut-touch{bottom:158px!important}
    @media (orientation: landscape){.tut-touch{bottom:8px!important;width:min(calc(100vw - 340px),640px)!important}}
    @media (prefers-reduced-motion: reduce){.tut-anim{animation:none!important}}
  `}</style>;
}

/** 키캡 — 무쇠 단추 + 청동 테(글자가 길면 넓어짐) */
export function Keycap({ k, small = false }: { k: string; small?: boolean }) {
  return (
    <span className={`inline-flex items-center justify-center font-bold leading-none ${small ? "h-[20px] min-w-[20px] px-1 text-[10.5px]" : "h-[27px] min-w-[27px] px-1.5 text-[12.5px]"}`}
      style={{ color: "#f0e2c0", fontFamily: TITLE_FONT, borderRadius: 3, border: "1px solid #7a6440",
        background: "linear-gradient(180deg,#4d463b 0%,#2c2822 55%,#1b1814 100%)",
        boxShadow: "inset 0 1px 0 rgba(255,235,190,0.22), inset 0 -2px 0 rgba(0,0,0,0.45), 0 2px 0 #0a0806, 0 3px 5px rgba(0,0,0,0.5)", textShadow: "0 1px 1px #000" }}>
      {k}
    </span>
  );
}

/** 훈련 교관 문장 — 방패 + 엇갈린 두 검(청동 선화) */
function InstructorCrest({ size = 58 }: { size?: number }) {
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size, clipPath: chamfer(Math.round(size * 0.18)), background: "linear-gradient(180deg,#e9cf8f,#7a5a28 45%,#2a1d0e 60%,#b38c52)" }}>
      <span className="absolute inset-[2px] flex items-center justify-center" style={{ clipPath: chamfer(Math.round(size * 0.17)), background: "radial-gradient(circle at 50% 35%, #3a2f22, #0e0b08 78%)" }}>
        <svg viewBox="0 0 48 48" className="h-[82%] w-[82%]" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <g stroke="#9c7f4e" strokeWidth="2">
            <path d="M8 7l25 25M40 7L15 32" />
            <path d="M31 34.5l5-5M17 34.5l-5-5" />
            <path d="M35.5 36.5l3 3M12.5 36.5l-3 3" />
          </g>
          <path d="M24 9.5l11 3.6v9.4c0 7.6-5 12.4-11 15.2-6-2.8-11-7.6-11-15.2v-9.4z" fill="#1d1813" stroke="#d6b77a" strokeWidth="1.8" />
          <path d="M24 14v19M18.2 20.5h11.6" stroke="#8a6a3a" strokeWidth="1.6" />
          <circle cx="24" cy="20.5" r="2.2" fill="#d6b77a" />
        </svg>
      </span>
    </span>
  );
}

/** 단계 홈(마름모 점) — 지난 단계는 청동, 지금 단계는 밝은 금, 남은 단계는 빈 홈 */
function StepPips({ i, total }: { i: number; total: number }) {
  return (
    <span className="flex items-center gap-[3px]" aria-hidden>
      {Array.from({ length: total }, (_, k) => (
        <span key={k} className="block h-[6px] w-[6px] rotate-45" style={{ background: k < i ? "#8a6a3a" : k === i ? "#f0d28e" : "transparent", boxShadow: k === i ? "0 0 0 1px #2a1d0e" : "inset 0 0 0 1px #5a4a32" }} />
      ))}
    </span>
  );
}

function GoalBar({ prog, need, done }: { prog: number; need: number; done: boolean }) {
  return (
    <div className="h-[6px] w-full" style={{ background: "#0a0806", boxShadow: "inset 0 0 0 1px #3a2f22" }}>
      <div className="h-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, prog / need)) * 100)}%`, background: done ? "linear-gradient(90deg,#7f9a5a,#b8d48a)" : "linear-gradient(90deg,#8a6a3a,#e0bf7a)", transition: "width 140ms linear" }} />
    </div>
  );
}
const fmtProg = (st: TutStep, prog: number) => {
  const g = st.goal!; const v = g.unit === "m" || g.unit === "°" ? Math.floor(prog) : g.unit === "초" ? Math.min(g.need, Math.floor(prog * 10) / 10).toFixed(1) : Math.floor(prog);
  // 단위가 한국어(초·회·마리)면 언어마다 어순·표기가 달라 단위별 문장으로 번역
  if (g.unit === "초") return t("{v} / {need} 초", { v, need: g.need });
  if (g.unit === "회") return t("{v} / {need} 회", { v, need: g.need });
  if (g.unit === "마리") return t("{v} / {need} 마리", { v, need: g.need });
  return `${v} / ${g.need}${g.unit ? ` ${g.unit}` : ""}`;
};

/** 완료 낙인 — 단계 목표를 이루면 한 번 찍힌다 */
function DoneStamp() {
  return (
    <span className="tut-anim pointer-events-none inline-flex items-center px-2 py-[2px] text-[12px] font-bold tracking-[0.2em]"
      style={{ fontFamily: TITLE_FONT, color: "#c9e3a2", border: "1.5px solid #8fae64", borderRadius: 2, background: "rgba(40,52,26,0.55)", textShadow: "0 1px 1px #000", animation: "tut-stamp 420ms cubic-bezier(.2,1.3,.4,1) both" }}>
      {t("완료")}
    </span>
  );
}

/**
 * 교관 대화창 — 화면 아래 가운데(레벨업·일시정지 화면이 열려 있으면 위로 올라가 한 줄로 줄어든다).
 * 설명 단계는 「다음」(Enter), 목표 단계는 목표를 이루면 저절로 넘어간다.
 */
export function TutorialGuide({ index, prog, done, compact, touch, onNext, onFinish }: {
  index: number; prog: number; done: boolean; compact: boolean; touch: boolean; onNext: () => void; onFinish: () => void;
}) {
  const st = TUT_STEPS[index]; if (!st) return null;
  const last = index === TUT_STEPS.length - 1, total = TUT_STEPS.length;
  const title = t(st.title), text = t(touch && st.touch ? st.touch : st.text);
  const nextBtn = !st.goal || done;

  if (compact) return (
    <div className="pointer-events-none absolute left-1/2 top-2 z-40 w-[min(94vw,600px)] -translate-x-1/2 p-[1.5px] sm:top-3" style={{ clipPath: chamfer(8), background: RIM }} role="status" aria-live="polite">
      <div className="flex items-center gap-3 px-3 py-2" style={{ clipPath: chamfer(7), ...FILL }}>
        <InstructorCrest size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-[14px] tracking-[0.04em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f0d9a6", textShadow: "0 1px 1px #000" }}>{title}</span>
            <span className="ml-auto shrink-0 text-[11px] font-bold tabular-nums" style={{ color: UI.dim }}>{index + 1} / {total}</span>
          </div>
          <p className="line-clamp-2 text-[12px] leading-[17px]" style={{ color: "#dccdab" }}>{text}</p>
        </div>
      </div>
    </div>
  );

  return (
    // 터치 기기: 조이스틱·점프 단추를 가리지 않게(세로 화면은 그 위로, 가로 화면은 둘 사이로)
    <div key={index} className={`tut-anim pointer-events-none absolute bottom-3 left-1/2 z-40 w-[min(96vw,640px)] -translate-x-1/2 sm:bottom-6 ${touch ? "tut-touch" : ""}`} style={{ animation: "tut-in 360ms cubic-bezier(.2,.8,.3,1) both" }}>
      <div className="p-[2px] drop-shadow-[0_10px_24px_rgba(0,0,0,0.7)]" style={{ clipPath: chamfer(11), background: RIM }} role="dialog" aria-label={t("훈련 {n}단계 — {title}", { n: index + 1, title })}>
        <div className="relative px-4 pb-3.5 pt-3 sm:px-5" style={{ clipPath: chamfer(10), ...FILL }}>
          {/* 머리: 교관 문장 · 이름 · 단계 */}
          <div className="flex items-start gap-3.5">
            <InstructorCrest />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold tracking-[0.3em]" style={{ color: "#b89a66", fontFamily: TITLE_FONT }}>{t("훈련 교관")}</span>
                <span aria-hidden className="h-px flex-1" style={{ background: UI.line }} />
                <span className="hidden sm:inline"><StepPips i={index} total={total} /></span>
                <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: UI.dim }}>{index + 1} / {total}</span>
              </div>
              <h3 className="mt-0.5 text-[19px] leading-tight tracking-[0.05em] sm:text-[21px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f2dcaa", textShadow: "0 -1px 0 rgba(0,0,0,0.9), 0 2px 3px rgba(0,0,0,0.7)" }}>{title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-[21px] sm:text-[14px]" style={{ color: "#e3d5b5", textShadow: "0 1px 2px #000" }}>{text}</p>
              {!touch && st.keys && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{st.keys.map((k) => <Keycap key={k} k={t(k)} />)}</div>
              )}
            </div>
          </div>

          {/* 목표(퀘스트 추적) */}
          {st.goal && (
            <div className="mt-3 border-t pt-2.5" style={{ borderColor: "#3a2f22" }}>
              <div className="mb-1.5 flex items-center gap-2 text-[12.5px]">
                <span aria-hidden className="h-[6px] w-[6px] rotate-45" style={{ background: done ? "#a9d38c" : UI.gold }} />
                <span className="font-bold" style={{ color: done ? "#c9e3a2" : "#e8d6ae" }}>{t(st.goal.label)}</span>
                <span className="ml-auto font-bold tabular-nums" style={{ color: done ? "#c9e3a2" : "#d8c49a" }}>{fmtProg(st, prog)}</span>
                {done && <DoneStamp />}
              </div>
              <GoalBar prog={prog} need={st.goal.need} done={done} />
            </div>
          )}

          {/* 마지막 단계: 훈련 보상 */}
          {last && (
            <div className="mt-3 flex items-center gap-3 border-t pt-2.5 text-[12.5px]" style={{ borderColor: "#3a2f22" }}>
              <span className="font-bold tracking-[0.16em]" style={{ color: "#b89a66", fontFamily: TITLE_FONT }}>{t("훈련 보상")}</span>
              <span className="flex items-center gap-1 font-bold" style={{ color: "#efe2c4" }}><IconTicket className="h-4 w-4" color="#d6b77a" />{t("뽑기권 {n}", { n: TUTORIAL_REWARD.tickets })}</span>
              <span className="flex items-center gap-1 font-bold" style={{ color: "#efe2c4" }}><CoinIcon className="h-4 w-4" />{t("골드 {n}", { n: TUTORIAL_REWARD.gold.toLocaleString() })}</span>
            </div>
          )}

          {/* 다음 */}
          {nextBtn && (
            <div className="mt-3 flex items-center justify-end gap-2">
              {!touch && <span className="flex items-center gap-1.5 text-[11.5px] font-bold" style={{ color: UI.dim }}>{tj("{key} 로 넘기기", { key: <Keycap k="Enter" small /> })}</span>}
              <button type="button" onClick={last ? onFinish : onNext}
                className="pointer-events-auto relative inline-flex items-center gap-2 px-5 py-1.5 text-[14px] font-bold tracking-[0.08em] transition hover:brightness-115 active:translate-y-px"
                style={{ fontFamily: TITLE_FONT, color: "#f7e8c4", clipPath: chamfer(5), background: "linear-gradient(180deg,#8a6634 0%,#6a4c24 48%,#4a3416 100%)", boxShadow: "inset 0 1px 0 rgba(255,240,210,0.25), inset 0 -2px 0 rgba(0,0,0,0.35)", textShadow: "0 1px 1px #000" }}>
                {last ? t("훈련 마치기") : done ? t("바로 다음으로") : t("다음")}
                <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden><path d="M2 1l5 4-5 4z" fill="#f0d9a6" /></svg>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 화면 위 가운데 「튜토리얼 건너뛰기」 — 비회원 체험판도 같은 모양(label·z 만 바꿔서) 쓴다 */
export function TutSkipButton({ onClick, label, z = "z-30" }: { onClick: () => void; label?: string; z?: "z-30" | "z-[70]" }) {
  return (
    <button type="button" onClick={onClick}
      // 좁은·중간 화면: 왼쪽 위 유닛 프레임 바로 아래 / 넓은 화면(lg): 위 가운데
      className={`pointer-events-auto absolute left-1.5 top-[92px] ${z} p-[1px] transition hover:brightness-125 sm:left-3 sm:top-[136px] lg:left-1/2 lg:top-3 lg:-translate-x-1/2`}
      style={{ clipPath: chamfer(6), background: "linear-gradient(180deg,#7a6440,#2a1d0e)" }}>
      <span className="flex items-center gap-2 px-3.5 py-1.5 text-[12.5px] font-bold tracking-[0.1em]" style={{ clipPath: chamfer(5), background: "rgba(14,11,8,0.88)", color: "#e0cfa6", fontFamily: TITLE_FONT }}>
        {label ?? t("튜토리얼 건너뛰기")}
        <svg viewBox="0 0 14 10" className="h-2.5 w-3.5" aria-hidden><path d="M1 1l4.5 4L1 9zM7 1l4.5 4L7 9z" fill="#b89a66" /><path d="M12.6 1v8" stroke="#b89a66" strokeWidth="1.4" /></svg>
      </span>
    </button>
  );
}

/** 건너뛰기 확인 — 보상은 끝까지 마쳐야 받는다는 것과 가이드에서 다시 할 수 있다는 것을 알려 준다 */
export function TutSkipConfirm({ onSkip, onCancel }: { onSkip: () => void; onCancel: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === "Escape") { e.stopImmediatePropagation(); onCancel(); } }; // 엔진의 ESC(일시정지)까지 가지 않게
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onCancel]);
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal aria-label={t("튜토리얼 건너뛰기")}>
      <div className="tut-anim w-full max-w-[400px] p-[2px] drop-shadow-[0_14px_30px_rgba(0,0,0,0.75)]" style={{ clipPath: chamfer(12), background: RIM, animation: "tut-in 260ms ease-out both" }}>
        <div className="px-6 pb-5 pt-5 text-center" style={{ clipPath: chamfer(11), ...FILL }}>
          <div className="flex justify-center"><InstructorCrest size={50} /></div>
          <h3 className="mt-3 text-[20px] tracking-[0.06em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f2dcaa", textShadow: "0 2px 3px rgba(0,0,0,0.7)" }}>{t("훈련을 건너뛸까?")}</h3>
          <p className="mt-2 text-[13.5px] leading-[21px]" style={{ color: "#dccdab" }}>
            {tj("끝까지 마치면 {reward}을 준다.", { reward: <b style={{ color: "#f0d9a6" }}>{t("뽑기권 {n}장 · 골드 {gold}", { n: TUTORIAL_REWARD.tickets, gold: TUTORIAL_REWARD.gold.toLocaleString() })}</b> })}<br />
            {t("건너뛰어도 가이드에서 언제든 다시 훈련할 수 있다.")}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={onCancel} className="py-2 text-[14px] font-bold tracking-[0.06em] transition hover:brightness-115 active:translate-y-px"
              style={{ fontFamily: TITLE_FONT, color: "#f7e8c4", clipPath: chamfer(5), background: "linear-gradient(180deg,#8a6634 0%,#6a4c24 48%,#4a3416 100%)", boxShadow: "inset 0 1px 0 rgba(255,240,210,0.25)", textShadow: "0 1px 1px #000" }}>{t("계속 훈련하기")}</button>
            <button type="button" onClick={onSkip} className="py-2 text-[14px] font-bold tracking-[0.06em] transition hover:brightness-125 active:translate-y-px"
              style={{ fontFamily: TITLE_FONT, color: "#e2dccd", clipPath: chamfer(5), background: "linear-gradient(180deg,#45423d 0%,#2f2d29 50%,#201f1c 100%)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", textShadow: "0 1px 1px #000" }}>{t("건너뛰기")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── 강조 테(코치 마크 공용) ─────────────────────────
type Box = { x: number; y: number; w: number; h: number };
/** sel 요소의 화면 위치를 따라간다(크기 변화·스크롤·늦게 뜨는 요소 포함 — 0.25초마다 다시 잰다) */
function useTargetBox(sel: string | null, rootRef?: React.RefObject<HTMLElement | null>): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    if (!sel) return;
    const measure = () => {
      const root = rootRef?.current ?? null;
      const el = (root ?? document).querySelector(sel) as HTMLElement | null;
      const r = el?.getBoundingClientRect();
      const base = root?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const next = r && r.width > 0 && r.height > 0 ? { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height } : null;
      setBox((b) => (b && next && Math.abs(b.x - next.x) < 0.5 && Math.abs(b.y - next.y) < 0.5 && Math.abs(b.w - next.w) < 0.5 && Math.abs(b.h - next.h) < 0.5 ? b : next));
    };
    measure();
    const id = window.setInterval(measure, 250);
    window.addEventListener("resize", measure); window.addEventListener("scroll", measure, true);
    return () => { window.clearInterval(id); window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [sel, rootRef]);
  return sel ? box : null; // 대상이 없는 단계(가운데 안내)는 지난 위치를 쓰지 않음
}
/** 청동 모서리 꺾쇠 테 */
function BracketFrame({ box, pad = 6 }: { box: Box; pad?: number }) {
  const c = 16, s = { position: "absolute" as const, width: c, height: c, borderColor: "#f3d892", filter: "drop-shadow(0 1px 1px #000)" };
  return (
    <div className="tut-anim pointer-events-none absolute" style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, animation: "tut-frame 320ms ease-out both" }} aria-hidden>
      <div className="absolute inset-0" style={{ border: "2px solid rgba(232,196,122,0.92)", borderRadius: 3, boxShadow: "0 0 0 2px rgba(0,0,0,0.6), inset 0 0 0 1px rgba(0,0,0,0.55), 0 0 18px rgba(232,190,110,0.45), inset 0 0 14px rgba(232,190,110,0.18)" }} />
      <span style={{ ...s, left: -4, top: -4, borderLeft: "4px solid", borderTop: "4px solid" }} />
      <span style={{ ...s, right: -4, top: -4, borderRight: "4px solid", borderTop: "4px solid" }} />
      <span style={{ ...s, left: -4, bottom: -4, borderLeft: "4px solid", borderBottom: "4px solid" }} />
      <span style={{ ...s, right: -4, bottom: -4, borderRight: "4px solid", borderBottom: "4px solid" }} />
    </div>
  );
}
/**
 * 게임 HUD 강조 — 청동 꺾쇠 테 + 이름표. dim=true(설명 단계)면 나머지 화면을 눌러 그 부분만 밝게 남긴다.
 * 목표 단계(질주·레벨업·상자)는 플레이를 가리지 않게 테와 이름표만.
 */
export function TutHighlight({ sel, rootRef, dim = false, label }: { sel: string; rootRef: React.RefObject<HTMLElement | null>; dim?: boolean; label?: string }) {
  const box = useTargetBox(sel, rootRef);
  if (!box) return null;
  // 오른쪽 HUD(미니맵·전황)는 아래에 다른 패널이 붙어 있어 이름표를 왼쪽 옆에, 왼쪽 HUD 는 아래에
  const vw = typeof window !== "undefined" ? window.innerWidth : 1600, right = box.x + box.w / 2 > vw / 2;
  const tagPos: React.CSSProperties = right
    ? { right: vw - box.x + 14, top: box.y + box.h / 2, transform: "translateY(-50%)" }
    : { left: box.x - 6, top: box.y + box.h + 12 };
  return (
    <div className="pointer-events-none absolute inset-0 z-[15]">
      {dim && <div className="tut-anim absolute" style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12, borderRadius: 4, boxShadow: "0 0 0 9999px rgba(4,3,2,0.5)", animation: "tut-in 300ms ease-out both" }} />}
      <BracketFrame key={sel} box={box} />
      {label && (
        <div className="absolute" style={tagPos}>
          <span className="tut-anim block whitespace-nowrap p-[1px]" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,#e8c47a,#6a4c24)", animation: "tut-in 320ms ease-out both" }}>
            <span className="flex items-center gap-1.5 px-2.5 py-[3px] text-[12px] font-bold tracking-[0.08em]" style={{ clipPath: chamfer(4), background: "rgba(14,11,8,0.92)", color: "#f0d9a6", fontFamily: TITLE_FONT }}>
              <span aria-hidden className="h-[5px] w-[5px] rotate-45" style={{ background: "#e8c47a" }} />{label}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── 메뉴 안내(코치 마크) ─────────────────────────
/**
 * 메인 메뉴 위에 하나씩 비추며 설명 — 비춘 곳 말고는 어둡게 덮고(클릭 막음) 설명 창을 그 옆에 띄운다.
 * Enter/→ 다음 · ← 이전 · Esc 안내 건너뛰기
 */
export function MenuTour({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const st = MENU_TOUR[i], last = i === MENU_TOUR.length - 1;
  const box = useTargetBox(st.sel ? `[data-tour="${st.sel}"]` : null);
  const [vw, setVw] = useState(1280), [vh, setVh] = useState(800);
  // 고정 레이어의 실제 크기(모바일 확대·스크롤바와 무관하게) — innerWidth/Height 대신 문서 뷰포트
  useLayoutEffect(() => { const f = () => { const d = document.documentElement; setVw(d.clientWidth); setVh(d.clientHeight); }; f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const next = () => (last ? onDone() : setI((n) => n + 1));
  const prev = () => setI((n) => Math.max(0, n - 1));
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.code === "ArrowLeft") { e.preventDefault(); prev(); }
      else if (e.code === "Escape") { e.preventDefault(); onDone(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // 설명 창 위치 — 대상이 화면 아래쪽이면 위에, 위쪽이면 아래에. 가로는 화면 안으로(여백 16px)
  const W = Math.min(vw - 32, 360), PAD = 10;
  // 가운데 정렬은 translate 속성으로(등장 애니메이션이 transform 을 쓰므로 겹치지 않게)
  let pos: React.CSSProperties = { left: "50%", top: "50%", translate: "-50% -50%" };
  if (box) {
    const cx = box.x + box.w / 2, left = Math.max(16, Math.min(vw - 16 - W, cx - W / 2));
    const below = box.y + box.h / 2 < vh * 0.5;
    pos = below ? { left, top: box.y + box.h + PAD + 12 } : { left, top: box.y - PAD - 12, translate: "0 -100%" }; // 위쪽: 창 높이만큼 끌어올림
    // 화면 왼쪽 끝에 세로로 붙은 요소(출석·임무)는 오른쪽 옆에 — 옆에 창이 들어갈 자리가 있을 때만(좁은 화면은 위/아래)
    if (box.h > box.w * 1.4 && box.x < 120 && box.x + box.w + PAD + 14 + W + 16 <= vw) pos = { left: Math.min(vw - 16 - W, box.x + box.w + PAD + 14), top: Math.max(16, Math.min(vh - 230, box.y)) };
  }

  return (
    <div className="fixed inset-0 z-[85]" role="dialog" aria-modal aria-label={t("메뉴 안내")}>
      <TutStyles />
      {/* 어둠 + 비춘 구멍(테두리 그림자로 나머지를 덮음) — 클릭은 바닥 막이가 받는다 */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} style={{ background: box ? "transparent" : "rgba(4,3,2,0.72)" }} />
      {box && (
        <>
          <div className="pointer-events-none absolute transition-all duration-300 ease-out" style={{ left: box.x - 8, top: box.y - 8, width: box.w + 16, height: box.h + 16, borderRadius: 6, boxShadow: "0 0 0 9999px rgba(4,3,2,0.72)" }} />
          <BracketFrame key={i} box={box} pad={8} />
        </>
      )}
      {/* 설명 창 */}
      <div key={i} className="tut-anim absolute p-[2px] drop-shadow-[0_12px_26px_rgba(0,0,0,0.75)]" style={{ ...pos, width: W, clipPath: chamfer(10), background: RIM, animation: "tut-in 280ms ease-out both" }}>
        <div className="px-4 pb-3.5 pt-3" style={{ clipPath: chamfer(9), ...FILL }}>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold tracking-[0.28em]" style={{ color: "#b89a66", fontFamily: TITLE_FONT }}>{t("메뉴 안내")}</span>
            <span aria-hidden className="h-px flex-1" style={{ background: UI.line }} />
            <span className="text-[11px] font-bold tabular-nums" style={{ color: UI.dim }}>{i + 1} / {MENU_TOUR.length}</span>
          </div>
          <h3 className="mt-1 text-[19px] tracking-[0.05em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f2dcaa", textShadow: "0 2px 3px rgba(0,0,0,0.7)" }}>{t(st.title)}</h3>
          <p className="mt-1.5 text-[13.5px] leading-[21px]" style={{ color: "#e3d5b5" }}>{t(st.text)}</p>
          <div className="mt-3 flex items-center gap-2">
            {!last && <button type="button" onClick={onDone} className="text-[12px] font-bold underline-offset-4 transition hover:underline" style={{ color: UI.dim }}>{t("안내 건너뛰기")}</button>}
            <span className="ml-auto" />
            {i > 0 && (
              <button type="button" onClick={prev} className="px-3.5 py-1.5 text-[13px] font-bold tracking-[0.06em] transition hover:brightness-125"
                style={{ fontFamily: TITLE_FONT, color: "#e2dccd", clipPath: chamfer(5), background: "linear-gradient(180deg,#45423d 0%,#2f2d29 50%,#201f1c 100%)", textShadow: "0 1px 1px #000" }}>{t("이전")}</button>
            )}
            <button type="button" onClick={next} autoFocus className="px-4 py-1.5 text-[13px] font-bold tracking-[0.06em] transition hover:brightness-115 active:translate-y-px"
              style={{ fontFamily: TITLE_FONT, color: "#f7e8c4", clipPath: chamfer(5), background: "linear-gradient(180deg,#8a6634 0%,#6a4c24 48%,#4a3416 100%)", boxShadow: "inset 0 1px 0 rgba(255,240,210,0.25)", textShadow: "0 1px 1px #000" }}>
              {last ? t("모험 시작") : t("다음")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
