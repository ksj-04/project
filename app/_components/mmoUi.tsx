"use client";

// MMORPG 스타일 UI 키트 — 장식 창(필리그리 모서리·명판 제목), 금속 버튼, 화폐 칩, 배경(광선·안개·불티 파티클)
import { useEffect, useId, useRef } from "react";

// ───────────────────────── 배경 ─────────────────────────
export function MmoBackdrop({ img, tint, colors }: { img: string; tint: string; colors: string[] }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-black">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={img} alt="" draggable={false} className="mmoKen absolute inset-0 h-full w-full object-cover brightness-[0.42] saturate-[1.15]" />
      <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 45%, ${tint}1c, transparent 70%)` }} />
      <div className="mmoFog absolute inset-0 opacity-40 mix-blend-screen" />
      <Sparks colors={colors} count={55} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(0,0,0,0.75) 100%), linear-gradient(180deg, rgba(0,0,0,0.55), transparent 22%, transparent 70%, rgba(0,0,0,0.8))" }} />
    </div>
  );
}

/** 떠오르는 불티 + burst(키 변경 시 중앙에서 폭발) */
export function Sparks({ colors, count = 40, className = "", burst = 0, burstAt }: { colors: string[]; count?: number; className?: string; burst?: number; burstAt?: [number, number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ burst: (x: number, y: number) => void } | null>(null);
  const colorsKey = colors.join(",");
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const cols = colorsKey.split(",");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, raf = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => { w = cv.clientWidth; h = cv.clientHeight; cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    resize(); const ro = new ResizeObserver(resize); ro.observe(cv);
    type P = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; c: string; drag: number };
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const spawn = (): P => ({ x: rnd(0, w), y: rnd(h * 0.3, h + 10), vx: rnd(-8, 8), vy: rnd(-34, -10), r: rnd(0.6, 2.3), life: 0, max: rnd(3, 8), c: cols[Math.floor(Math.random() * cols.length)], drag: 0 });
    const ps: P[] = reduce ? [] : Array.from({ length: count }, () => { const p = spawn(); p.life = rnd(0, p.max); return p; });
    const bursts: P[] = [];
    api.current = {
      burst: (bx, by) => {
        for (let i = 0; i < 90; i++) { const a = rnd(0, Math.PI * 2), s = rnd(60, 380); bursts.push({ x: bx * w, y: by * h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rnd(1, 3.2), life: 0, max: rnd(0.5, 1.3), c: cols[i % cols.length], drag: 2.6 }); }
      },
    };
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h); ctx.globalCompositeOperation = "lighter";
      const step = (p: P, ambient: boolean) => {
        p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy = p.vy * k + 30 * dt; } else p.vx += Math.sin(now * 0.001 + p.y * 0.02) * 8 * dt;
        const t = p.life / p.max; if (t >= 1) { if (ambient) Object.assign(p, spawn()); return t < 1; }
        const a = Math.sin(Math.min(1, t) * Math.PI) * 0.95, rad = p.r * 4;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
        g.addColorStop(0, p.c); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.45, 0, Math.PI * 2); ctx.fill();
        return true;
      };
      for (const p of ps) step(p, true);
      for (let i = bursts.length - 1; i >= 0; i--) if (!step(bursts[i], false)) bursts.splice(i, 1);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); api.current = null; };
  }, [colorsKey, count]);
  const bx = burstAt?.[0] ?? 0.5, by = burstAt?.[1] ?? 0.5;
  useEffect(() => { if (burst > 0) api.current?.burst(bx, by); }, [burst, bx, by]);
  return <canvas ref={ref} className={`pointer-events-none ${className}`} />;
}

// ───────────────────────── 제목 명판 ─────────────────────────
export const TITLE_FONT = "var(--font-title), 'Nanum Myeongjo', 'Batang', serif";

/**
 * 단조 금속 명판 제목 — 뾰족한 양 끝·가시 장식·리벳, 상단 문장 메달(crest), 세리프 금박 양각 글자 + 광택 스윕,
 * 하단 리본에 한글 문구(motto).
 */
export function TitleBanner({ title, motto, accent, crest }: { title: string; motto: string; accent: string; crest: React.ReactNode }) {
  const id = `tb${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const rivets = [92, 608];
  return (
    <div className="relative flex w-[min(640px,94vw)] flex-col items-center [container-type:inline-size]">
      <div className="relative w-full" style={{ aspectRatio: "700 / 190", filter: `drop-shadow(0 10px 18px rgba(0,0,0,0.75)) drop-shadow(0 0 22px ${accent}55)` }}>
        <svg viewBox="0 0 700 190" className="absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6d2" /><stop offset="0.28" stopColor="#e7b85a" /><stop offset="0.52" stopColor="#7a4e12" /><stop offset="0.75" stopColor="#c99236" /><stop offset="1" stopColor="#5a3608" /></linearGradient>
            <linearGradient id={`${id}p`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2c1c0e" /><stop offset="0.5" stopColor="#150c06" /><stop offset="1" stopColor="#080402" /></linearGradient>
            <radialGradient id={`${id}t`} cx="0.5" cy="0.5" r="0.55"><stop offset="0" stopColor={accent} stopOpacity="0.32" /><stop offset="1" stopColor={accent} stopOpacity="0" /></radialGradient>
            <radialGradient id={`${id}m`} cx="0.4" cy="0.32"><stop offset="0" stopColor="#ffffff" stopOpacity="0.9" /><stop offset="0.3" stopColor={accent} /><stop offset="1" stopColor="#0a0408" /></radialGradient>
            <pattern id={`${id}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="transparent" /><rect width="1" height="6" fill="#ffffff" opacity="0.025" /></pattern>
          </defs>
          {/* 가시 장식 */}
          <g fill={`url(#${id}g)`} stroke="#1a0e04" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M52 66 L30 34 L76 66 Z" /><path d="M52 154 L30 186 L76 154 Z" />
            <path d="M648 66 L670 34 L624 66 Z" /><path d="M648 154 L670 186 L624 154 Z" />
            <path d="M12 110 L-2 98 L-2 122 Z" transform="translate(4 0)" /><path d="M688 110 L702 98 L702 122 Z" transform="translate(-4 0)" />
          </g>
          {/* 명판 본체 */}
          <path d="M8 110 L52 62 L296 62 L318 46 L382 46 L404 62 L648 62 L692 110 L648 158 L404 158 L382 172 L318 172 L296 158 L52 158 Z" fill="#0a0502" />
          <path d="M14 110 L55 66 L298 66 L320 51 L380 51 L402 66 L645 66 L686 110 L645 154 L402 154 L380 167 L320 167 L298 154 L55 154 Z" fill={`url(#${id}g)`} />
          <path d="M26 110 L61 74 L302 74 L322 61 L378 61 L398 74 L639 74 L674 110 L639 146 L398 146 L378 157 L322 157 L302 146 L61 146 Z" fill={`url(#${id}p)`} stroke="#000" strokeWidth="1.5" />
          <path d="M26 110 L61 74 L302 74 L322 61 L378 61 L398 74 L639 74 L674 110 L639 146 L398 146 L378 157 L322 157 L302 146 L61 146 Z" fill={`url(#${id}h)`} />
          <ellipse cx="350" cy="110" rx="300" ry="40" fill={`url(#${id}t)`} />
          <path d="M36 110 L66 80 L634 80 L664 110 L634 140 L66 140 Z" fill="none" stroke={`url(#${id}g)`} strokeWidth="1" opacity="0.65" />
          {/* 상단 하이라이트 */}
          <path d="M61 75 L302 75 L322 62 L378 62 L398 75 L639 75" fill="none" stroke="#fff2c4" strokeWidth="1" opacity="0.35" />
          {/* 리벳 */}
          {rivets.map((x) => <g key={x}><circle cx={x} cy="88" r="3.4" fill={`url(#${id}g)`} stroke="#000" strokeWidth="0.8" /><circle cx={x} cy="132" r="3.4" fill={`url(#${id}g)`} stroke="#000" strokeWidth="0.8" /></g>)}
          {/* 양 끝 보석 */}
          <g stroke="#fff3c8" strokeWidth="1"><path d="M40 110 L50 100 L60 110 L50 120 Z" fill={`url(#${id}m)`} /><path d="M640 110 L650 100 L660 110 L650 120 Z" fill={`url(#${id}m)`} /></g>
          {/* 메달 받침 덩굴 */}
          <g fill="none" stroke={`url(#${id}g)`} strokeWidth="3" strokeLinecap="round">
            <path d="M318 50 C300 34 276 34 262 46 C274 42 286 44 294 52" /><path d="M382 50 C400 34 424 34 438 46 C426 42 414 44 406 52" />
          </g>
          {/* 문장 메달 */}
          <circle cx="350" cy="40" r="35" fill="#0a0502" />
          <circle cx="350" cy="40" r="32" fill={`url(#${id}g)`} />
          <circle cx="350" cy="40" r="25.5" fill={`url(#${id}m)`} stroke="#120802" strokeWidth="2" />
          {Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <circle key={i} cx={350 + Math.cos(a) * 28.8} cy={40 + Math.sin(a) * 28.8} r="1.4" fill="#fff3c8" opacity="0.85" />; })}
          {/* 하단 펜던트 */}
          <path d="M342 172 L350 186 L358 172 Z" fill={`url(#${id}g)`} stroke="#120802" strokeWidth="1" />
        </svg>
        {/* 메달 문양 */}
        <div className="absolute flex items-center justify-center" style={{ left: "50%", top: "21%", width: "6.4%", aspectRatio: "1", transform: "translate(-50%,-50%)", filter: `drop-shadow(0 0 6px ${accent}) drop-shadow(0 1px 1px #000)` }}>{crest}</div>
        {/* 제목 글자 */}
        <h2 className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap leading-none" style={{ fontFamily: TITLE_FONT, fontWeight: 800, fontSize: "7.6cqw", letterSpacing: "0.05em" }}>
          <span aria-hidden className="absolute inset-0" style={{ color: "#3a2206", textShadow: "0 1px 0 #c08a2c, 0 2px 0 #9c6a1c, 0 3px 0 #7a4e10, 0 4px 0 #5a3608, 0 5px 0 #3a2204, 0 8px 10px rgba(0,0,0,0.9)" }}>{title}</span>
          <span aria-hidden className="absolute inset-0" style={{ color: "transparent", WebkitTextStroke: "0.35cqw #1a0c02" }}>{title}</span>
          <span className="relative bg-clip-text text-transparent" style={{ backgroundImage: "linear-gradient(180deg,#fffef4 0%,#fff0b8 22%,#f2c35a 46%,#b87a1e 58%,#e8b04a 74%,#fff0c0 100%)" }}>{title}</span>
          <span aria-hidden className="mmoTitleShine absolute inset-0 bg-clip-text text-transparent" style={{ backgroundImage: "linear-gradient(105deg, transparent 38%, rgba(255,255,255,0.95) 50%, transparent 62%)", backgroundSize: "260% 100%" }}>{title}</span>
        </h2>
      </div>
      {/* 문구 리본 */}
      <div className="relative -mt-[1.2cqw] w-[56%]" style={{ aspectRatio: "360 / 40" }}>
        <svg viewBox="0 0 360 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <path d="M0 10 L26 10 L26 34 L0 34 L10 22 Z" fill="#3a0c10" stroke="#c99236" strokeWidth="1" />
          <path d="M360 10 L334 10 L334 34 L360 34 L350 22 Z" fill="#3a0c10" stroke="#c99236" strokeWidth="1" />
          <path d="M26 34 L36 40 L36 30 Z M334 34 L324 40 L324 30 Z" fill="#1a0406" />
          <path d="M20 4 L340 4 L340 30 L20 30 Z" fill={accent} opacity="0.85" />
          <path d="M20 4 L340 4 L340 30 L20 30 Z" fill="url(#ribShade)" stroke="#e8b04a" strokeWidth="1.2" />
          <defs><linearGradient id="ribShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.25" /><stop offset="0.5" stopColor="#000" stopOpacity="0.25" /><stop offset="1" stopColor="#000" stopOpacity="0.6" /></linearGradient></defs>
        </svg>
        <span className="absolute inset-x-0 top-[10%] flex h-[65%] items-center justify-center whitespace-nowrap" style={{ fontFamily: TITLE_FONT, fontWeight: 700, fontSize: "2.3cqw", color: "#fff4d6", textShadow: "0 1px 2px #000, 0 0 6px rgba(0,0,0,0.8)" }}>{motto}</span>
      </div>
    </div>
  );
}

// ───────────────────────── 장식 창 ─────────────────────────
function Corner({ className, accent }: { className: string; accent: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`pointer-events-none absolute h-11 w-11 sm:h-14 sm:w-14 ${className}`} aria-hidden>
      <defs><linearGradient id="cornG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3c8" /><stop offset="0.45" stopColor="#c9963a" /><stop offset="1" stopColor="#5a3c10" /></linearGradient></defs>
      <path d="M3 46 V12 Q3 3 12 3 H46" fill="none" stroke="#120a02" strokeWidth="6" strokeLinecap="round" />
      <path d="M3 46 V12 Q3 3 12 3 H46" fill="none" stroke="url(#cornG)" strokeWidth="3" strokeLinecap="round" />
      <path d="M10 36 V15 Q10 10 15 10 H36" fill="none" stroke="url(#cornG)" strokeWidth="1.2" opacity="0.8" />
      <path d="M46 3 q9 0 9 7 q0 6 -6 6 q-5 0 -5 -5 q0 -3 3 -3" fill="none" stroke="url(#cornG)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M3 46 q0 9 7 9 q6 0 6 -6 q0 -5 -5 -5 q-3 0 -3 3" fill="none" stroke="url(#cornG)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 4 L20 12 L12 20 L4 12 Z" fill={accent} stroke="#fff3c8" strokeWidth="1.2" />
      <path d="M12 6.5 L15 12 L12 12 Z" fill="#fff" opacity="0.6" />
    </svg>
  );
}

export function MmoWindow({ title, icon, accent = "#d9b25e", className = "", bodyClass = "", children, right }: { title?: string; icon?: React.ReactNode; accent?: string; className?: string; bodyClass?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className={`relative ${title ? "pt-4" : ""} ${className}`}>
      <div className="relative h-full rounded-[18px] p-[2px]" style={{ backgroundImage: "linear-gradient(160deg,#fff0bd,#a87a2a 22%,#3a2608 50%,#a87a2a 78%,#f4d58a)", boxShadow: `0 0 0 1px #000, 0 0 30px ${accent}33, 0 18px 40px rgba(0,0,0,0.75)` }}>
        <div className="relative h-full rounded-[16px] p-[3px]" style={{ background: "linear-gradient(180deg,#140d05,#060403)" }}>
          <div className={`relative h-full overflow-hidden rounded-[13px] border border-[#c9963a]/40 ${title ? "pt-7" : "pt-4"} px-4 pb-4 sm:px-5 ${bodyClass}`}
            style={{ background: `radial-gradient(120% 70% at 50% 0%, ${accent}1f, transparent 60%), repeating-linear-gradient(45deg, rgba(255,255,255,0.012) 0 2px, transparent 2px 7px), linear-gradient(180deg,#1b1626 0%,#0e0b16 55%,#07060c 100%)`, boxShadow: "inset 0 1px 0 rgba(255,236,176,0.15), inset 0 0 40px rgba(0,0,0,0.75)" }}>
            {children}
          </div>
        </div>
        <Corner accent={accent} className="-left-2 -top-2" />
        <Corner accent={accent} className="-right-2 -top-2 -scale-x-100" />
        <Corner accent={accent} className="-bottom-2 -left-2 -scale-y-100" />
        <Corner accent={accent} className="-bottom-2 -right-2 -scale-100" />
      </div>
      {title && (
        <div className="absolute left-1/2 top-0 z-10 -translate-x-1/2">
          <div className="p-[1.5px]" style={{ clipPath: PLAQUE, backgroundImage: "linear-gradient(180deg,#fff0bd,#a87a2a 50%,#f4d58a)" }}>
            <div className="flex items-center gap-2 whitespace-nowrap px-9 py-1.5 text-[15px] text-[#ffe9b8] sm:text-base"
              style={{ clipPath: PLAQUE, fontFamily: TITLE_FONT, fontWeight: 800, letterSpacing: "0.06em", background: `linear-gradient(180deg,#3a2a12,#120c05)`, textShadow: `0 1px 0 #000, 0 0 10px ${accent}aa` }}>
              {icon}{title}
            </div>
          </div>
        </div>
      )}
      {right && <div className="absolute right-5 top-[22px] z-10">{right}</div>}
    </div>
  );
}
const PLAQUE = "polygon(0 50%, 14px 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 14px 100%)";

/** 섹션 머리 — 양쪽 금줄 + 노치 명판(세리프) */
export function SectionTitle({ children, accent = "#d9b25e" }: { children: React.ReactNode; accent?: string }) {
  return (
    <div className="my-3 flex items-center gap-2">
      <span className="h-[3px] flex-1 rounded-full" style={{ background: "linear-gradient(90deg,transparent,#6e4f14 30%,#e7b85a)", boxShadow: "0 1px 0 #000" }} />
      <span className="p-px" style={{ clipPath: NOTCH, backgroundImage: "linear-gradient(180deg,#fff0bd,#8a5a14)" }}>
        <span className="block px-4 py-[3px] text-[13px] text-[#f6dfa6]" style={{ clipPath: NOTCH, fontFamily: TITLE_FONT, fontWeight: 800, background: `linear-gradient(180deg,#2a1c0c,#0e0904)`, textShadow: `0 1px 0 #000, 0 0 8px ${accent}88` }}>{children}</span>
      </span>
      <span className="h-[3px] flex-1 rounded-full" style={{ background: "linear-gradient(90deg,#e7b85a,#6e4f14 70%,transparent)", boxShadow: "0 1px 0 #000" }} />
    </div>
  );
}
const NOTCH = "polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%)";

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

// ───────────────────────── 아이콘 ─────────────────────────
const ig = (id: string, a: string, b: string) => <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>;
export function IconLock({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icLkB", "#ffe9a8", "#9c540f")}{ig("icLkS", "#eef3fb", "#7c8899")}</defs>
      <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="#1a1208" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="url(#icLkS)" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="4.5" y="10.5" width="15" height="11" rx="2.5" fill="url(#icLkB)" stroke="#4a2a08" strokeWidth="1.1" />
      <circle cx="12" cy="15" r="1.7" fill="#3a1e06" /><path d="M11.2 15.5h1.6l-.4 3h-.8z" fill="#3a1e06" />
    </svg>
  );
}
export function IconSkull({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icSk", "#fbf3e2", "#b9a88a")}</defs>
      <path d="M12 2.5c-5 0-8.5 3.4-8.5 8 0 2.7 1.3 4.6 3 5.7V19a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-2.8c1.7-1.1 3-3 3-5.7 0-4.6-3.5-8-8.5-8z" fill="url(#icSk)" stroke="#3a2a14" strokeWidth="1.1" />
      <ellipse cx="8.6" cy="11.6" rx="2.2" ry="2.5" fill="#2a0608" /><ellipse cx="15.4" cy="11.6" rx="2.2" ry="2.5" fill="#2a0608" />
      <circle cx="8.6" cy="11.8" r="0.9" fill="#ff3b3b" /><circle cx="15.4" cy="11.8" r="0.9" fill="#ff3b3b" />
      <path d="M12 14.2l-1.2 2.2h2.4z" fill="#2a0608" /><path d="M9.5 18.2v2.2M12 18.2v2.2M14.5 18.2v2.2" stroke="#3a2a14" strokeWidth="1" />
    </svg>
  );
}
export function IconBolt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icBl", "#fffbe0", "#f2a91c")}</defs>
      <path d="M13.5 1.5L4.5 13.5h6l-1.5 9 10-13h-6.2z" fill="url(#icBl)" stroke="#6a3a04" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M12.6 4.2L7.6 11.6h3.2" fill="none" stroke="#fff" strokeWidth="0.9" opacity="0.7" />
    </svg>
  );
}
export function IconHourglass({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icHgF", "#fff0bd", "#8a5a14")}{ig("icHgS", "#fff6c0", "#e0a020")}</defs>
      <path d="M7 4h10c0 4.5-3.6 6.2-4.2 8 .6 1.8 4.2 3.5 4.2 8H7c0-4.5 3.6-6.2 4.2-8C10.6 10.2 7 8.5 7 4z" fill="rgba(200,255,220,0.18)" stroke="#d8fff0" strokeWidth="0.9" />
      <path d="M8.6 6h6.8c-.5 2.4-2.6 3.6-3.4 5.2C11.2 9.6 9.1 8.4 8.6 6z" fill="url(#icHgS)" /><path d="M8.2 19.2c.6-2.4 2.6-3.4 3.8-3.8 1.2.4 3.2 1.4 3.8 3.8z" fill="url(#icHgS)" />
      <rect x="5" y="2" width="14" height="2.4" rx="1" fill="url(#icHgF)" stroke="#3a2406" strokeWidth="0.6" /><rect x="5" y="19.6" width="14" height="2.4" rx="1" fill="url(#icHgF)" stroke="#3a2406" strokeWidth="0.6" />
    </svg>
  );
}
export function IconGem({ className = "", color = "#5ad7ff" }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M6 3h12l4 6-10 12L2 9z" fill={color} stroke="#fff" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M2 9h20M6 3l3 6 3-6 3 6 3-6M9 9l3 12 3-12" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="0.8" />
      <path d="M6 3l3 6H2z" fill="#fff" opacity="0.35" />
    </svg>
  );
}
export function IconTicket({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icTk", "#bdeaff", "#2a7ad0")}</defs>
      <path d="M3 6.5h18v3.2a2.3 2.3 0 0 0 0 4.6v3.2H3v-3.2a2.3 2.3 0 0 0 0-4.6z" fill="url(#icTk)" stroke="#0a2a50" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M15 7v10" stroke="#0a2a50" strokeWidth="1" strokeDasharray="1.4 1.2" />
      <path d="M8.6 9.4l.9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z" fill="#fff" />
    </svg>
  );
}
export function IconMedal({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icMd", "#fff3c0", "#c27a0c")}</defs>
      <path d="M7 2h4l2 6H9zM13 2h4l-2 6h-4z" fill="#2ee86a" stroke="#0a4a20" strokeWidth="0.8" />
      <circle cx="12" cy="15" r="6.5" fill="url(#icMd)" stroke="#5a3606" strokeWidth="1.1" />
      <path d="M12 11.2l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z" fill="#8a5206" />
    </svg>
  );
}
export function IconSwords({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icSw", "#ffffff", "#8a96a8")}</defs>
      <path d="M3 3l11 11M3 3h3.5l10 10M3 3v3.5l10 10" fill="url(#icSw)" stroke="url(#icSw)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M21 3L10 14" stroke="url(#icSw)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M14 16l2.5 2.5M8 16l-2.5 2.5M16.5 15.5l-3 3M7.5 15.5l3 3" stroke="#e7b85a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18.5" cy="20" r="1.6" fill="#e7b85a" /><circle cx="5.5" cy="20" r="1.6" fill="#e7b85a" />
    </svg>
  );
}
export function IconCrown({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icCr", "#fff6c8", "#c27a0c")}</defs>
      <path d="M3 18L2 7l5.5 4.5L12 4l4.5 7.5L22 7l-1 11z" fill="url(#icCr)" stroke="#5a3606" strokeWidth="1.1" strokeLinejoin="round" />
      <rect x="3" y="18" width="18" height="3" rx="1" fill="url(#icCr)" stroke="#5a3606" strokeWidth="1" />
      <circle cx="12" cy="13.5" r="1.8" fill="#ff3b5c" /><circle cx="7" cy="15" r="1.1" fill="#4ad4ff" /><circle cx="17" cy="15" r="1.1" fill="#4ad4ff" />
    </svg>
  );
}
export function IconTrophy({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>{ig("icTr", "#fff6c8", "#c27a0c")}</defs>
      <path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="url(#icTr)" stroke="#5a3606" strokeWidth="1.1" />
      <path d="M7 5H4v1.5A3.5 3.5 0 0 0 7.5 10M17 5h3v1.5A3.5 3.5 0 0 1 16.5 10" fill="none" stroke="#c27a0c" strokeWidth="1.5" />
      <path d="M10.5 13h3v3.5h-3z" fill="#c27a0c" /><rect x="7" y="16.5" width="10" height="4" rx="1" fill="url(#icTr)" stroke="#5a3606" strokeWidth="1" />
    </svg>
  );
}

// ───────────────────────── 버튼 ─────────────────────────
const BTN: Record<string, { bg: string; color: string; glow: string; edge: string }> = {
  gold: { bg: "linear-gradient(180deg,#fff4c4 0%,#f7c545 34%,#d48c14 70%,#7a4606 100%)", color: "#2e1802", glow: "rgba(247,197,69,0.55)", edge: "#6e480c" },
  green: { bg: "linear-gradient(180deg,#eaffef 0%,#5cf095 34%,#17a34a 70%,#064a1e 100%)", color: "#02230d", glow: "rgba(46,232,106,0.6)", edge: "#0a5a24" },
  red: { bg: "linear-gradient(180deg,#ffe4e4 0%,#ff6a6a 34%,#d01c2c 70%,#5a0610 100%)", color: "#2a0306", glow: "rgba(255,70,80,0.6)", edge: "#6a0a12" },
  purple: { bg: "linear-gradient(180deg,#f6e8ff 0%,#c58bff 34%,#7a2fd6 70%,#2a0a5a 100%)", color: "#1a0434", glow: "rgba(190,120,255,0.6)", edge: "#3a1270" },
  steel: { bg: "linear-gradient(180deg,#56607a 0%,#2a3247 50%,#121725 100%)", color: "#e6ecf6", glow: "rgba(0,0,0,0)", edge: "#0a0d16" },
};
export function MmoButton({ variant = "gold", className = "", children, disabled, onClick, pulse }: { variant?: keyof typeof BTN; className?: string; children: React.ReactNode; disabled?: boolean; onClick?: () => void; pulse?: boolean }) {
  const v = BTN[disabled ? "steel" : variant];
  return (
    <button onClick={onClick} disabled={disabled}
      className={`group relative overflow-hidden rounded-[10px] font-black tracking-wider transition duration-150 hover:-translate-y-[1px] hover:brightness-110 active:translate-y-[1px] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 ${pulse && !disabled ? "mmoPulse" : ""} ${className}`}
      style={{ background: v.bg, color: v.color, border: `1px solid ${v.edge}`, boxShadow: `inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -3px 0 rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.6), 0 6px 16px rgba(0,0,0,0.55), 0 0 22px ${v.glow}`, textShadow: disabled ? "0 1px 2px #000" : "0 1px 0 rgba(255,255,255,0.45)", ["--g" as string]: v.glow }}>
      <span className="shine pointer-events-none absolute inset-0" />
      <span className="pointer-events-none absolute inset-x-2 top-[2px] h-[40%] rounded-t-[8px] bg-gradient-to-b from-white/35 to-transparent" />
      <span className="relative flex items-center justify-center gap-2">{children}</span>
    </button>
  );
}

// ───────────────────────── 화폐/아이콘 ─────────────────────────
export function ShardIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs><linearGradient id="shdG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f6e2ff" /><stop offset="0.5" stopColor="#b26bff" /><stop offset="1" stopColor="#4a1a9a" /></linearGradient></defs>
      <path d="M12 1.5 L19 9 L12 22.5 L5 9 Z" fill="url(#shdG)" stroke="#f1dcff" strokeWidth="1" strokeLinejoin="round" />
      <path d="M12 1.5 L15 9 L12 22.5 L9 9 Z" fill="#fff" opacity="0.22" /><path d="M5 9 H19" stroke="#fff" strokeOpacity="0.4" strokeWidth="0.8" />
    </svg>
  );
}
export function CoinIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="10" fill="#e9a924" stroke="#7a4a0a" strokeWidth="1.4" /><circle cx="12" cy="12" r="7" fill="#ffd45a" stroke="#b9780f" strokeWidth="1" />
      <path d="M12 7.5l1.3 2.8 3 .3-2.3 2 .7 3-2.7-1.6-2.7 1.6.7-3-2.3-2 3-.3z" fill="#b9780f" />
    </svg>
  );
}
export function PowerIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs><linearGradient id="pwG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6d0" /><stop offset="1" stopColor="#e0921c" /></linearGradient></defs>
      <path d="M4 20 L14 10 M14 10 L17 4 L20 7 L14 10 Z M6 14 L10 18 M3 21 L5 19" stroke="url(#pwG)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d="M20 20 L10 10 M10 10 L7 4 L4 7 L10 10 Z M18 14 L14 18 M21 21 L19 19" stroke="url(#pwG)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.75" />
    </svg>
  );
}
export function ResChip({ icon, value, label, color }: { icon: React.ReactNode; value: string; label?: string; color: string }) {
  return (
    <div className="relative rounded-full p-[1.5px]" style={{ backgroundImage: "linear-gradient(180deg,#f4d58a,#6e4f14)" }}>
      <div className="flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3.5" style={{ background: "linear-gradient(180deg,#221a10,#0a0705)", boxShadow: "inset 0 1px 0 rgba(255,236,176,0.2)" }}>
        {icon}
        <span className="text-sm font-black tabular-nums" style={{ color, textShadow: `0 0 8px ${color}66` }}>{value}</span>
        {label && <span className="text-[10px] font-bold text-slate-400">{label}</span>}
      </div>
    </div>
  );
}

/** 금속 탭 */
export function MmoTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; icon?: React.ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="relative flex gap-1 rounded-[12px] p-1" style={{ background: "linear-gradient(180deg,#0a0705,#1c140a)", border: "1px solid #6e4f14", boxShadow: "inset 0 2px 6px rgba(0,0,0,0.8), 0 0 0 1px #000" }}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button key={t.id} onClick={() => onChange(t.id)}
            className={`relative flex items-center gap-1.5 rounded-[9px] px-3.5 py-2 text-[13px] font-black tracking-wide transition sm:px-5 sm:text-sm ${on ? "text-[#2e1802]" : "text-amber-100/60 hover:bg-white/5 hover:text-amber-100"}`}
            style={on ? { background: BTN.gold.bg, boxShadow: "inset 0 1px 0 #fff, 0 0 14px rgba(247,197,69,0.5)", textShadow: "0 1px 0 rgba(255,255,255,0.5)" } : undefined}>
            {t.icon}{t.label}
          </button>
        );
      })}
    </div>
  );
}

/** 공용 키프레임 — 각 씬에서 1회 렌더 */
export function MmoStyles() {
  return (
    <style>{`
      @keyframes mmoKen { 0%,100% { transform: scale(1.06) translate(0,0); } 50% { transform: scale(1.12) translate(-1%,-1%); } }
      .mmoKen { animation: mmoKen 40s ease-in-out infinite; }
      @keyframes mmoRays { to { transform: translate(-50%,-50%) rotate(360deg); } }
      .mmoRays { animation: mmoRays 120s linear infinite; }
      @keyframes mmoFog { 0% { background-position: 0% 50%, 100% 50%; } 100% { background-position: 100% 50%, 0% 50%; } }
      .mmoFog { background: radial-gradient(60% 50% at 20% 70%, rgba(150,160,190,0.14), transparent 70%), radial-gradient(55% 45% at 80% 30%, rgba(110,120,160,0.12), transparent 70%); background-size: 200% 200%, 200% 200%; animation: mmoFog 50s linear infinite alternate; }
      @keyframes mmoPulse { 0%,100% { filter: brightness(1); box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 0 14px var(--g); } 50% { filter: brightness(1.12); box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 0 34px var(--g); } }
      .mmoPulse { animation: mmoPulse 1.8s ease-in-out infinite; }
      @keyframes mmoSpin { to { transform: rotate(360deg); } }
      @keyframes mmoSpinR { to { transform: rotate(-360deg); } }
      .mmoSpin { animation: mmoSpin 50s linear infinite; transform-origin: 50% 50%; transform-box: fill-box; }
      .mmoSpinR { animation: mmoSpinR 34s linear infinite; transform-origin: 50% 50%; transform-box: fill-box; }
      .mmoSpinFast { animation: mmoSpin 9s linear infinite; transform-origin: 50% 50%; transform-box: fill-box; }
      @keyframes mmoBreath { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      .mmoBreath { animation: mmoBreath 2.6s ease-in-out infinite; }
      @keyframes mmoFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
      .mmoFloat { animation: mmoFloat 4s ease-in-out infinite; }
      @keyframes mmoIn { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
      .mmoIn { animation: mmoIn .45s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes mmoStamp { 0% { opacity: 0; transform: translate(-50%,-50%) scale(2.4) rotate(-8deg); } 25% { opacity: 1; transform: translate(-50%,-50%) scale(1) rotate(-8deg); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%,-50%) scale(1.05) rotate(-8deg); } }
      .mmoStamp { animation: mmoStamp 1.5s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes mmoRing { 0% { opacity: .95; transform: translate(-50%,-50%) scale(.2); } 100% { opacity: 0; transform: translate(-50%,-50%) scale(1.6); } }
      .mmoRing { animation: mmoRing .9s ease-out both; }
      @keyframes mmoTitleShine { 0% { background-position: 130% 0; } 55%,100% { background-position: -130% 0; } }
      .mmoTitleShine { animation: mmoTitleShine 4.5s ease-in-out infinite; }
      @keyframes mmoBeam { 0%,100% { opacity: .35; } 50% { opacity: .75; } }
      .mmoBeam { animation: mmoBeam 3s ease-in-out infinite; }
      @media (prefers-reduced-motion: reduce) { .mmoTitleShine,.mmoKen,.mmoRays,.mmoFog,.mmoPulse,.mmoSpin,.mmoSpinR,.mmoSpinFast,.mmoBreath,.mmoFloat,.mmoBeam { animation: none; } }
    `}</style>
  );
}
