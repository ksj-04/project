"use client";

// 메타 화면(룬·랭킹·생존·가이드) 공용 UI 키트 — "녹슨 철 + 석판 + 청동 글씨" 톤.
// 뽑기·스테이지 선택 화면(유저 제작 아트)과 같은 결: 배경 일러스트가 주인공이고, 창은 절제된 흑철 패널.
// 원칙: 네온 글로우·파티클·회전·맥동 없음. 색은 청동/양피지 계열, 등급색은 글자에만.
import { useState } from "react";
import { t, getLang } from "@/lib/i18n";

// ───────────────────────── 색 토큰 ─────────────────────────
export const UI = {
  gold: "#d6b77a",      // 제목·강조(청동 금)
  bronze: "#8a6a3a",    // 테두리
  text: "#e9e1cf",      // 본문(양피지)
  dim: "#a39880",       // 보조 글
  faint: "#6f675a",     // 비활성
  line: "rgba(170,140,90,0.22)",
  good: "#a9d38c",      // 다음 단계 수치(차분한 초록)
  bad: "#e08a7a",
} as const;
export const TITLE_FONT = "var(--font-title), 'Nanum Myeongjo', 'Batang', serif";

// 미세한 돌 질감(SVG 노이즈) — 평평한 단색 패널이 '웹 카드'처럼 보이지 않게
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.45 0 0 0 0 0.38 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

// ───────────────────────── 배경 ─────────────────────────
/** 풀스크린 일러스트 + 가독성용 어둠(뽑기 화면과 같은 처리) */
export function SceneBackdrop({ img, pos = "center", soft = false }: { img: string; pos?: string; soft?: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 bg-black">
      {/* soft: 채도가 강한 일러스트(성당 홀 등)를 한 톤 눌러 창이 묻히지 않게 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={img} alt="" draggable={false} className="h-full w-full object-cover" style={{ objectPosition: pos, filter: soft ? "saturate(0.6) brightness(0.85)" : undefined }} />
      <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/45 to-black/80" />
      <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 45%, transparent 40%, rgba(0,0,0,0.6) 100%)" }} />
    </div>
  );
}

// ───────────────────────── 제목 석판 ─────────────────────────
const PLATE = "polygon(18px 0, calc(100% - 18px) 0, 100% 50%, calc(100% - 18px) 100%, 18px 100%, 0 50%)";
/** 철테 석판 제목(스테이지 선택 타이틀과 같은 결) + 아래 한 줄 설명 */
export function SceneTitle({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="relative z-10 flex flex-col items-center">
      <div className="p-[3px] drop-shadow-[0_6px_10px_rgba(0,0,0,0.7)]" style={{ clipPath: PLATE, background: "linear-gradient(180deg,#b38c52 0%,#5a4022 45%,#2a1d0e 55%,#8a6a3a 100%)" }}>
        <div className="p-[2px]" style={{ clipPath: PLATE, background: "#140e08" }}>
          <div className="px-12 py-2 sm:px-16" style={{ clipPath: PLATE, backgroundColor: "#4a4741", backgroundImage: `${NOISE}, linear-gradient(180deg,#6a665e 0%,#4b4842 45%,#35332f 100%)`, boxShadow: "inset 0 2px 0 rgba(255,255,255,0.12), inset 0 -3px 6px rgba(0,0,0,0.5)" }}>
            <h2 className="whitespace-nowrap text-center text-2xl tracking-[0.12em] sm:text-3xl"
              style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#e7cf9c", textShadow: "0 -1px 0 rgba(0,0,0,0.85), 0 1px 0 rgba(255,236,200,0.18), 0 2px 3px rgba(0,0,0,0.6)" }}>
              {title}
            </h2>
          </div>
        </div>
      </div>
      {desc && <p className="mt-2 max-w-2xl px-4 text-center text-[13px] font-bold text-slate-200/85 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-sm">{desc}</p>}
    </div>
  );
}

// ───────────────────────── 창(패널) ─────────────────────────
function Rivet({ className }: { className: string }) {
  return <span aria-hidden className={`pointer-events-none absolute h-[5px] w-[5px] rounded-full ${className}`} style={{ background: "radial-gradient(circle at 35% 35%, #e0c590, #6a4e24 70%)", boxShadow: "0 1px 1px #000" }} />;
}
/** 흑철 창 — 왼쪽 정렬 헤더(◆ 제목) + 오른쪽 슬롯. 본문은 bodyClass 로 패딩/스크롤 조정 */
export function Panel({ title, right, className = "", bodyClass = "", children }: { title?: React.ReactNode; right?: React.ReactNode; className?: string; bodyClass?: string; children: React.ReactNode }) {
  return (
    <div className={`relative flex flex-col rounded-[3px] ${className}`}
      style={{ border: "1px solid #5f4b2e", backgroundColor: "rgba(15,13,11,0.9)", backgroundImage: NOISE, boxShadow: "0 0 0 1px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,225,170,0.06), 0 14px 34px rgba(0,0,0,0.6)" }}>
      {title && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b px-4" style={{ borderColor: "#3f3322", background: "linear-gradient(180deg,rgba(52,43,31,0.9),rgba(24,20,15,0.9))" }}>
          <span aria-hidden className="h-[6px] w-[6px] rotate-45" style={{ background: UI.gold }} />
          <span className="text-[15px] tracking-[0.06em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#dcc59a", textShadow: "0 1px 0 #000" }}>{title}</span>
          <span className="ml-auto">{right}</span>
        </div>
      )}
      <div className={`relative min-h-0 flex-1 p-4 ${bodyClass}`}>{children}</div>
      <Rivet className="left-1.5 top-1.5" /><Rivet className="right-1.5 top-1.5" /><Rivet className="bottom-1.5 left-1.5" /><Rivet className="bottom-1.5 right-1.5" />
    </div>
  );
}

/** 창 안 소제목 — 작은 청동 글씨 + 가는 선 */
export function SubHead({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`mb-2 mt-4 flex items-center gap-2 first:mt-0 ${className}`}>
      <span className="text-[12px] font-bold tracking-[0.08em]" style={{ color: "#b89a66" }}>{children}</span>
      <span className="h-px flex-1" style={{ background: UI.line }} />
    </div>
  );
}

// ───────────────────────── 버튼 ─────────────────────────
const BTN = {
  primary: { bg: "linear-gradient(180deg,#8a6634 0%,#6a4c24 48%,#4a3416 100%)", border: "#c09a5a", color: "#f7e8c4" },
  secondary: { bg: "linear-gradient(180deg,#45423d 0%,#2f2d29 50%,#201f1c 100%)", border: "#77705f", color: "#e2dccd" },
} as const;
export function Btn({ variant = "primary", className = "", children, disabled, onClick }: { variant?: keyof typeof BTN; className?: string; children: React.ReactNode; disabled?: boolean; onClick?: () => void }) {
  const v = BTN[variant];
  return (
    <button onClick={onClick} disabled={disabled}
      className={`relative inline-flex items-center justify-center gap-2 rounded-[3px] font-bold tracking-[0.06em] transition hover:brightness-115 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:grayscale disabled:hover:brightness-100 ${className}`}
      style={{ background: v.bg, border: `1px solid ${v.border}`, color: v.color, fontFamily: TITLE_FONT, textShadow: "0 1px 1px #000", boxShadow: "inset 0 1px 0 rgba(255,240,210,0.25), inset 0 -2px 0 rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.7), 0 4px 10px rgba(0,0,0,0.5)" }}>
      {children}
    </button>
  );
}

/** 뒤로 — 스테이지 선택과 같은 이미지 버튼(없으면 무쇠 버튼). 그림에 "← 뒤로"가 박혀 있어 한국어가 아니면 무쇠 버튼으로 */
export function BackBtn({ onClick, label: rawLabel = "뒤로" }: { onClick: () => void; label?: string }) {
  const [failed, setFailed] = useState(false);
  const label = t(rawLabel);
  return (
    <button onClick={onClick} aria-label={label} className="relative transition-transform duration-150 hover:scale-[1.03] active:scale-95">
      {failed || getLang() !== "ko"
        // 무쇠 버튼 겉모양(Btn secondary)만 — 버튼 안에 버튼을 넣지 않게 span 으로
        ? <span className="relative inline-flex items-center justify-center gap-2 rounded-[3px] px-8 py-2.5 text-base font-bold tracking-[0.06em] transition hover:brightness-115"
            style={{ background: BTN.secondary.bg, border: `1px solid ${BTN.secondary.border}`, color: BTN.secondary.color, fontFamily: TITLE_FONT, textShadow: "0 1px 1px #000", boxShadow: "inset 0 1px 0 rgba(255,240,210,0.25), inset 0 -2px 0 rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.7), 0 4px 10px rgba(0,0,0,0.5)" }}>← {label}</span>
        // eslint-disable-next-line @next/next/no-img-element
        : <img src="/ui/btn-stage-back.png" alt={label} draggable={false} onError={() => setFailed(true)} className="h-12 w-auto select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-14" />}
    </button>
  );
}

/** 창 헤더/상단에 붙는 탭 — 각진 철판 탭 */
export function Tabs<T extends string>({ tabs, value, onChange, className = "" }: { tabs: { id: T; label: string; icon?: React.ReactNode }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`flex gap-[3px] ${className}`}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button key={t.id} onClick={() => onChange(t.id)}
            className="relative flex items-center gap-1.5 rounded-t-[3px] border px-4 py-2 text-[13px] font-bold tracking-wide transition"
            style={on
              ? { color: "#f1ddb0", borderColor: "#7a6040", borderBottomColor: "transparent", background: "linear-gradient(180deg,#3b3124,#1c1812)", textShadow: "0 1px 0 #000" }
              : { color: UI.dim, borderColor: "#3a3022", background: "rgba(10,9,8,0.75)" }}>
            {t.icon}{t.label}
            {on && <span aria-hidden className="absolute inset-x-2 top-0 h-[2px]" style={{ background: UI.gold }} />}
          </button>
        );
      })}
    </div>
  );
}

/** 재화 표시 — 작은 흑철 명판 */
export function ResChip({ icon, value, label }: { icon: React.ReactNode; value: string; label?: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-[3px] border px-2.5 py-1" style={{ borderColor: "#4d3e28", background: "rgba(12,10,8,0.82)", boxShadow: "inset 0 1px 0 rgba(255,225,170,0.06)" }}>
      {icon}
      {label && <span className="text-[11px] font-bold" style={{ color: UI.dim }}>{label}</span>}
      <span className="text-sm font-bold tabular-nums" style={{ color: UI.text }}>{value}</span>
    </div>
  );
}

/** 인벤토리 칸 — 정사각 철틀. color 를 주면 윗변에 등급색 한 줄 */
export function Slot({ children, size = 48, color, dim = false, className = "" }: { children: React.ReactNode; size?: number; color?: string; dim?: boolean; className?: string }) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-[3px] ${dim ? "opacity-50 grayscale" : ""} ${className}`}
      style={{ width: size, height: size, border: "1px solid #5a4a32", background: "radial-gradient(circle at 50% 35%, #2a251e, #0c0a08 75%)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.8), inset 0 2px 6px rgba(0,0,0,0.7)" }}>
      {children}
      {color && <span aria-hidden className="absolute inset-x-0 top-0 h-[2px]" style={{ background: color, opacity: 0.85 }} />}
    </span>
  );
}

/** 공용 키프레임(최소한) — 화면 전환 페이드, 각인 성공 플래시 */
export function UiStyles() {
  return (
    <style>{`
      @keyframes uiIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      .uiIn { animation: uiIn .3s ease-out both; }
      @keyframes uiFlash { 0% { filter: brightness(1.9); } 100% { filter: none; } }
      .uiFlash { animation: uiFlash .6s ease-out both; }
      @keyframes uiToast { 0% { opacity: 0; transform: translateY(4px); } 15%,75% { opacity: 1; transform: none; } 100% { opacity: 0; } }
      .uiToast { animation: uiToast 1.6s ease-out both; }
      @media (prefers-reduced-motion: reduce) { .uiIn,.uiFlash,.uiToast { animation: none; } }
    `}</style>
  );
}

// ───────────────────────── 영웅 문장 크롭 ─────────────────────────
/** cemb-*.webp(224×290 액자형 카드)에서 초상 아트 부분만 잘라 원/사각 틀을 꽉 채운다 */
export function EmblemArt({ src, className = "", dim = false }: { src: string; className?: string; dim?: boolean }) {
  return (
    <span className={`relative block overflow-hidden ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className={`absolute select-none ${dim ? "brightness-[0.4] grayscale" : ""}`}
        style={{ width: "190%", maxWidth: "none", left: "-45%", top: "-47.5%" }} />
    </span>
  );
}

// ───────────────────────── 아이콘(단색 청동 선화 + 재화) ─────────────────────────
const ig = (id: string, a: string, b: string) => <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>;
export function IconLock({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icLkB", "#d9bd85", "#6e5226")}{ig("icLkS", "#c9c3b6", "#6d685e")}</defs>
      <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="#1a1208" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="url(#icLkS)" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="4.5" y="10.5" width="15" height="11" rx="2" fill="url(#icLkB)" stroke="#3a2808" strokeWidth="1.1" />
      <circle cx="12" cy="15" r="1.7" fill="#2a1a06" /><path d="M11.2 15.5h1.6l-.4 3h-.8z" fill="#2a1a06" />
    </svg>
  );
}
// 선화 아이콘 공통 틀
function Line({ className = "", children, color = UI.gold }: { className?: string; children: React.ReactNode; color?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
}
export const IconSkull = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M12 3c-4.7 0-8 3.2-8 7.5 0 2.6 1.2 4.4 2.8 5.4V19a1.4 1.4 0 0 0 1.4 1.4h7.6a1.4 1.4 0 0 0 1.4-1.4v-3.1c1.6-1 2.8-2.8 2.8-5.4C20 6.2 16.7 3 12 3z" /><circle cx="8.8" cy="11.4" r="1.8" /><circle cx="15.2" cy="11.4" r="1.8" /><path d="M10 20.4v-2M14 20.4v-2" /></Line>;
export const IconBolt = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M13.5 2.5L5 13.5h6l-1.5 8 9-11.5h-6z" /></Line>;
export const IconHourglass = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M6 3h12M6 21h12M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9" /><path d="M9.5 18.5h5" /></Line>;
export const IconSwords = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M4 4l10 10M4 4h3l9.5 9.5M4 4v3l9.5 9.5M20 4L10 14M20 4h-3l-2.5 2.5M20 4v3l-2.5 2.5" /><path d="M13 15.5l2.5 2.5M11 15.5L8.5 18M16.5 19.5l1.5 1.5M7.5 19.5L6 21" /></Line>;
export const IconCrown = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M3.5 17.5L2.5 7.5l5 4 4.5-6.5 4.5 6.5 5-4-1 10z" /><path d="M3.5 20.5h17" /></Line>;
export const IconTicket = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" /><path d="M15 7.5v9" strokeDasharray="1.5 1.5" /></Line>;
export const IconMedal = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M8 2.5l2.5 6M16 2.5l-2.5 6" /><circle cx="12" cy="15" r="6" /><path d="M12 12l1 2 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5L11 14z" /></Line>;
export const IconBook = ({ className = "", color }: { className?: string; color?: string }) => <Line className={className} color={color}><path d="M12 6.5C10 5 6.5 4.5 3.5 5v13c3-.5 6.5 0 8.5 1.5 2-1.5 5.5-2 8.5-1.5V5c-3-.5-6.5 0-8.5 1.5z" /><path d="M12 6.5v13" /></Line>;

// 재화 아이콘(작게만 쓰이므로 색을 유지 — 재화 구분용)
export function ShardIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs><linearGradient id="shdG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e6d6f0" /><stop offset="0.5" stopColor="#9b78c4" /><stop offset="1" stopColor="#3e2a5e" /></linearGradient></defs>
      <path d="M12 2 L18.5 9 L12 22 L5.5 9 Z" fill="url(#shdG)" stroke="#1c1228" strokeWidth="1" strokeLinejoin="round" />
      <path d="M12 2 L14.8 9 L12 22 L9.2 9 Z" fill="#fff" opacity="0.18" /><path d="M5.5 9 H18.5" stroke="#fff" strokeOpacity="0.3" strokeWidth="0.8" />
    </svg>
  );
}
export function CoinIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9.5" fill="#b8872e" stroke="#4a3008" strokeWidth="1.3" /><circle cx="12" cy="12" r="6.6" fill="#d9a948" stroke="#8a5f18" strokeWidth="1" />
      <path d="M12 8l1.1 2.3 2.5.3-1.9 1.7.5 2.5-2.2-1.3-2.2 1.3.5-2.5-1.9-1.7 2.5-.3z" fill="#8a5f18" />
    </svg>
  );
}
export const PowerIcon = ({ className = "" }: { className?: string }) => <IconSwords className={className} />;
