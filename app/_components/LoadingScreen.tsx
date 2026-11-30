"use client";

// 전장 입장 로딩 화면 — "전장의 문 앞에 선다".
//  · 그 스테이지의 아치 문(public/stages/load/<id>.webp)이 가운데에 서고, 문 안 풍경을 크게 흐린 배경이 화면을 채운다.
//  · 테마별 공기(반딧불·모래먼지·눈·불티·포자·수정 빛알갱이·낙엽·재) · 안개 · 빛줄기 — 그림 위에 덧칠하는 상자 없이 공기만 더한다.
//  · 오른쪽: 전장 이름(각인 글씨) · 설명 · 위험도 · 출전 영웅 명판 / 아래: 청동 진행 홈(실제 진행률 + 지금 하는 일) · 모험 수칙.
//  · 준비가 끝나면 문 안으로 걸어 들어가듯 확대되며 게임 화면으로.
// 성능 원칙: 엔진이 맵을 만드는 동안 메인 스레드가 1~2초 멈추므로, 모든 움직임은 transform/opacity 만 쓴다(합성 스레드에서 계속 부드럽게).
// 톤 원칙(mmoUi): 녹슨 철 + 청동 + 석판, 네온·이모지·유리 카드 없음, 등급색은 글자·가는 선에만.
import { useEffect, useMemo, useState } from "react";
import { TITLE_FONT, UI, EmblemArt } from "./mmoUi";
import { NOISE, chamfer } from "./questUi";
import { ModMedallion } from "./WeeklyScenes";
import { charEmblem, getCharacter, type Grade } from "@/lib/game/content3d";
import type { WeeklyChallenge } from "@/lib/game/weekly";
import { t } from "@/lib/i18n";

export interface LoadInfo {
  mode: "stage" | "survival" | "challenge" | "tutorial";
  artId: string;          // 아치·배경 아트(스테이지 id — 오래 생존하기/주간 도전은 초원)
  kicker: string;         // 위 작은 글씨("제 3 전장" 등)
  title: string;          // 전장 이름
  desc: string;           // 한 줄 설명
  danger: number;         // 위험도 0~4(0이면 표시 안 함)
  heroId: string;
  heroLevel: number;
  trial?: WeeklyChallenge | null;
}

/** 아트 미리 받기 — 메뉴·스테이지 선택에서 호출해 두면 로딩 화면이 뜨는 순간 그림이 이미 있다 */
export function preloadLoadArt(artId: string) {
  if (typeof window === "undefined") return;
  for (const src of [`/stages/load/${artId}.webp`, `/stages/load/${artId}-bg.webp`]) { const im = new Image(); im.decoding = "async"; im.src = src; }
}
/** 아치 그림이 디코드될 때까지(최대 ms) — 엔진이 메인 스레드를 막기 전에 그림부터 화면에 올리려고 */
export function waitLoadArt(artId: string, ms = 900): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const im = new Image(); im.src = `/stages/load/${artId}.webp`;
  return Promise.race([im.decode().catch(() => {}), new Promise<void>((r) => setTimeout(r, ms))]).then(() => {});
}

// ───────── 테마 ─────────
type Fx = "fireflies" | "dust" | "snow" | "embers" | "spores" | "motes" | "leaves" | "ash";
interface Theme { light: string; fog: string; accent: string; fx: Fx; pcol: string[] }
const THEMES: Record<string, Theme> = {
  plain:    { light: "255,232,170", fog: "205,222,196", accent: "#d9e8a8", fx: "fireflies", pcol: ["255,236,150", "230,255,170"] },
  desert:   { light: "255,214,150", fog: "232,204,152", accent: "#ecc57e", fx: "dust",      pcol: ["240,214,160", "214,180,120"] },
  snow:     { light: "212,236,255", fog: "222,236,250", accent: "#c4e6ff", fx: "snow",      pcol: ["255,255,255", "220,238,255"] },
  swamp:    { light: "200,172,255", fog: "172,150,204", accent: "#cdb0ff", fx: "spores",    pcol: ["200,255,170", "214,180,255"] },
  crystal:  { light: "150,226,255", fog: "150,170,232", accent: "#a6ecff", fx: "motes",     pcol: ["170,240,255", "214,190,255"] },
  deadwood: { light: "206,218,192", fog: "172,186,172", accent: "#cddab6", fx: "leaves",    pcol: ["168,120,64", "196,150,80", "120,96,60"] },
  badland:  { light: "255,192,124", fog: "212,172,132", accent: "#f2ad68", fx: "ash",       pcol: ["200,190,180", "150,140,132"] },
  lava:     { light: "255,142,62",  fog: "120,62,40",   accent: "#ffa25a", fx: "embers",    pcol: ["255,170,80", "255,110,40", "255,220,140"] },
  // 훈련장(같은 투기장, 튜토리얼) — 시련보다 한 톤 따뜻하고 차분한 노을빛
  trial:    { light: "255,200,140", fog: "150,112,92",  accent: "#e8c48a", fx: "embers",    pcol: ["255,205,150", "255,165,100", "255,232,195"] },
};
const TRIAL_THEME: Theme = { light: "255,120,90", fog: "120,60,50", accent: "#f0a890", fx: "embers", pcol: ["255,140,90", "255,90,60", "255,200,150"] };
const GRADE_NAME: Record<Grade, { n: string; c: string }> = {
  common: { n: "일반", c: "#c3c9d0" }, epic: { n: "에픽", c: "#bba2e6" }, legendary: { n: "레전드", c: "#e6bd66" }, mythic: { n: "신화", c: "#e88380" },
};
const TIPS = [
  "보스가 내려찍는 충격파는 점프로 피할 수 있습니다.",
  "중간보스를 쓰러뜨리면 열쇠를 얻습니다. 전장에 놓인 상자는 열쇠로 엽니다.",
  "황금 상자는 강력한 전설 스킬을 주지만, 필드의 적도 함께 강해집니다.",
  "자석을 주우면 흩어진 경험치와 골드를 한 번에 끌어옵니다.",
  "강화 선택지는 1·2·3 키로 고르고, R 키로 새로고침할 수 있습니다(판당 3회).",
  "ESC 메뉴에서 지금까지 모은 버프와 능력치를 확인할 수 있습니다.",
  "룬 각인소에서 새긴 룬은 모든 영웅에게 영구히 적용됩니다.",
  "같은 영웅을 여러 번 소환해 모은 사본으로 강화 레벨을 올릴 수 있습니다.",
];

// 결정적 난수(렌더마다 같은 값 — 서버/브라우저 렌더 일치, 리렌더 때 입자가 튀지 않게)
const h01 = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// ───────── 입자(공기) ─────────
interface P { x: number; y: number; s: number; dur: number; delay: number; sway: number; swayDur: number; col: string; front: boolean; rot: number }
function makeParticles(t: Theme): P[] {
  const n = { fireflies: 26, dust: 30, snow: 46, embers: 48, spores: 28, motes: 34, leaves: 16, ash: 34 }[t.fx];
  return Array.from({ length: n }, (_, i) => {
    const front = h01(i, 9) < 0.28; // 일부는 문 앞(크고 빠르게 — 깊이감)
    const base = { fireflies: [3, 5], dust: [2, 4], snow: [2, 5], embers: [2.5, 4.5], spores: [3, 6], motes: [2, 4], leaves: [7, 11], ash: [2, 4] }[t.fx];
    const s = (base[0] + h01(i, 1) * (base[1] - base[0])) * (front ? 1.7 : 1);
    const durR = { fireflies: [16, 26], dust: [16, 28], snow: [10, 20], embers: [6, 12], spores: [20, 32], motes: [8, 14], leaves: [11, 18], ash: [14, 24] }[t.fx];
    const dur = (durR[0] + h01(i, 2) * (durR[1] - durR[0])) * (front ? 0.7 : 1);
    const r2 = (v: number) => Math.round(v * 100) / 100; // 짧은 고정 자릿수(스타일 문자열이 서버·브라우저에서 똑같게)
    return {
      x: r2(h01(i, 3) * 100), y: r2(h01(i, 4) * 100), s: r2(s), dur: r2(dur), delay: r2(-h01(i, 5) * dur),
      sway: r2(8 + h01(i, 6) * 26), swayDur: r2(3 + h01(i, 7) * 5), col: t.pcol[i % t.pcol.length], front, rot: Math.round(h01(i, 8) * 360),
    };
  });
}
function Particle({ p, fx }: { p: P; fx: Fx }) {
  // 이동(바깥) · 흔들림(가운데) · 모양+수명(안쪽) — 세 겹 모두 transform/opacity 애니메이션
  const travel = fx === "snow" || fx === "leaves" || fx === "ash" ? "ls-fall" : fx === "dust" ? "ls-drift" : fx === "motes" ? "ls-hover" : "ls-rise";
  const start: React.CSSProperties = travel === "ls-fall" ? { left: `${p.x}%`, top: "-6vh" } : travel === "ls-drift" ? { left: "-6vw", top: `${18 + p.y * 0.7}%` } : travel === "ls-hover" ? { left: `${p.x}%`, top: `${10 + p.y * 0.8}%` } : { left: `${p.x}%`, bottom: "-6vh" };
  const glow = fx === "fireflies" || fx === "embers" || fx === "motes" || fx === "spores";
  const r2 = (v: number) => Math.round(v * 100) / 100;
  // 빛나는 입자는 상자를 키워 '하얗게 달군 심 + 색 번짐'으로 — 작은 상자에 그라디언트만 두면 심이 1px도 안 돼 묻힌다
  const g = r2(p.s * 2.8);
  const shape: React.CSSProperties = fx === "leaves"
    ? { width: p.s, height: p.s * 0.55, borderRadius: "60% 10% 60% 10%", background: `rgb(${p.col})`, opacity: 0.85, transform: `rotate(${p.rot}deg)` }
    : glow
      ? {
          width: g, height: fx === "embers" ? r2(g * 1.5) : g, margin: `${r2(-g / 2)}px 0 0 ${r2(-g / 2)}px`, borderRadius: "50%",
          background: `radial-gradient(${fx === "embers" ? "ellipse" : "circle"}, rgba(255,250,232,1) 0%, rgba(${p.col},1) 16%, rgba(${p.col},0.42) 34%, rgba(${p.col},0.12) 52%, rgba(${p.col},0) 70%)`,
        }
      : { width: p.s, height: p.s, borderRadius: "50%", background: `rgba(${p.col},0.8)` };
  const life = fx === "fireflies" || fx === "motes" || fx === "spores" ? `ls-twinkle ${r2(2 + (p.swayDur % 3))}s ease-in-out ${r2(p.delay % 3)}s infinite` : `ls-life ${p.dur}s linear ${p.delay}s infinite`;
  return (
    <div className="ls-anim absolute" style={{ ...start, animation: `${travel} ${p.dur}s linear ${p.delay}s infinite`, willChange: "transform" }}>
      <div className="ls-anim" style={{ animation: `ls-sway ${p.swayDur}s ease-in-out ${r2(p.delay % p.swayDur)}s infinite alternate`, ["--sw" as string]: `${p.sway}px` }}>
        <div className="ls-anim" style={{ animation: life }}>
          <div className={fx === "leaves" ? "ls-anim" : ""} style={{ ...shape, ...(fx === "leaves" ? { animation: `ls-spin ${r2(3 + (p.swayDur % 4))}s linear infinite` } : {}) }} />
        </div>
      </div>
    </div>
  );
}

// ───────── 장식 ─────────
/** 가운데 마름모 + 양쪽 덩굴 꺾쇠 구분선(청동) */
function Flourish({ width = 300, color = "#c9a45c" }: { width?: number; color?: string }) {
  return (
    <svg viewBox="0 0 300 18" width={width} height={(width * 18) / 300} aria-hidden style={{ overflow: "visible" }}>
      <defs><linearGradient id="lsFl" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="300" y2="0"><stop offset="0" stopColor={color} stopOpacity="0" /><stop offset="0.35" stopColor={color} /><stop offset="0.65" stopColor={color} /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d="M0 9 H128 M172 9 H300" stroke="url(#lsFl)" strokeWidth="1.2" />
      <path d="M128 9 C134 9 136 4 141 4 M172 9 C166 9 164 4 159 4 M128 9 C134 9 136 14 141 14 M172 9 C166 9 164 14 159 14" fill="none" stroke={color} strokeWidth="1" />
      <path d="M150 1.5 L157.5 9 L150 16.5 L142.5 9 Z" fill="#1a1208" stroke={color} strokeWidth="1.2" />
      <path d="M150 5.5 L153.5 9 L150 12.5 L146.5 9 Z" fill="#7a1d12" />
    </svg>
  );
}
/** 위험도 불꽃(새긴 금속 문양) — 켜짐=달군 청동, 꺼짐=식은 쇠 */
function DangerFlame({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 20 26" width={17} height={22} aria-hidden style={{ filter: lit ? "drop-shadow(0 1px 1px #000)" : undefined }}>
      <defs>
        <linearGradient id={lit ? "lsDfL" : "lsDfO"} x1="0" y1="0" x2="0" y2="1">
          {lit ? <><stop offset="0" stopColor="#ffe9b0" /><stop offset="0.45" stopColor="#f0a040" /><stop offset="1" stopColor="#8a3a0c" /></> : <><stop offset="0" stopColor="#4a4540" /><stop offset="1" stopColor="#24201c" /></>}
        </linearGradient>
      </defs>
      <path d="M10 25c-5 0-8.2-3.5-8.2-7.8 0-4.6 3.8-6.7 4.4-11.2 2.7 1.7 4 4.3 3.9 7 1.4-1.2 2.1-3.1 2.1-5 3.2 2.5 6 5.9 6 9.3 0 4.2-3.2 7.7-8.2 7.7z" fill={`url(#${lit ? "lsDfL" : "lsDfO"})`} stroke={lit ? "#3a1806" : "#14110e"} strokeWidth="0.9" />
      {lit && <path d="M10 25c-2.1 0-3.5-1.5-3.5-3.4 0-2.2 2-3.3 2.6-5.4 2 1.3 3.4 3.1 3.4 5.1 0 2-1.1 3.7-2.5 3.7z" fill="#fff4d0" opacity="0.75" />}
    </svg>
  );
}
/** 진행 홈 양 끝 장식(창끝 + 보석) */
function Finial({ flip = false }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 46 30" width={46} height={30} aria-hidden style={{ transform: flip ? "scaleX(-1)" : undefined, filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.85))" }}>
      <defs><linearGradient id="lsFin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f0d79c" /><stop offset="0.5" stopColor="#9c7840" /><stop offset="1" stopColor="#4a3416" /></linearGradient></defs>
      <path d="M46 11 H30 L22 4 L4 15 L22 26 L30 19 H46" fill="#140e08" stroke="url(#lsFin)" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M22 9 L11 15 L22 21 L27 15 Z" fill="url(#lsFin)" />
      <circle cx="20" cy="15" r="2.6" fill="#7a1d12" stroke="#e0b878" strokeWidth="0.7" />
      <path d="M36 6 C40 6 42 9 42 11 M36 24 C40 24 42 21 42 19" fill="none" stroke="url(#lsFin)" strokeWidth="1.1" />
    </svg>
  );
}

/** 청동 진행 홈 — 실제 진행률(transform scaleX), 녹은 금이 차오르고 끝에 불씨 */
function ProgressGroove({ p }: { p: number }) {
  const v = Math.max(0.02, Math.min(1, p));
  // 엔진 생성 직후(첫 보고 전)엔 메인 스레드가 1~2초 묶여 React 가 값을 못 바꾼다 → 그 구간은 합성 스레드 애니메이션으로
  // 27%까지 천천히 차오르게(멈춘 것처럼 안 보이게). 실제 값이 오면 애니메이션을 떼고 그 지점에서 이어서 전환된다.
  const creep = p < 0.1;
  const fillAnim = creep ? { animation: "ls-creep 9s cubic-bezier(.1,.55,.2,1) both" } : {};
  const sparkAnim = creep ? { animation: "ls-creep-x 9s cubic-bezier(.1,.55,.2,1) both" } : {};
  return (
    <div className="flex items-center" style={{ width: "min(1080px, 82vw)" }}>
      <Finial />
      <div className="relative -mx-[3px] flex-1 p-[2px]" style={{ height: 18, clipPath: chamfer(5), background: "linear-gradient(180deg,#d9bd85 0%,#7a5a28 40%,#2a1d0e 60%,#a8854c 100%)" }}>
        <div className="relative h-full w-full overflow-hidden" style={{ clipPath: chamfer(4), background: "linear-gradient(180deg,#050403,#15110c 60%,#0a0806)", boxShadow: "inset 0 2px 3px rgba(0,0,0,0.95)" }}>
          {/* 10% 눈금 */}
          {Array.from({ length: 9 }, (_, i) => <span key={i} aria-hidden className="absolute bottom-0 top-0 w-px" style={{ left: `${(i + 1) * 10}%`, background: "linear-gradient(180deg,rgba(214,183,122,0.28),transparent 45%,transparent 55%,rgba(214,183,122,0.2))" }} />)}
          {/* 녹은 금 */}
          <div className="ls-anim absolute inset-y-[2px] left-[2px] right-[2px] origin-left overflow-hidden" style={{ transform: `scaleX(${v})`, transition: "transform 700ms cubic-bezier(.2,.7,.2,1)", ...fillAnim, background: "linear-gradient(180deg,#fff1c0 0%,#f1c25e 28%,#c27e22 62%,#6e3c0c 100%)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.6)" }}>
            <div className="ls-anim absolute inset-y-0 w-1/4" style={{ background: "linear-gradient(90deg,transparent,rgba(255,255,240,0.55),transparent)", animation: "ls-sweep 2.4s cubic-bezier(.45,.05,.55,.95) infinite" }} />
          </div>
          {/* 끝 불씨 — 홈 전체 폭 요소를 진행률만큼 밀어 왼쪽 끝을 채움 끝에 둔다 */}
          <div className="ls-anim pointer-events-none absolute inset-0" style={{ transform: `translateX(${v * 100}%)`, transition: "transform 700ms cubic-bezier(.2,.7,.2,1)", ...sparkAnim }}>
            <span className="ls-anim absolute -left-[9px] top-1/2 h-[18px] w-[18px] -translate-y-1/2 rounded-full" style={{ background: "radial-gradient(circle, rgba(255,246,214,1) 0%, rgba(255,196,90,0.75) 30%, rgba(255,140,40,0) 70%)", animation: "ls-pulse 1.2s ease-in-out infinite" }} />
          </div>
        </div>
      </div>
      <Finial flip />
    </div>
  );
}

// ───────── 본체 ─────────
export default function LoadingScreen({ info, progress, label, done }: { info: LoadInfo; progress: number; label: string; done: boolean }) {
  const theme = info.mode === "challenge" ? TRIAL_THEME : THEMES[info.artId] ?? THEMES.plain;
  const parts = useMemo(() => makeParticles(theme), [theme]);
  const hero = getCharacter(info.heroId), g = GRADE_NAME[hero.grade];
  const [tip, setTip] = useState(() => (info.title.length * 7 + info.heroId.length) % TIPS.length);
  useEffect(() => { const id = window.setInterval(() => setTip((n) => (n + 1) % TIPS.length), 6500); return () => window.clearInterval(id); }, []);
  const arch = `/stages/load/${info.artId}.webp`, bg = `/stages/load/${info.artId}-bg.webp`;
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);

  return (
    <div role="status" aria-live="polite" aria-busy={!done} aria-label={t("{name} 입장 준비 {pct}%", { name: t(info.title), pct })}
      className={`ls-root absolute inset-0 z-[60] overflow-hidden ${done ? "ls-enter" : ""}`} style={{ background: "#050403", pointerEvents: done ? "none" : "auto" }}>
      <LsStyles />

      {/* 1) 문 안 풍경 — 크게 흐린 배경(천천히 다가옴) */}
      <div className="ls-anim ls-bg absolute inset-[-8%]" style={{ animation: "ls-ken 34s ease-in-out infinite alternate" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={bg} alt="" draggable={false} decoding="async" className="h-full w-full select-none object-cover" style={{ opacity: 0.92 }} />
      </div>
      {/* 색보정·비네트 — 위아래를 눌러 글자·문이 묻히지 않게 */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(5,4,3,0.7) 0%, rgba(5,4,3,0.12) 28%, rgba(5,4,3,0.22) 62%, rgba(5,4,3,0.9) 100%)" }} />
      <div className="absolute inset-0" style={{ background: "radial-gradient(120% 95% at 38% 48%, transparent 38%, rgba(0,0,0,0.75) 100%)" }} />

      {/* 2) 빛줄기 — 위에서 문 쪽으로 비스듬히 */}
      {/* 가장자리가 부드럽게 퍼지는 빛줄기(가로 감쇠 + 세로 마스크) — 판자처럼 보이는 단단한 경계 없이 */}
      {[{ l: "16%", w: "18vw", r: 20, d: 9, a: 0.13 }, { l: "31%", w: "10vw", r: 15, d: 13, a: 0.1 }, { l: "42%", w: "14vw", r: 24, d: 11, a: 0.09 }].map((b, i) => (
        <div key={i} aria-hidden className="ls-anim pointer-events-none absolute top-[-22%] h-[100%]" style={{ left: b.l, width: b.w, transform: `rotate(${b.r}deg)`, transformOrigin: "top center",
          background: `linear-gradient(90deg, transparent 0%, rgba(${theme.light},${b.a}) 35%, rgba(${theme.light},${b.a * 1.4}) 50%, rgba(${theme.light},${b.a}) 65%, transparent 100%)`,
          WebkitMaskImage: "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.55) 45%, transparent 92%)", maskImage: "linear-gradient(180deg, #000 0%, rgba(0,0,0,0.55) 45%, transparent 92%)",
          animation: `ls-ray ${b.d}s ease-in-out ${-i * 3}s infinite` }} />
      ))}

      {/* 3) 뒤쪽 공기(문 뒤) */}
      <div className="pointer-events-none absolute inset-0">{parts.filter((p) => !p.front).map((p, i) => <Particle key={i} p={p} fx={theme.fx} />)}</div>

      {/* 4) 문 — 그림자 웅덩이 · 문 너머 빛 · 아치(다가오는 느낌으로 아주 천천히 커짐) */}
      <div className="ls-gate absolute left-1/2 top-[30%] md:left-[34%] md:top-[47%]">
        <div className="ls-anim absolute inset-0" style={{ animation: "ls-approach 14s cubic-bezier(.15,.6,.3,1) forwards" }}>
          <div aria-hidden className="absolute left-1/2 top-[52%] h-[118%] w-[128%] -translate-x-1/2 -translate-y-1/2" style={{ background: "radial-gradient(closest-side, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.72) 55%, rgba(0,0,0,0) 100%)" }} />
          <div aria-hidden className="ls-anim absolute left-1/2 top-[50%] h-[115%] w-[140%] -translate-x-1/2 -translate-y-1/2" style={{ background: `radial-gradient(closest-side, rgba(${theme.light},0.32) 0%, rgba(${theme.light},0.1) 45%, rgba(${theme.light},0) 100%)`, animation: "ls-pulse 5s ease-in-out infinite" }} />
          <div className="ls-anim ls-arch absolute inset-0" style={{ animation: "ls-float 7s ease-in-out infinite" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={arch} alt="" draggable={false} decoding="async"
              className="ls-anim h-full w-full select-none object-contain"
              style={{ animation: "ls-fadein 900ms ease-out both", filter: "drop-shadow(0 24px 30px rgba(0,0,0,0.85))", WebkitMaskImage: "linear-gradient(180deg,#000 80%,transparent 99%)", maskImage: "linear-gradient(180deg,#000 80%,transparent 99%)" }} />
          </div>
          {/* 문 앞 땅빛 */}
          <div aria-hidden className="absolute bottom-[-4%] left-1/2 h-[16%] w-[120%] -translate-x-1/2" style={{ background: `radial-gradient(closest-side, rgba(${theme.light},0.22), transparent)` }} />
        </div>
      </div>

      {/* 5) 바닥 안개(두 겹, 서로 다른 속도) */}
      {[{ b: "4%", o: 0.2, d: 70, h: "30vh" }, { b: "-2%", o: 0.28, d: 46, h: "24vh" }].map((f, i) => (
        <div key={i} aria-hidden className="ls-anim pointer-events-none absolute left-0" style={{ bottom: f.b, height: f.h, width: "200vw", animation: `ls-fog ${f.d}s linear infinite`, opacity: f.o,
          background: `radial-gradient(28vw 50% at 12% 60%, rgba(${theme.fog},0.9), transparent 70%), radial-gradient(22vw 45% at 38% 55%, rgba(${theme.fog},0.8), transparent 70%), radial-gradient(30vw 50% at 63% 62%, rgba(${theme.fog},0.9), transparent 70%), radial-gradient(22vw 45% at 88% 55%, rgba(${theme.fog},0.8), transparent 70%)` }} />
      ))}

      {/* 6) 앞쪽 공기(문 앞 — 크고 빠르게) */}
      <div className="pointer-events-none absolute inset-0">{parts.filter((p) => p.front).map((p, i) => <Particle key={i} p={p} fx={theme.fx} />)}</div>

      {/* 7) 시네마 띠 + 미세 질감 */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: NOISE }} />
      <div className="ls-ui absolute inset-x-0 top-0 h-[7vh]" style={{ background: "linear-gradient(180deg,#000 0%,rgba(0,0,0,0.85) 70%,transparent)" }} />

      {/* 글자 뒤 그늘 — 밝은 테마(설원·초원)에서도 글씨가 또렷하게(상자 없이 부드러운 그늘만) */}
      <div aria-hidden className="ls-ui pointer-events-none absolute inset-x-0 bottom-[16vh] h-[46vh] md:inset-x-auto md:bottom-auto md:left-[50%] md:right-0 md:top-[8%] md:h-[66%]"
        style={{ background: "radial-gradient(closest-side, rgba(4,3,2,0.62), rgba(4,3,2,0.32) 55%, transparent 100%)" }} />

      {/* 8) 전장 정보 — 오른쪽(좁은 화면은 문 아래 가운데) */}
      <div className="ls-ui absolute inset-x-4 bottom-[24vh] flex flex-col items-center text-center md:inset-x-auto md:bottom-auto md:left-[58%] md:right-[5%] md:top-[19%] md:items-start md:text-left">
        <div className="flex items-center gap-3">
          <span aria-hidden className="hidden h-px w-10 md:block" style={{ background: "linear-gradient(90deg,transparent,#c9a45c)" }} />
          <span className="text-[13px] tracking-[0.42em] md:text-[14px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: theme.accent, textShadow: "0 1px 2px #000" }}>{t(info.kicker)}</span>
        </div>
        <h1 className="mt-2 leading-[1.05] tracking-[0.06em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, fontSize: "clamp(34px, 4.6vw, 70px)", color: "#f2dfb4",
          textShadow: "0 -1px 0 rgba(0,0,0,0.95), 0 1px 0 rgba(255,240,205,0.22), 0 3px 2px rgba(0,0,0,0.9), 0 10px 26px rgba(0,0,0,0.85)" }}>{t(info.title)}</h1>
        <div className="mt-3"><Flourish width={300} /></div>
        <p className="mt-3 max-w-[30rem] text-[15px] leading-6 md:text-[16px]" style={{ color: "#dccfb2", textShadow: "0 1px 3px #000" }}>{t(info.desc)}</p>

        {info.danger > 0 && (
          <div className="mt-4 flex items-center gap-2.5">
            <span className="text-[12px] font-bold tracking-[0.2em]" style={{ color: "#b89a66" }}>{t("위험도")}</span>
            <span className="flex items-end gap-1">{[1, 2, 3, 4].map((i) => <DangerFlame key={i} lit={i <= info.danger} />)}</span>
          </div>
        )}

        {info.trial && (
          <div className="mt-4 flex items-start gap-3">
            {info.trial.mods.map((m) => (
              <div key={m.id} className="flex w-[84px] flex-col items-center text-center">
                <ModMedallion glyph={m.id} kind={m.kind} size={46} />
                <span className="mt-1 text-[12px] font-bold" style={{ color: "#e8dcc0", fontFamily: TITLE_FONT, textShadow: "0 1px 2px #000" }}>{t(m.name)}</span>
                <span className="text-[10.5px] leading-[13px]" style={{ color: m.kind === "curse" ? "#e3a48e" : "#a9cfb4", textShadow: "0 1px 2px #000" }}>{t(m.effect)}</span>
              </div>
            ))}
          </div>
        )}

        {/* 출전 영웅 명판 */}
        <div className="mt-6 hidden items-center gap-3.5 p-[2px] md:flex" style={{ clipPath: chamfer(9), background: "linear-gradient(180deg,#c9a45c,#4a3418 45%,#2a1d0e 60%,#8a6a3a)" }}>
          <div className="flex items-center gap-3.5 py-2.5 pl-2.5 pr-6" style={{ clipPath: chamfer(8), backgroundColor: "rgba(14,11,8,0.92)", backgroundImage: `${NOISE}, linear-gradient(180deg,rgba(64,50,32,0.55),rgba(14,11,8,0.4))` }}>
            <span className="relative block h-[58px] w-[58px] shrink-0" style={{ clipPath: chamfer(11), background: "linear-gradient(180deg,#e9cf8f,#7a5a28 45%,#2a1d0e 60%,#b38c52)" }}>
              <span className="absolute inset-[3px] overflow-hidden" style={{ clipPath: chamfer(10) }}><EmblemArt src={charEmblem(info.heroId)} className="h-full w-full" /></span>
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-bold tracking-[0.24em]" style={{ color: "#b89a66" }}>{info.mode === "challenge" ? t("지정 영웅") : info.mode === "tutorial" ? t("훈련 영웅") : t("출전 영웅")}</span>
              <span className="block truncate text-[18px] leading-tight" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#efe2c4", textShadow: "0 1px 2px #000" }}>{t(hero.name)}</span>
              <span className="mt-0.5 flex items-center gap-2 text-[12px]">
                <span className="font-bold" style={{ color: g.c }}>{t(g.n)}</span>
                <span aria-hidden className="h-3 w-px" style={{ background: "#5a4a32" }} />
                <span className="font-bold tabular-nums" style={{ color: "#d8c9a6" }}>{t("강화 Lv.{n}", { n: info.heroLevel })}</span>
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* 9) 아래 띠 — 모험 수칙 · 진행 홈 · 지금 하는 일 */}
      <div className="ls-ui absolute inset-x-0 bottom-0 flex flex-col items-center px-4 pb-[4.2vh] pt-[7vh]" style={{ background: "linear-gradient(180deg,transparent 0%,rgba(0,0,0,0.78) 38%,#000 100%)" }}>
        <div className="relative mb-4 h-11 w-full max-w-[760px]">
          {TIPS.map((tipText, i) => (
            <p key={i} className="absolute inset-0 flex items-center justify-center text-center text-[13.5px] leading-5 transition-opacity duration-700 md:text-[14.5px]" style={{ opacity: i === tip ? 1 : 0, color: "#cdbf9f", textShadow: "0 1px 3px #000" }}>
              <span className="mr-2.5 hidden shrink-0 text-[11px] font-bold tracking-[0.3em] md:inline" style={{ color: "#c9a45c", fontFamily: TITLE_FONT }}>{t("모험 수칙")}</span>
              <span aria-hidden className="mr-2.5 hidden h-[5px] w-[5px] shrink-0 rotate-45 md:inline-block" style={{ background: "#8a6a3a" }} />
              {t(tipText)}
            </p>
          ))}
        </div>
        <ProgressGroove p={progress} />
        <div className="mt-2.5 flex items-center justify-between" style={{ width: "min(980px, 74vw)" }}>
          <span className="flex items-center gap-1 text-[13px] font-bold tracking-[0.12em]" style={{ color: "#d6c29a", fontFamily: TITLE_FONT, textShadow: "0 1px 2px #000" }}>
            {t(label)}
            <span aria-hidden className="ml-0.5 inline-flex gap-[3px]">{[0, 1, 2].map((i) => <span key={i} className="ls-anim inline-block h-[3px] w-[3px] rounded-full" style={{ background: "#d6c29a", animation: `ls-dot 1.2s ease-in-out ${i * 0.2}s infinite` }} />)}</span>
          </span>
          {/* 숫자는 메인 스레드라 엔진 첫 보고(실제 진행) 전엔 숨김 — 차오르는 막대와 '3%'가 어긋나 보이지 않게 */}
          <span className="text-[15px] font-bold tabular-nums transition-opacity duration-500" style={{ color: "#f3e4be", textShadow: "0 1px 2px #000", opacity: progress < 0.1 ? 0 : 1 }}>{pct}<span className="ml-0.5 text-[11px]" style={{ color: UI.dim }}>%</span></span>
        </div>
      </div>

      {/* 10) 문을 지날 때의 빛(입장 연출에서만 잠깐) */}
      <div aria-hidden className="ls-flash pointer-events-none absolute inset-0" style={{ background: `radial-gradient(60% 55% at 50% 50%, rgba(${theme.light},0.55), rgba(${theme.light},0.12) 55%, transparent 80%)`, opacity: 0 }} />
    </div>
  );
}

function LsStyles() {
  return (
    <style>{`
      @keyframes ls-ken { from { transform: scale(1.04) translate3d(0,0,0); } to { transform: scale(1.14) translate3d(-1.6%,-1.2%,0); } }
      @keyframes ls-approach { from { transform: scale(.93); } to { transform: scale(1); } }
      .ls-gate { height: min(40vh, 88vw); aspect-ratio: .98; }
      @media (min-width: 768px) { .ls-gate { height: min(66vh, 760px); } }
      @keyframes ls-float { 0%,100% { transform: translate3d(0,0,0); } 50% { transform: translate3d(0,-6px,0); } }
      @keyframes ls-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      @keyframes ls-ray { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
      @keyframes ls-fog { from { transform: translate3d(0,0,0); } to { transform: translate3d(-50%,0,0); } }
      @keyframes ls-rise { from { transform: translate3d(0,0,0); } to { transform: translate3d(0,-118vh,0); } }
      @keyframes ls-fall { from { transform: translate3d(0,0,0); } to { transform: translate3d(0,120vh,0); } }
      @keyframes ls-drift { from { transform: translate3d(0,0,0); } to { transform: translate3d(118vw,-6vh,0); } }
      @keyframes ls-hover { 0%,100% { transform: translate3d(0,0,0); } 50% { transform: translate3d(0,-4vh,0); } }
      @keyframes ls-sway { from { transform: translate3d(calc(var(--sw) * -1),0,0); } to { transform: translate3d(var(--sw),0,0); } }
      @keyframes ls-life { 0% { opacity: 0; } 10% { opacity: 1; } 78% { opacity: .9; } 100% { opacity: 0; } }
      @keyframes ls-twinkle { 0%,100% { opacity: .15; } 50% { opacity: 1; } }
      @keyframes ls-spin { to { transform: rotate(360deg); } }
      @keyframes ls-sweep { from { transform: translateX(-120%); } to { transform: translateX(420%); } }
      @keyframes ls-dot { 0%,100% { opacity: .2; } 50% { opacity: 1; } }
      @keyframes ls-creep { from { transform: scaleX(.02); } to { transform: scaleX(.27); } }
      @keyframes ls-creep-x { from { transform: translateX(2%); } to { transform: translateX(27%); } }
      @keyframes ls-fadein { from { opacity: 0; } to { opacity: 1; } }
      .ls-gate { transform: translate(-50%,-50%); }
      /* 입장 — 문이 다가오며 그 안으로 들어가고(확대·밝아짐), 글자·띠는 먼저 걷힌 뒤 전체가 걷힌다 */
      .ls-root { transition: opacity 520ms ease 640ms; }
      .ls-root.ls-enter { opacity: 0; }
      .ls-ui { transition: opacity 320ms ease, transform 420ms ease; }
      .ls-enter .ls-ui { opacity: 0; transform: translateY(8px); }
      /* 문 안(아치 개구부 중심)을 향해 화면 한가운데로 다가가며 들어간다 — 데스크톱은 문이 왼쪽(34%)에 있어 가운데로 옮기면서 */
      .ls-gate { transform-origin: 50% 56%; transition: transform 1100ms cubic-bezier(.55,0,.25,1), opacity 900ms ease 300ms; }
      .ls-enter .ls-gate { transform: translate(-50%,-50%) translate(0, 20vh) scale(4); }
      @media (min-width: 768px) { .ls-enter .ls-gate { transform: translate(-50%,-50%) translate(16vw, 3vh) scale(4); } }
      .ls-bg { transition: opacity 900ms ease; }
      .ls-enter .ls-bg { opacity: .35; }
      .ls-flash { transition: opacity 500ms ease 380ms; }
      .ls-enter .ls-flash { opacity: 1; }
      @media (prefers-reduced-motion: reduce) { .ls-anim { animation: none !important; } .ls-gate, .ls-root, .ls-ui { transition: opacity 300ms ease !important; } .ls-enter .ls-gate { transform: translate(-50%,-50%); } }
    `}</style>
  );
}
