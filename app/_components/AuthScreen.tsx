"use client";

import { useEffect, useRef, useState } from "react";
import { login, register, type SessionUser } from "@/lib/game/auth3d";

// login-ice.webp(아이스 패널 아트, 입력칸 안내문구는 아트에서 제거된 깨끗한 버전) 위에
// "완전 투명"한 컨트롤만 1:1로 얹는다. 포커스/클릭 시 어떤 블록·글래스·덧칠도 만들지 않는다.
// 아이디/비번은 로그인·가입 공통이라 모드 전환이 없다:
//   · 큰 "로그인" 버튼 & 상단 "로그인" 탭 → 로그인
//   · 상단 "회원가입" 탭 → 그 자리에서 바로 가입
// 마우스 패럴랙스 없음(정지). 배경은 눈/오로라/룬 글로우 등 은은한 대기 효과만.
export default function AuthScreen({ onAuth }: { onAuth: (user: SessionUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const doAuth = (kind: "login" | "register") => {
    if (busy) return;
    setBusy(true); setError("");
    const res = kind === "login" ? login(username, password) : register(username, password);
    setBusy(false);
    if (res.ok) onAuth(res.user); else setError(res.error);
  };
  const onSubmit = (e: React.FormEvent) => { e.preventDefault(); doAuth("login"); };

  // 눈(2중 레이어) + 상승 아이스 모트 — 마우스와 무관한 대기 효과
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0, w = 0, h = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => { w = canvas.clientWidth; h = canvas.clientHeight; canvas.width = Math.round(w * DPR); canvas.height = Math.round(h * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    resize();
    window.addEventListener("resize", resize);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    type S = { x: number; y: number; r: number; vy: number; vx: number; sway: number; ph: number; a: number };
    const spawnSnow = (far: boolean, top = false): S => ({
      x: rnd(0, w), y: top ? rnd(-20, -2) : rnd(0, h),
      r: far ? rnd(0.6, 1.6) : rnd(1.6, 3.2),
      vy: far ? rnd(10, 26) : rnd(28, 58), vx: rnd(-8, 8),
      sway: rnd(8, 26), ph: rnd(0, 6.28), a: far ? rnd(0.2, 0.5) : rnd(0.45, 0.9),
    });
    const spawnMote = (): S => ({ x: rnd(0, w), y: rnd(0, h), r: rnd(0.6, 1.8), vy: -rnd(6, 20), vx: rnd(-6, 6), sway: rnd(6, 18), ph: rnd(0, 6.28), a: rnd(0.15, 0.55) });
    const far: S[] = Array.from({ length: 70 }, () => spawnSnow(true));
    const near: S[] = Array.from({ length: 55 }, () => spawnSnow(false));
    const motes: S[] = Array.from({ length: 22 }, spawnMote);
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h);
      for (const arr of [far, near]) for (const f of arr) {
        f.ph += dt; f.y += f.vy * dt; f.x += (f.vx + Math.sin(f.ph) * f.sway) * dt;
        if (f.y > h + 6) Object.assign(f, spawnSnow(arr === far, true));
        if (f.x < -6) f.x = w + 6; else if (f.x > w + 6) f.x = -6;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(226,244,255,${f.a})`; ctx.shadowColor = "rgba(180,225,255,0.8)"; ctx.shadowBlur = f.r * 2; ctx.fill();
      }
      for (const m of motes) {
        m.ph += dt; m.y += m.vy * dt; m.x += (m.vx + Math.sin(m.ph) * m.sway) * dt;
        const tw = 0.55 + 0.45 * Math.sin(m.ph * 2.3);
        if (m.y < -6) Object.assign(m, spawnMote(), { y: h + 6 });
        if (m.x < -6) m.x = w + 6; else if (m.x > w + 6) m.x = -6;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(150,230,255,${m.a * tw})`; ctx.shadowColor = "rgba(90,200,255,0.9)"; ctx.shadowBlur = m.r * 4; ctx.fill();
      }
      ctx.shadowBlur = 0; raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { window.removeEventListener("resize", resize); cancelAnimationFrame(raf); };
  }, []);

  // login-ice.webp 기준 요소 위치(%) — 아트 좌표에 1:1
  const TAB_L = { left: "33.9%", top: "42.6%", width: "15.6%", height: "7%" };
  const TAB_R = { left: "50.2%", top: "42.6%", width: "12.9%", height: "7%" };
  const FLD_ID = { left: "38%", top: "56.6%", width: "23.6%", height: "5.6%" };
  const FLD_PW = { left: "38%", top: "68.2%", width: "23.6%", height: "5.6%" };
  const BTN = { left: "36.1%", top: "76.6%", width: "26.9%", height: "7.4%" };
  // 완전 투명 입력(배경·링·포커스 테두리 없음). 안내문구는 아트에서 지웠으므로 자체 placeholder 사용.
  const inputCls = "absolute bg-transparent px-[1.1cqw] text-[1.55cqw] font-bold leading-none text-cyan-50 caret-cyan-300 outline-none [text-shadow:0_1px_2px_rgba(0,8,16,0.85)] placeholder:font-normal placeholder:text-slate-400/80 placeholder:[text-shadow:none]";

  return (
    <main className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#070a12] text-white">
      <style>{`
        @keyframes auth-aurora { 0%{transform:translateX(-6%) skewX(-6deg);opacity:.4} 50%{transform:translateX(6%) skewX(6deg);opacity:.65} 100%{transform:translateX(-6%) skewX(-6deg);opacity:.4} }
        @keyframes auth-aurora2 { 0%{transform:translateX(5%);opacity:.28} 50%{transform:translateX(-5%);opacity:.5} 100%{transform:translateX(5%);opacity:.28} }
        @keyframes auth-glow { 0%,100%{opacity:.3;transform:scale(.94)} 50%{opacity:.7;transform:scale(1.06)} }
        @keyframes auth-flame { 0%,100%{opacity:.45;transform:scale(1)} 50%{opacity:.85;transform:scale(1.1)} }
        @keyframes auth-gem { 0%,100%{opacity:.4} 50%{opacity:.9} }
      `}</style>

      {/* 비율 고정 스테이지(정지) = 아이스 패널 아트 + 은은한 대기 효과 */}
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="relative aspect-[1024/572] shrink-0 [container-type:size]" style={{ width: "min(100vw, calc(100dvh * 1024 / 572))" }}>
          <img src="/login-ice.webp" alt="팬더스 — 로그라이크 생존" className="h-full w-full select-none" draggable={false} />

          {/* 오로라 셰이머(하늘 영역) */}
          <div className="pointer-events-none absolute inset-x-[-10%] top-0 h-[48%] overflow-hidden">
            <div className="absolute inset-0 blur-3xl mix-blend-screen" style={{ background: "linear-gradient(100deg, transparent 12%, rgba(56,220,200,0.3) 36%, rgba(130,110,255,0.26) 56%, rgba(80,200,255,0.26) 72%, transparent 92%)", animation: "auth-aurora 13s ease-in-out infinite" }} />
            <div className="absolute inset-0 blur-2xl mix-blend-screen" style={{ background: "linear-gradient(80deg, transparent 22%, rgba(120,255,220,0.18) 48%, rgba(150,120,255,0.18) 66%, transparent 88%)", animation: "auth-aurora2 17s ease-in-out infinite" }} />
          </div>

          {/* 룬 오벨리스크 글로우(좌/우, 은은한 호흡) */}
          <div className="pointer-events-none absolute mix-blend-screen" style={{ left: "7%", top: "30%", width: "12%", height: "34%", background: "radial-gradient(closest-side, rgba(70,200,255,0.45), transparent 70%)", animation: "auth-glow 5.5s ease-in-out infinite", filter: "blur(5px)" }} />
          <div className="pointer-events-none absolute mix-blend-screen" style={{ left: "81%", top: "32%", width: "12%", height: "34%", background: "radial-gradient(closest-side, rgba(70,200,255,0.4), transparent 70%)", animation: "auth-glow 6.3s ease-in-out infinite 0.8s", filter: "blur(5px)" }} />

          {/* 중앙 보석 반짝임 */}
          <div className="pointer-events-none absolute mix-blend-screen" style={{ left: "46.5%", top: "37%", width: "7%", height: "9%", background: "radial-gradient(closest-side, rgba(120,225,255,0.7), transparent 70%)", animation: "auth-gem 4s ease-in-out infinite" }} />

          <form onSubmit={onSubmit}>
            {/* 상단 탭: 로그인=로그인 실행, 회원가입=그 자리에서 가입 (덧칠 없음, 완전 투명) */}
            <button type="button" onClick={() => doAuth("login")} disabled={busy} aria-label="로그인" className="absolute cursor-pointer rounded-lg" style={TAB_L} />
            <button type="button" onClick={() => doAuth("register")} disabled={busy} aria-label="회원가입" className="absolute cursor-pointer rounded-lg" style={TAB_R} />

            <input className={inputCls} style={FLD_ID} value={username} autoFocus onChange={(e) => setUsername(e.target.value)} placeholder="3~16자" aria-label="아이디" />
            <input className={inputCls} style={FLD_PW} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="4자 이상" aria-label="비밀번호" />

            {/* 버튼 불꽃 글로우(은은) */}
            <div className="pointer-events-none absolute mix-blend-screen" style={{ left: "32%", top: "73%", width: "36%", height: "14%", background: "radial-gradient(closest-side, rgba(56,200,255,0.4), transparent 72%)", animation: "auth-flame 3s ease-in-out infinite" }} />

            {/* 큰 로그인 버튼(아트 그대로, 투명 클릭) */}
            <button type="submit" disabled={busy} aria-label="로그인" className="absolute cursor-pointer rounded-xl" style={BTN} />
          </form>
        </div>
      </div>

      {/* 눈 + 상승 모트 */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-10 h-full w-full" />

      {/* 에러 토스트 */}
      {error && (
        <div className="absolute left-1/2 top-6 z-20 -translate-x-1/2 rounded-xl border border-rose-500/50 bg-rose-950/90 px-4 py-2 text-center text-sm font-black text-rose-200 shadow-lg backdrop-blur">
          {error}
        </div>
      )}
    </main>
  );
}
