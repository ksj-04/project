"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FrameStat, FramePlate, FrameButton, FrameBadge, useCountUp } from "./hudFrames";

// ─────────────────────────────────────────────────────────────────────────────
// 뽑기(소환) 전용 풀스크린 씬.
//  · 배경 아트(public/gacha-bg.webp)를 '덮는'(cover) 16:9 스테이지 + 그 위 '맞춤'(contain) HUD.
//  · 상단바(재화·유저·로그아웃)·뒤로·뽑기 버튼은 캡처 프레임 이미지(public/ui/*.webp)를 사용.
//  · 생동감: 패럴럭스 + 숨쉬기 줌 + 화톳불 깜빡임 + 불티 파티클 + 늑대 눈 + 룬 맥동.
//  · 뽑기 시 소환 연출(링/플래시) + WebAudio 합성 효과음.
// ─────────────────────────────────────────────────────────────────────────────

const FANTASY = "var(--font-fantasy), var(--font-geist-sans), serif";
const LOGO = "var(--font-logo), var(--font-geist-sans), sans-serif";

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
  const [summoning, setSummoning] = useState(false);
  const gPull = useCountUp(pullTotal);

  const nextM = milestones.find((m) => pullTotal < m);
  const prevM = [...milestones].reverse().find((m) => pullTotal >= m) ?? 0;
  const mPct = nextM ? ((pullTotal - prevM) / (nextM - prevM)) * 100 : 100;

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
      return {
        x: bx + rnd(-w * 0.03, w * 0.03),
        y: h * 0.74 + rnd(-h * 0.03, h * 0.03),
        vx: rnd(-8, 8), vy: rnd(-30, -12),
        r: rnd(0.6, 2.3), life: 0, max: rnd(3.2, 7.5), hue: rnd(18, 40),
      };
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

  // ── 뽑기 트리거: 누름음 → 소환 연출 → 실제 뽑기 ──
  const handlePull = useCallback((count: number, payWith: "ticket" | "gold") => {
    if (summoning) return;
    playClick();
    playSummon();
    setSummoning(true);
    window.setTimeout(() => {
      onPull(count, payWith);
      setSummoning(false);
    }, 1050);
  }, [summoning, onPull]);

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
          <div className="absolute inset-x-0 top-0 h-[16%] bg-gradient-to-b from-black/55 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,transparent_58%,rgba(0,0,0,0.42)_100%)]" />
        </div>
      </div>

      {/* ══ HUD(contain 16:9) ══ */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative aspect-[16/9] [container-type:size]" style={{ width: "min(100vw, calc(100dvh * 16 / 9))" }}>

          {/* 로고(좌상단) */}
          <div className="absolute left-[3%] top-[4%]">
            <div className="leading-none" style={{ fontFamily: LOGO, fontSize: "4.6cqw" }}>
              <span className="bg-gradient-to-b from-amber-200 via-amber-400 to-amber-700 bg-clip-text text-transparent"
                style={{ WebkitTextStroke: "0.12cqw rgba(60,30,0,0.65)", filter: "drop-shadow(0 0.25cqw 0.5cqw rgba(0,0,0,0.85))" }}>
                <span className="text-sky-300" style={{ WebkitTextStroke: "0.12cqw rgba(0,30,60,0.65)" }}>팬</span>더스
              </span>
            </div>
          </div>

          {/* 뒤로(좌상단 아래) — 프레임 이미지 */}
          <div className="pointer-events-auto absolute left-[3%] top-[17%]">
            <FrameButton src="/ui/btn-back.webp" size="4.6cqw" onClick={onBack} title="뒤로" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 상단바(우상단) — 프레임 칩 + 유저/관리자 + 로그아웃 */}
          <div className="pointer-events-auto absolute right-[2.5%] top-[3.5%] flex flex-wrap items-center justify-end" style={{ gap: "0.9cqw", maxWidth: "52cqw" }}>
            <FrameStat src="/ui/chip-gold.webp"   value={gold}            size="4.4cqw" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="1.5cqw" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
            <FrameStat src="/ui/chip-ticket.webp" value={tickets}         size="4.4cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.5cqw" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
            {selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={selectorTickets} size="4.4cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.5cqw" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
            {user?.isAdmin
              ? <FrameBadge src="/ui/badge-admin.webp" size="4.4cqw" alt="관리자" glow="rgba(255,80,66,0.6)" />
              : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="4.4cqw" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="1.35cqw" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
            <FrameButton src="/ui/btn-logout.webp" size="4.4cqw" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 하단 컨트롤 컬럼 */}
          <div className="pointer-events-auto absolute inset-x-0 bottom-[3.5%] flex flex-col items-center" style={{ gap: "1.4cqw" }}>
            {/* 확률 */}
            <div className="inline-flex rounded-full border border-amber-300/30 bg-black/55 font-bold text-slate-200 backdrop-blur-sm"
              style={{ fontSize: "1.2cqw", padding: "0.5cqw 1.5cqw", textShadow: "0 0.1cqw 0.2cqw rgba(0,0,0,0.9)" }}>
              {odds}
            </div>

            {/* 누적 보상 진행도(컴팩트) */}
            <div className="w-[52cqw]">
              <div className="mb-[0.4cqw] flex items-center justify-between font-bold text-amber-100/90" style={{ fontSize: "1.05cqw", textShadow: "0 0.1cqw 0.3cqw rgba(0,0,0,0.9)" }}>
                <span>⭐ 누적 소환 보상 · 지정 선택권</span>
                <span>{gPull}{nextM ? ` / ${nextM}` : " · 전부 달성"}</span>
              </div>
              <div className="overflow-hidden rounded-full border border-black/60 bg-black/55" style={{ height: "1.2cqw", boxShadow: "inset 0 0.1cqw 0.3cqw rgba(0,0,0,0.6)" }}>
                <div className="h-full rounded-full bg-gradient-to-r from-fuchsia-400 via-amber-300 to-amber-400 transition-[width] duration-700"
                  style={{ width: `${mPct}%`, boxShadow: "0 0 1.2cqw rgba(255,190,80,0.7)" }} />
              </div>
            </div>

            {/* 뽑기 버튼 2×2 — 프레임 이미지 */}
            <div className="grid grid-cols-2" style={{ gap: "1.8cqw" }}>
              <PullFrame frame="/ui/pull-blue.webp" side disabled={!canT1 || summoning}  onClick={() => handlePull(1, "ticket")}  title="1회 소환" sub="뽑기권 1" />
              <PullFrame frame="/ui/pull-blue.webp" side disabled={!canT10 || summoning} onClick={() => handlePull(10, "ticket")} title="10연 소환" sub="뽑기권 10" badge="BEST" />
              <PullFrame frame="/ui/pull-fire.webp"      disabled={!canG1 || summoning}  onClick={() => handlePull(1, "gold")}    title="1회 소환" sub={`골드 ${costSingle.toLocaleString()}`} />
              <PullFrame frame="/ui/pull-fire.webp"      disabled={!canG10 || summoning} onClick={() => handlePull(10, "gold")}   title="10연 소환" sub={`골드 ${costTen.toLocaleString()}`} />
            </div>
          </div>

          {/* 소환 연출 오버레이 */}
          {summoning && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
              <div className="summonFlash absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(255,215,130,0.55),rgba(255,140,40,0.2)_40%,transparent_70%)]" />
              <div className="summonRing absolute left-1/2 top-[45%] -translate-x-1/2 -translate-y-1/2 rounded-full border-[0.4cqw] border-amber-300"
                style={{ width: "30cqw", height: "30cqw", boxShadow: "0 0 4cqw rgba(255,190,80,0.9), inset 0 0 3cqw rgba(255,190,80,0.7)" }} />
              <div className="summonRing2 absolute left-1/2 top-[45%] -translate-x-1/2 -translate-y-1/2 rounded-full border-[0.25cqw] border-sky-300/80"
                style={{ width: "30cqw", height: "30cqw" }} />
              <div className="summonText absolute left-1/2 top-[45%] -translate-x-1/2 -translate-y-1/2 font-black text-amber-100"
                style={{ fontFamily: FANTASY, fontSize: "3.2cqw", textShadow: "0 0 2cqw rgba(255,190,80,0.9)" }}>소환 중…</div>
            </div>
          )}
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
        @keyframes summonFlash { 0% { opacity:0;} 25% { opacity:1;} 100% { opacity:0;} }
        .summonFlash { animation: summonFlash 1.05s ease-out forwards; }
        @keyframes summonRing { 0% { transform: translate(-50%,-50%) scale(.2) rotate(0deg); opacity:0;} 25% { opacity:1;} 100% { transform: translate(-50%,-50%) scale(1.4) rotate(220deg); opacity:0;} }
        .summonRing { animation: summonRing 1.05s cubic-bezier(.2,.7,.3,1) forwards; }
        .summonRing2 { animation: summonRing 1.05s cubic-bezier(.2,.7,.3,1) forwards; animation-direction: reverse; }
        @keyframes summonText { 0% { opacity:0; transform: translate(-50%,-50%) scale(.7);} 30% { opacity:1; transform: translate(-50%,-50%) scale(1);} 80% { opacity:1;} 100% { opacity:0;} }
        .summonText { animation: summonText 1.05s ease-out forwards; }
        @media (prefers-reduced-motion: reduce) {
          .gachaArt, .gFlick, .gFlick2, .gRune, .gTorch, .gTorch2, .gEye, .gOrb { animation: none; }
        }
      `}</style>
    </div>
  );
}

// ── 뽑기 버튼(프레임 이미지 + 라벨 오버레이) ─────────────────────────────────
// side=true(파란 보석 프레임): 중앙 보석을 피해 왼쪽에 라벨. false(화염 프레임): 중앙 라벨.
function PullFrame({ frame, side, disabled, onClick, title, sub, badge }:
  { frame: string; side?: boolean; disabled?: boolean; onClick: () => void; title: string; sub: string; badge?: string }) {
  const box: React.CSSProperties = side
    ? { left: "6%", right: "52%", top: "14%", bottom: "14%" }
    : { left: "16%", right: "16%", top: "20%", bottom: "20%" };
  return (
    <FrameButton src={frame} w="28cqw" disabled={disabled} onClick={onClick} title={`${title} ${sub}`}
      glow={side ? "rgba(80,170,255,0.55)" : "rgba(255,110,40,0.55)"}>
      <span className="pointer-events-none absolute z-[2] flex flex-col items-center justify-center text-center" style={box}>
        <span className="font-black text-white" style={{ fontSize: "1.9cqw", textShadow: "0 0.15cqw 0.3cqw rgba(0,0,0,0.95), 0 0 0.6cqw rgba(0,0,0,0.6)" }}>{title}</span>
        <span className="font-bold text-white/90" style={{ fontSize: "1.25cqw", marginTop: "0.3cqw", textShadow: "0 0.12cqw 0.25cqw rgba(0,0,0,0.95)" }}>{sub}</span>
      </span>
      {badge && (
        <span className="pointer-events-none absolute z-[3] font-black text-white" style={{ top: "-4%", left: "50%", transform: "translateX(-50%)", background: "#f43f5e", fontSize: "1.05cqw", padding: "0.15cqw 0.9cqw", borderRadius: "1cqw", boxShadow: "0 0.2cqw 0.4cqw rgba(0,0,0,0.5)" }}>BEST</span>
      )}
    </FrameButton>
  );
}
