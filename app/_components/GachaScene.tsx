"use client";

import { useCallback, useEffect, useRef } from "react";
import { FrameStat, FramePlate, FrameButton, FrameBadge, useCountUp } from "./hudFrames";

// ─────────────────────────────────────────────────────────────────────────────
// 뽑기(차원 소환) 전용 풀스크린 씬.
//  · 배경 아트(public/gacha-bg.webp)를 '덮는'(cover) 16:9 스테이지 + 그 위 '맞춤'(contain) HUD.
//  · 상단바(재화·유저·로그아웃)·뒤로·뽑기 버튼은 캡처 프레임 이미지(public/ui/*.webp)를 사용.
//  · 중앙: "차원 소환" 타이틀 + 불 게이지(채움 끝 실시간 불꽃, 뽑으면 상승) + 주사위 마일스톤.
//  · 뽑기 시 소환 연출(링/플래시) + WebAudio 합성 효과음.
// ─────────────────────────────────────────────────────────────────────────────


export type GachaSceneProps = {
  gold: number;
  tickets: number;
  selectorTickets: number;
  pullTotal: number;
  costSingle: number;
  costTen: number;
  milestones: number[];
  odds: string;
  user: { displayName: string; isAdmin: boolean } | null;
  onPull: (count: number, payWith: "ticket" | "gold") => void;
  onBack: () => void;
  onLogout: () => void;
};

// ── WebAudio 효과음(에셋 없이 합성) ───────────────────────────────────────────
let actx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!actx) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      actx = new AC();
    } catch { return null; }
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function playClick() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(520, t);
  o.frequency.exponentialRampToValueAtTime(880, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 0.15);
}
function playSummon() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(170, t);
  o.frequency.exponentialRampToValueAtTime(1400, t + 0.9);
  f.type = "lowpass";
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(6500, t + 0.9);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.1, t + 0.22);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  o.connect(f).connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 1.05);
  [880, 1320, 1760].forEach((fr, i) => {
    const oo = ac.createOscillator(), gg = ac.createGain();
    oo.type = "sine"; oo.frequency.value = fr;
    const st = t + 0.82 + i * 0.045;
    gg.gain.setValueAtTime(0.0001, st);
    gg.gain.exponentialRampToValueAtTime(0.09, st + 0.02);
    gg.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
    oo.connect(gg).connect(ac.destination);
    oo.start(st); oo.stop(st + 0.55);
  });
}

export default function GachaScene(props: GachaSceneProps) {
  const { gold, tickets, selectorTickets, pullTotal, costSingle, costTen, milestones, odds, user, onPull, onBack, onLogout } = props;
  const parallaxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // ── 패럴럭스 + 드리프트 ──
  useEffect(() => {
    const el = parallaxRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, tx = 0, ty = 0, cx = 0, cy = 0;
    const t0 = performance.now();
    const onMove = (e: PointerEvent) => {
      tx = -(e.clientX / window.innerWidth - 0.5) * 2 * 14;
      ty = -(e.clientY / window.innerHeight - 0.5) * 2 * 10;
    };
    const tick = (now: number) => {
      const d = (now - t0) * 0.00045;
      cx += (tx + Math.sin(d) * 5 - cx) * 0.045;
      cy += (ty + Math.cos(d * 0.8) * 3.5 - cy) * 0.045;
      el.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    if (!reduce) window.addEventListener("pointermove", onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); };
  }, []);

  // ── 불티 파티클(양쪽 화톳불) ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0, w = 0, h = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * DPR); canvas.height = Math.round(h * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    type P = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; hue: number };
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const spawn = (): P => {
      const left = Math.random() < 0.5;
      const bx = (left ? 0.11 : 0.90) * w;
      return { x: bx + rnd(-w * 0.03, w * 0.03), y: h * 0.74 + rnd(-h * 0.03, h * 0.03), vx: rnd(-8, 8), vy: rnd(-30, -12), r: rnd(0.6, 2.3), life: 0, max: rnd(3.2, 7.5), hue: rnd(18, 40) };
    };
    const N = 54;
    const parts: P[] = Array.from({ length: N }, () => { const p = spawn(); p.life = rnd(0, p.max); return p; });
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const p of parts) {
        p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx += Math.sin(now * 0.001 + p.y * 0.02) * 7 * dt;
        const tt = p.life / p.max;
        if (tt >= 1 || p.y < -10) { Object.assign(p, spawn()); continue; }
        const a = Math.sin(Math.min(1, tt) * Math.PI) * 0.9;
        const rad = p.r * (1.6 - tt * 0.6);
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 4);
        grd.addColorStop(0, `hsla(${p.hue},100%,72%,${a})`);
        grd.addColorStop(0.4, `hsla(${p.hue - 6},100%,55%,${a * 0.5})`);
        grd.addColorStop(1, `hsla(${p.hue - 10},100%,50%,0)`);
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(p.x, p.y, rad * 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  // ── 뽑기 트리거: 누름음/소환음 → 즉시 뽑기(연출은 SummonReveal이 전담) ──
  const handlePull = useCallback((count: number, payWith: "ticket" | "gold") => {
    playClick();
    playSummon();
    onPull(count, payWith);
  }, [onPull]);

  const canT1 = tickets >= 1, canT10 = tickets >= 10;
  const canG1 = gold >= costSingle, canG10 = gold >= costTen;

  return (
    <div className="fixed inset-0 z-40 select-none overflow-hidden bg-black">
      {/* ══ 배경 아트(cover 16:9) ══ */}
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="relative aspect-[16/9] shrink-0 [container-type:size]" style={{ width: "max(100vw, calc(100dvh * 16 / 9))" }}>
          <div ref={parallaxRef} className="absolute inset-0 will-change-transform">
            <div className="gachaArt absolute inset-0">
              <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/gacha-bg.webp)" }} />
            </div>
          </div>
          {/* 앰비언트 발광 */}
          <div className="gFlick absolute left-[3%] top-[34%] h-[30%] w-[9%] rounded-full bg-[radial-gradient(circle,rgba(255,120,30,0.5),transparent_70%)] blur-xl" />
          <div className="gFlick2 absolute right-[3%] top-[34%] h-[30%] w-[9%] rounded-full bg-[radial-gradient(circle,rgba(255,110,25,0.5),transparent_70%)] blur-xl" />
          <div className="gFlick absolute bottom-[20%] left-[6%] h-[20%] w-[12%] rounded-full bg-[radial-gradient(circle,rgba(255,150,40,0.55),transparent_70%)] blur-xl" />
          <div className="gFlick2 absolute bottom-[22%] right-[5%] h-[20%] w-[13%] rounded-full bg-[radial-gradient(circle,rgba(255,130,30,0.5),transparent_70%)] blur-xl" />
          <div className="gRune absolute left-1/2 top-[40%] h-[20%] w-[26%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] bg-[radial-gradient(ellipse,rgba(255,165,60,0.45),transparent_62%)] blur-md" />
          <div className="gTorch absolute left-[37.5%] top-[20%] h-[9%] w-[4%] rounded-full bg-[radial-gradient(circle,rgba(90,190,255,0.6),transparent_70%)] blur-md" />
          <div className="gTorch2 absolute left-[59%] top-[20%] h-[9%] w-[4%] rounded-full bg-[radial-gradient(circle,rgba(90,190,255,0.6),transparent_70%)] blur-md" />
          <div className="gEye absolute right-[20.2%] top-[61.5%] h-[1.2%] w-[0.7%] rounded-full bg-[radial-gradient(circle,rgba(255,60,40,0.95),rgba(255,0,0,0.2)_70%,transparent)] blur-[1px]" />
          <div className="gEye absolute right-[18.4%] top-[61.8%] h-[1.2%] w-[0.7%] rounded-full bg-[radial-gradient(circle,rgba(255,60,40,0.95),rgba(255,0,0,0.2)_70%,transparent)] blur-[1px]" style={{ animationDelay: "0.3s" }} />
          <div className="gOrb absolute left-[14%] top-[40%] h-[4%] w-[2.6%] rounded-full bg-[radial-gradient(circle,rgba(120,210,255,0.7),transparent_70%)] blur-sm" />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          {/* 스크림 + 비네트 */}
          <div className="absolute inset-x-0 top-0 h-[34%] bg-gradient-to-b from-black/70 via-black/35 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-[20%] bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_38%,transparent_58%,rgba(0,0,0,0.42)_100%)]" />
        </div>
      </div>

      {/* ══ HUD(contain 16:9) ══ */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative aspect-[16/9] [container-type:size]" style={{ width: "min(100vw, calc(100dvh * 16 / 9))" }}>

          {/* 로고(좌상단) — 이미지 */}
          <img src="/ui/logo-pandus.webp" alt="팬더스 ROGUELIKE SURVIVAL" draggable={false} className="absolute left-[3%] top-[3%] select-none"
            style={{ width: "16cqw", height: "auto", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }} />

          {/* 뒤로(좌상단 아래) */}
          <div className="pointer-events-auto absolute left-[3%] top-[19%]">
            <FrameButton src="/ui/btn-back.webp" size="4.4cqw" onClick={onBack} title="뒤로" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 상단바(우상단) */}
          <div className="pointer-events-auto absolute z-20 flex flex-wrap items-center justify-end" style={{ right: "calc((100cqw - 100vw) / 2 + 1.2cqw)", top: "calc((56.25cqw - 100dvh) / 2 + 1cqw)", gap: "0.8cqw", maxWidth: "46cqw" }}>
            <FrameStat src="/ui/chip-gold.webp"   value={gold}            size="3.6cqw" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="1.25cqw" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
            <FrameStat src="/ui/chip-ticket.webp" value={tickets}         size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
            {selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={selectorTickets} size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
            {user?.isAdmin
              ? <FrameBadge src="/ui/badge-admin.webp" size="3.6cqw" alt="관리자" glow="rgba(255,80,66,0.6)" />
              : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="3.6cqw" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="1.12cqw" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
            <FrameButton src="/ui/btn-logout.webp" size="3.6cqw" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 중앙 컬럼: 타이틀 → 불 게이지 → 마일스톤 박스 → 버튼 */}
          <div className="pointer-events-auto absolute left-1/2 top-[3%] flex -translate-x-1/2 flex-col items-center" style={{ gap: "0.7cqw", width: "50cqw" }}>

            {/* 타이틀(이미지) */}
            <img src="/ui/title-summon.webp" alt="차원 소환" draggable={false} className="select-none"
              style={{ width: "27cqw", height: "auto", marginTop: "-1.5cqw", marginBottom: "-1cqw", filter: "drop-shadow(0 0.4cqw 0.8cqw rgba(0,0,0,0.6))" }} />

            {/* 불 게이지 */}
            <FireGauge milestones={milestones} pullTotal={pullTotal} />

            {/* 마일스톤 박스 */}
            <MilestoneBoxes milestones={milestones} pullTotal={pullTotal} />

            {/* 뽑기 버튼 — 뽑기권(파랑) */}
            <div className="grid grid-cols-2" style={{ gap: "1.4cqw", width: "100%" }}>
              <PullFrame frame="/ui/pull-blue.webp" disabled={!canT1}  onClick={() => handlePull(1, "ticket")}  title="단일 소환" sub="뽑기권 1" glow="rgba(80,170,255,0.55)" />
              <PullFrame frame="/ui/pull-blue.webp" disabled={!canT10} onClick={() => handlePull(10, "ticket")} title="10회 소환" sub="뽑기권 10" glow="rgba(80,170,255,0.55)" ribbon />
            </div>

            {/* 확률 */}
            <div className="inline-flex rounded-full border border-amber-300/30 bg-black/55 font-bold text-slate-200 backdrop-blur-sm"
              style={{ fontSize: "1.25cqw", padding: "0.45cqw 1.6cqw", textShadow: "0 0.1cqw 0.2cqw rgba(0,0,0,0.9)" }}>
              {odds}
            </div>

            {/* 뽑기 버튼 — 골드(화염) */}
            <div className="grid grid-cols-2" style={{ gap: "1.4cqw", width: "100%" }}>
              <PullFrame frame="/ui/pull-fire.webp" disabled={!canG1}  onClick={() => handlePull(1, "gold")}  title="단일 소환" sub={`골드 ${costSingle.toLocaleString()}`} glow="rgba(255,110,40,0.55)" />
              <PullFrame frame="/ui/pull-fire.webp" disabled={!canG10} onClick={() => handlePull(10, "gold")} title="10회 소환" sub={`골드 ${costTen.toLocaleString()}`} glow="rgba(255,110,40,0.55)" />
            </div>
          </div>

        </div>
      </div>

      {/* 애니메이션 */}
      <style>{`
        @keyframes gachaBreath { 0%,100% { transform: scale(1.015); } 50% { transform: scale(1.045); } }
        .gachaArt { animation: gachaBreath 26s ease-in-out infinite; transform-origin: 50% 46%; }
        @keyframes gFlk { 0%,100% { opacity: .55; transform: scale(1); } 42% { opacity: .85; transform: scale(1.06); } 60% { opacity: .42; transform: scale(.97); } 76% { opacity: .72; } }
        .gFlick  { animation: gFlk 3.1s ease-in-out infinite; }
        .gFlick2 { animation: gFlk 2.4s ease-in-out infinite .5s; }
        @keyframes gRunePulse { 0%,100% { opacity:.5; transform: translate(-50%,-50%) scale(.95);} 50% { opacity:.95; transform: translate(-50%,-50%) scale(1.07);} }
        .gRune { animation: gRunePulse 4.2s ease-in-out infinite; }
        @keyframes gTorchFlk { 0%,100% { opacity:.6; } 50% { opacity:1; } 70% { opacity:.5; } }
        .gTorch  { animation: gTorchFlk 1.7s ease-in-out infinite; }
        .gTorch2 { animation: gTorchFlk 1.9s ease-in-out infinite .3s; }
        @keyframes gEyeGlow { 0%,100% { opacity:.55; } 50% { opacity:1; } }
        .gEye { animation: gEyeGlow 2.6s ease-in-out infinite; }
        @keyframes gOrbGlow { 0%,100% { opacity:.55; transform: scale(.92);} 50% { opacity:1; transform: scale(1.08);} }
        .gOrb { animation: gOrbGlow 3.4s ease-in-out infinite; }
        /* 게이지 불꽃 */
        @keyframes flameFlk { 0%,100% { transform: translate(-50%,0) scaleY(1) scaleX(1);} 25% { transform: translate(-50%,0) scaleY(1.18) scaleX(.9);} 50% { transform: translate(-50%,0) scaleY(.92) scaleX(1.08);} 75% { transform: translate(-50%,0) scaleY(1.12) scaleX(.94);} }
        .gaugeFlame { animation: flameFlk .42s ease-in-out infinite; }
        @keyframes flameGlow { 0%,100%{opacity:.6;} 50%{opacity:1;} }
        .gaugeGlow { animation: flameGlow .6s ease-in-out infinite; }
        /* 소환 연출 */
        @keyframes summonFlash { 0% { opacity:0;} 25% { opacity:1;} 100% { opacity:0;} }
        .summonFlash { animation: summonFlash 1.05s ease-out forwards; }
        @keyframes summonRing { 0% { transform: translate(-50%,-50%) scale(.2) rotate(0deg); opacity:0;} 25% { opacity:1;} 100% { transform: translate(-50%,-50%) scale(1.4) rotate(220deg); opacity:0;} }
        .summonRing { animation: summonRing 1.05s cubic-bezier(.2,.7,.3,1) forwards; }
        .summonRing2 { animation: summonRing 1.05s cubic-bezier(.2,.7,.3,1) forwards; animation-direction: reverse; }
        @keyframes summonText { 0% { opacity:0; transform: translate(-50%,-50%) scale(.7);} 30% { opacity:1; transform: translate(-50%,-50%) scale(1);} 80% { opacity:1;} 100% { opacity:0;} }
        .summonText { animation: summonText 1.05s ease-out forwards; }
        @media (prefers-reduced-motion: reduce) {
          .gachaArt,.gFlick,.gFlick2,.gRune,.gTorch,.gTorch2,.gEye,.gOrb,.gaugeFlame,.gaugeGlow { animation: none; }
        }
      `}</style>
    </div>
  );
}

// ── 게이지 채움% (마일스톤 균등 위치에 맞춤) ──────────────────────────────────
function nodePos(i: number, n: number) { return ((i + 0.5) / n) * 100; } // 10·30·50·70·90%
function gaugeFill(pullTotal: number, milestones: number[]) {
  const n = milestones.length;
  if (pullTotal >= milestones[n - 1]) return 100;
  let prevB = 0, prevPos = 0;
  for (let i = 0; i < n; i++) {
    const b = milestones[i], pos = nodePos(i, n);
    if (pullTotal < b) return prevPos + ((pullTotal - prevB) / (b - prevB)) * (pos - prevPos);
    prevB = b; prevPos = pos;
  }
  return 100;
}

// ── 불 게이지(프레임 이미지 + 실시간 채움 + 캔버스 고퀄 불꽃) ─────────────────
// 트랙 내부 영역(gauge-frame.webp 기준 %): 좌 L~우 (L+WID), 세로 T~T+HGT
const G_L = 6, G_WID = 88, G_T = 42, G_HGT = 34;
const G_CY = G_T + G_HGT / 2; // 트랙 세로 중심(≈59%)
function FireGauge({ milestones, pullTotal }: { milestones: number[]; pullTotal: number }) {
  const fill = gaugeFill(pullTotal, milestones);        // 0~100 (트랙 내부 비율)
  const targetRef = useRef(fill);
  targetRef.current = fill;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 캔버스 불꽃: 채움 끝(head)에서 파티클이 솟아오르는 고퀄 화염 + 코어 글로우.
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, w = 0, h = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => { w = canvas.clientWidth; h = canvas.clientHeight; canvas.width = Math.round(w * DPR); canvas.height = Math.round(h * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    type P = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; hue: number };
    const parts: P[] = [];
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    let cur = targetRef.current, last = performance.now();
    const geom = () => { const cH = h / 1.7; return { cH, hy: 0.7 * cH + (G_CY / 100) * cH, base: cH * 0.42 }; };
    const drawCore = (hx: number, hy: number, base: number) => {
      const cg = ctx.createRadialGradient(hx, hy, 0, hx, hy, base * 1.05);
      cg.addColorStop(0, "rgba(255,246,205,0.95)"); cg.addColorStop(0.32, "rgba(255,186,66,0.8)");
      cg.addColorStop(0.7, "rgba(255,92,20,0.33)"); cg.addColorStop(1, "rgba(255,60,10,0)");
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(hx, hy, base * 1.05, 0, Math.PI * 2); ctx.fill();
    };
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      cur += (targetRef.current - cur) * 0.09;
      const { hy, base } = geom();
      const hx = ((G_L + (G_WID * cur) / 100) / 100) * w;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) parts.push({ x: hx + rnd(-base * 0.3, base * 0.3), y: hy + rnd(-base * 0.2, base * 0.2), vx: rnd(-base * 0.6, base * 1.4), vy: rnd(-base * 3.4, -base * 1.7), r: rnd(base * 0.22, base * 0.5), life: 0, max: rnd(0.32, 0.72), hue: rnd(16, 46) });
      drawCore(hx, hy, base);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.life += dt;
        if (p.life >= p.max) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.99;
        const tt = p.life / p.max, a = 1 - tt, rad = p.r * (1 - tt * 0.5), l = 72 - tt * 42;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
        g.addColorStop(0, `hsla(${p.hue + 14},100%,${Math.min(90, l + 16)}%,${a})`);
        g.addColorStop(0.5, `hsla(${p.hue},100%,${l}%,${a * 0.55})`);
        g.addColorStop(1, `hsla(${p.hue - 12},100%,46%,0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
      }
      if (parts.length > 500) parts.splice(0, parts.length - 500);
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    if (reduce) { const { hy, base } = geom(); const hx = ((G_L + (G_WID * cur) / 100) / 100) * w; ctx.globalCompositeOperation = "lighter"; drawCore(hx, hy, base); }
    else raf = requestAnimationFrame(draw);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="relative" style={{ width: "50cqw" }}>
      <img src="/ui/gauge-frame.webp" alt="" draggable={false} className="block h-auto w-full select-none" />
      {/* 채움(트랙 내부) */}
      <div className="absolute overflow-hidden" style={{ left: `${G_L}%`, top: `${G_T}%`, height: `${G_HGT}%`, width: `${(G_WID * fill) / 100}%`, borderRadius: "999px", transition: "width 0.7s ease-out" }}>
        <div className="h-full w-full" style={{ background: "linear-gradient(90deg,#7a2e06,#ff8a1e 58%,#ffe08a)", boxShadow: "inset 0 0 0.6cqw rgba(255,220,140,0.6)" }} />
      </div>
      {/* 캔버스 불꽃(머리에서 솟음, 게이지 위로 확장) */}
      <canvas ref={canvasRef} className="pointer-events-none absolute left-0 w-full" style={{ bottom: 0, height: "170%" }} />
    </div>
  );
}

// ── 마일스톤 박스(상자 이미지 + 명판 실시간 갯수 + 라벨), 게이지와 같은 균등 위치 ──
function MilestoneBoxes({ milestones, pullTotal }: { milestones: number[]; pullTotal: number }) {
  const n = milestones.length;
  return (
    <div className="relative" style={{ width: "50cqw", height: "8cqw" }}>
      {milestones.map((m, i) => {
        const done = pullTotal >= m;
        const count = Math.min(pullTotal, m);
        return (
          <div key={m} className="absolute flex flex-col items-center" style={{ left: `${nodePos(i, n)}%`, top: 0, transform: "translateX(-50%)", gap: "0.2cqw" }}>
            {/* 보상 상자 */}
            <img src={`/ui/reward-${i}.webp`} alt="" draggable={false} className="block w-auto select-none transition-all"
              style={{ height: "3.7cqw", filter: done ? "drop-shadow(0 0 0.7cqw rgba(255,200,90,0.6))" : "grayscale(0.85) brightness(0.6)" }} />
            {/* 명판: 실시간 갯수 */}
            <span className="relative inline-block" style={{ height: "1.7cqw" }}>
              <img src="/ui/nameplate.webp" alt="" draggable={false} className="block h-full w-auto select-none" />
              <span className="absolute inset-0 flex items-center justify-center font-black tabular-nums"
                style={{ fontSize: "1.1cqw", color: done ? "#ffe08a" : "#e8edf5", textShadow: "0 0.08cqw 0.18cqw rgba(0,0,0,0.95)" }}>
                {count.toLocaleString()}
              </span>
            </span>
            {/* 라벨 */}
            <span className="whitespace-nowrap font-black" style={{ fontSize: "1.05cqw", color: done ? "#fcd34d" : "#c7cedb", textShadow: "0 0.08cqw 0.2cqw rgba(0,0,0,0.95)" }}>{m}회</span>
          </div>
        );
      })}
    </div>
  );
}

// ── 뽑기 버튼(프레임 이미지 + 라벨 + BEST 리본) ───────────────────────────────
function PullFrame({ frame, side, disabled, onClick, title, sub, badge, ribbon, glow }:
  { frame: string; side?: boolean; disabled?: boolean; onClick: () => void; title: string; sub: string; badge?: string; ribbon?: boolean; glow?: string }) {
  void badge;
  const box: React.CSSProperties = side
    ? { left: "6%", right: "52%", top: "14%", bottom: "14%" }
    : { left: "16%", right: "16%", top: "20%", bottom: "20%" };
  return (
    <FrameButton src={frame} w="100%" disabled={disabled} onClick={onClick} title={`${title} ${sub}`} glow={glow}>
      <span className="pointer-events-none absolute z-[2] flex flex-col items-center justify-center text-center" style={box}>
        <span className="font-black text-white" style={{ fontSize: "2cqw", textShadow: "0 0.15cqw 0.3cqw rgba(0,0,0,0.95), 0 0 0.6cqw rgba(0,0,0,0.6)" }}>{title}</span>
        <span className="font-bold text-white/90" style={{ fontSize: "1.3cqw", marginTop: "0.3cqw", textShadow: "0 0.12cqw 0.25cqw rgba(0,0,0,0.95)" }}>{sub}</span>
      </span>
      {ribbon && (
        <span className="pointer-events-none absolute z-[3] overflow-hidden" style={{ top: 0, right: 0, width: "11cqw", height: "11cqw" }}>
          <span className="absolute font-black"
            style={{ top: "1.6cqw", right: "-3cqw", width: "12cqw", transform: "rotate(45deg)", textAlign: "center",
              background: "linear-gradient(180deg,#ffe9a8,#d1962f)", color: "#3a2405", fontSize: "1.15cqw", padding: "0.3cqw 0",
              boxShadow: "0 0.2cqw 0.5cqw rgba(0,0,0,0.6)", textShadow: "0 0.08cqw 0.12cqw rgba(255,240,200,0.6)", letterSpacing: "0.1em" }}>
            BEST
          </span>
        </span>
      )}
    </FrameButton>
  );
}
