"use client";

import { useEffect, useRef } from "react";

// 메인 메뉴 배경 — FHD 아트(public/menu-bg.png, 선명 샤프닝된 "팬더스" 로고 포함)를
// 화면을 덮는 '비율 고정 스테이지'로 띄우고, 타이틀 아래 동적 배지만 1:1 정렬로 올린다.
// 생동감: 자동 드리프트 + 마우스 패럴럭스 + 숨쉬기 줌 + 불티 + 안개 + 화톳불 깜빡임.
const EMOJI = "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif";
const STAGE_SCALE = 0.8;
const STAGE_MASK = "linear-gradient(to right, transparent, #000 7%, #000 93%, transparent), linear-gradient(to bottom, transparent, #000 7%, #000 93%, transparent)";

export default function MenuScene({ heroIcon, heroName, stageIcon, stageName }: { heroIcon?: string; heroName?: string; stageIcon?: string; stageName?: string }) {
  const parallaxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 패럴럭스(마우스) + 상시 느린 드리프트
  useEffect(() => {
    const el = parallaxRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, tx = 0, ty = 0, cx = 0, cy = 0;
    const t0 = performance.now();
    const onMove = (e: PointerEvent) => {
      tx = -(e.clientX / window.innerWidth - 0.5) * 2 * 16;
      ty = -(e.clientY / window.innerHeight - 0.5) * 2 * 12;
    };
    const tick = (now: number) => {
      const d = (now - t0) * 0.00045;
      cx += (tx + Math.sin(d) * 6 - cx) * 0.045;
      cy += (ty + Math.cos(d * 0.8) * 4 - cy) * 0.045;
      el.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    if (!reduce) window.addEventListener("pointermove", onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); };
  }, []);

  // 불티 파티클
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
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
    const N = 46;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const spawn = (): P => ({
      x: rnd(0, w), y: rnd(h * 0.4, h + 20), vx: rnd(-6, 6), vy: rnd(-26, -10),
      r: rnd(0.6, 2.2), life: 0, max: rnd(3.5, 8), hue: rnd(20, 42),
    });
    const parts: P[] = Array.from({ length: N }, () => { const p = spawn(); p.life = rnd(0, p.max); return p; });

    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const p of parts) {
        p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx += Math.sin(now * 0.001 + p.y * 0.02) * 6 * dt;
        const tt = p.life / p.max;
        if (tt >= 1 || p.y < -10) { Object.assign(p, spawn()); continue; }
        const a = Math.sin(Math.min(1, tt) * Math.PI) * 0.9;
        const rad = p.r * (1.6 - tt * 0.6);
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 4);
        grd.addColorStop(0, `hsla(${p.hue},100%,70%,${a})`);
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

  return (
    <div className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden bg-black">
      {/* 전체화면 블러 배경 — 축소된 스테이지 바깥을 채움 */}
      <div className="absolute inset-0 scale-110 bg-cover bg-center blur-2xl brightness-[0.45]" style={{ backgroundImage: "url(/menu-bg.png)" }} />
      {/* 비율 고정 스테이지(= 아트). cover 크기의 80%로 줄여 제목·배지가 덜 커 보이게, 가장자리는 마스크로 블러 배경에 녹임.
          비율이 고정이라 내부 오버레이(cqw)가 아트와 항상 1:1 정렬됨 */}
      <div className="relative aspect-[16/9] shrink-0 [container-type:size]" style={{ width: `calc(max(100vw, 100dvh * 16 / 9) * ${STAGE_SCALE})`, maskImage: STAGE_MASK, WebkitMaskImage: STAGE_MASK, maskComposite: "intersect", WebkitMaskComposite: "source-in" }}>
        {/* 아트 + 오버레이 (패럴럭스 래퍼 > 숨쉬기 줌) */}
        <div ref={parallaxRef} className="absolute inset-0 will-change-transform">
          <div className="menuArt absolute inset-0">
            <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/menu-bg.png)" }} />

            {/* 제목(팬더스)·부제는 아트에 포함(FHD 샤프닝) — 오버레이 없음 */}

            {/* 동적 배지 — 베이크 배지 위에 정확히 덮음(얼룩 없음) */}
            {heroName && (
              <div className="absolute left-1/2 top-[42.5%] -translate-x-1/2 -translate-y-1/2">
                <div className="flex items-center rounded-[0.8cqw] border border-amber-400/70 bg-gradient-to-b from-[#312a19] to-[#0c0a06] shadow-[0_0.7cqw_2cqw_rgba(0,0,0,0.7)] ring-1 ring-black/70" style={{ gap: "1cqw", paddingLeft: "1.1cqw", paddingRight: "1.4cqw", paddingTop: "0.8cqw", paddingBottom: "0.8cqw" }}>
                  <span className="flex items-center justify-center rounded-[0.5cqw] bg-gradient-to-b from-amber-600/45 to-black/70 shadow-[inset_0_0.12cqw_0.25cqw_rgba(0,0,0,0.6)] ring-1 ring-amber-400/55" style={{ fontFamily: EMOJI, width: "3.7cqw", height: "3.7cqw", fontSize: "2.1cqw" }}>{heroIcon}</span>
                  <div className="pr-[0.3cqw] text-left leading-tight">
                    <div className="font-black text-amber-100" style={{ fontSize: "1.85cqw", textShadow: "0 0.12cqw 0.35cqw rgba(0,0,0,0.9)" }}>{heroName}</div>
                    <div className="font-bold text-emerald-300" style={{ fontSize: "1.3cqw", marginTop: "0.15cqw" }}>{stageIcon} {stageName}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 떠다니는 안개 */}
        <div className="menuFog absolute inset-0 opacity-35 mix-blend-screen" />
        {/* 중앙 룬 서클 맥동 */}
        <div className="menuRune absolute bottom-[26%] left-1/2 h-[14%] w-[22%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse,rgba(80,180,255,0.4),transparent_62%)] blur-md" />
        {/* 화톳불 글로우 */}
        <div className="menuGlow absolute bottom-[20%] left-[13%] h-[20%] w-[12%] rounded-full bg-[radial-gradient(circle,rgba(255,150,40,0.4),transparent_70%)] blur-xl" />
        <div className="menuGlow2 absolute bottom-[24%] right-[11%] h-[22%] w-[13%] rounded-full bg-[radial-gradient(circle,rgba(255,110,30,0.38),transparent_70%)] blur-xl" />
        {/* 불티 */}
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        {/* 가독용 스크림 + 비네트 */}
        <div className="absolute inset-x-0 top-0 h-[11%] bg-gradient-to-b from-black/35 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-[22%] bg-gradient-to-t from-black/45 to-transparent" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,transparent_62%,rgba(0,0,0,0.28)_100%)]" />
      </div>

      <style>{`
        @keyframes menuBreath { 0%,100% { transform: scale(1.015); } 50% { transform: scale(1.04); } }
        .menuArt { animation: menuBreath 24s ease-in-out infinite; transform-origin: 50% 50%; }
        @keyframes menuFogDrift { 0% { background-position: 0% 50%, 100% 50%; } 100% { background-position: 100% 50%, 0% 50%; } }
        .menuFog {
          background:
            radial-gradient(60% 50% at 20% 60%, rgba(120,140,170,0.16), transparent 70%),
            radial-gradient(55% 45% at 80% 40%, rgba(90,110,150,0.13), transparent 70%);
          background-size: 200% 200%, 200% 200%;
          animation: menuFogDrift 42s linear infinite alternate;
        }
        @keyframes menuFlicker { 0%,100% { opacity: 0.45; } 45% { opacity: 0.66; } 60% { opacity: 0.36; } 72% { opacity: 0.58; } }
        .menuGlow  { animation: menuFlicker 3.1s ease-in-out infinite; }
        .menuGlow2 { animation: menuFlicker 2.3s ease-in-out infinite 0.4s; }
        @keyframes menuRunePulse { 0%,100% { opacity: 0.5; transform: translateX(-50%) scale(0.95); } 50% { opacity: 0.9; transform: translateX(-50%) scale(1.07); } }
        .menuRune { animation: menuRunePulse 4.5s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .menuArt, .menuFog, .menuGlow, .menuGlow2, .menuRune { animation: none; } }
      `}</style>
    </div>
  );
}
