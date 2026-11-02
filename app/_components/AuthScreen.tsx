"use client";

import { useEffect, useRef, useState } from "react";
import { login, register, type SessionUser } from "@/lib/game/auth3d";
import SiteFooter from "./SiteFooter";

// 로그인/회원가입 둘 다 "아트 + 완전 투명 컨트롤".
//  · 로그인  = /login-ice.webp        (로그인 탭 활성 / 아이디·비번 2칸 / 로그인 버튼)
//  · 회원가입 = /login-ice-signup.webp (회원가입 타이틀 / 4칸 / 회원가입 버튼 / 돌아가기)
const LOGIN_ART = "/login-ice.webp";
// 좌우 확장판(1684×572) — 원본 1024px 양옆에 가장자리 330px를 반사·블러해 붙임. 가운데는 원본과 동일
const LOGIN_WIDE = "/login-ice-wide.webp";
const SIGNUP_WIDE = "/login-ice-signup-wide.webp";
const WIDE_W = `${(1684 / 1024) * 100}%`;
const WIDE_LEFT = `${(-330 / 1024) * 100}%`;
const STAGE_MASK = "linear-gradient(to bottom, #000 88%, transparent)";

export default function AuthScreen({ onAuth }: { onAuth: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [id, setId] = useState("");
  const [nick, setNick] = useState("");
  const [pw, setPw] = useState("");
  const [pwc, setPwc] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode === "signup" && pw !== pwc) { setError("비밀번호가 일치하지 않습니다."); return; }
    setBusy(true); setError("");
    const res = mode === "login" ? login(id, pw) : register(id, pw, nick);
    setBusy(false);
    if (res.ok) onAuth(res.user); else setError(res.error);
  };
  const swap = (m: "login" | "signup") => { if (m === mode) return; setMode(m); setError(""); };

  // 눈 파티클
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
    const spawn = (top = false): S => ({ x: rnd(0, w), y: top ? rnd(-20, -2) : rnd(0, h), r: rnd(0.7, 2.8), vy: rnd(16, 52), vx: rnd(-8, 8), sway: rnd(8, 24), ph: rnd(0, 6.28), a: rnd(0.3, 0.9) });
    const flakes: S[] = Array.from({ length: 120 }, () => spawn());
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.ph += dt; f.y += f.vy * dt; f.x += (f.vx + Math.sin(f.ph) * f.sway) * dt;
        if (f.y > h + 6) Object.assign(f, spawn(true));
        if (f.x < -6) f.x = w + 6; else if (f.x > w + 6) f.x = -6;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(226,244,255,${f.a})`; ctx.shadowColor = "rgba(180,225,255,0.8)"; ctx.shadowBlur = f.r * 2; ctx.fill();
      }
      ctx.shadowBlur = 0; raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { window.removeEventListener("resize", resize); cancelAnimationFrame(raf); };
  }, []);

  // ── 로그인 아트 좌표(%) ──
  const TAB_L = { left: "33.9%", top: "42.6%", width: "15.6%", height: "7%" };
  const TAB_R = { left: "50.2%", top: "42.6%", width: "12.9%", height: "7%" };
  const LG_ID = { left: "38%", top: "56.6%", width: "23.6%", height: "5.6%" };
  const LG_PW = { left: "38%", top: "68.2%", width: "23.6%", height: "5.6%" };
  const LG_BTN = { left: "36.1%", top: "76.6%", width: "26.9%", height: "7.4%" };
  // ── 회원가입 아트(재배치: 4칸 고른 간격) 좌표(%) — 틀(알약)에 정확히 1:1 ──
  const SU_ID = { left: "36.7%", top: "37.4%", width: "26.2%", height: "5.3%" };
  const SU_NICK = { left: "36.7%", top: "47.6%", width: "26.2%", height: "5.3%" };
  const SU_PW = { left: "36.7%", top: "57.7%", width: "26.2%", height: "5.3%" };
  const SU_PWC = { left: "36.7%", top: "67.8%", width: "26.2%", height: "5.3%" };
  const SU_BTN = { left: "35%", top: "77%", width: "30%", height: "7.5%" };
  const SU_BACK = { left: "40%", top: "84.5%", width: "20%", height: "4%" };

    const inputCls = "absolute bg-transparent px-[1.1cqw] text-[1.5cqw] font-bold leading-none text-cyan-50 caret-cyan-300 outline-none [text-shadow:0_1px_2px_rgba(0,8,16,0.85)] placeholder:font-normal placeholder:text-slate-400/75";
  // 회원가입 입력 — 한글이 라인박스 위에 떠서 위로 보이므로 pt로 눌러 틀 수직 중앙 정렬
  const suInputCls = "absolute bg-transparent px-[1.9cqw] pt-[1cqw] text-[1.5cqw] font-bold leading-none text-cyan-50 caret-cyan-300 outline-none [text-shadow:0_1px_2px_rgba(0,8,16,0.85)] placeholder:font-normal placeholder:text-slate-400/75";

  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center overflow-x-hidden bg-[#05070d] text-white">
      {/* 전체화면 블러 배경(레터박스 가로 선 제거) */}
      <img src={LOGIN_ART} alt="" aria-hidden className="fixed inset-0 h-full w-full scale-110 select-none object-cover blur-2xl brightness-[0.5]" draggable={false} />

      {/* 아트 스테이지(원본 1024 영역 = 컨트롤 좌표 기준) + 투명 컨트롤.
          제목·로그인 창은 확대하지 않고, 좌우 확장 아트가 스테이지 밖으로 뻗어 화면 가로를 채움 */}
      <div className="relative z-[1] flex w-full shrink-0 justify-center overflow-hidden">
        <div className="relative aspect-[1024/572] shrink-0 [container-type:size]" style={{ width: "min(100vw, calc(80dvh * 1024 / 572))" }}>
          <img src={mode === "login" ? LOGIN_WIDE : SIGNUP_WIDE} alt="팬더스 — 로그라이크 생존" className="absolute top-0 h-full max-w-none select-none" style={{ width: WIDE_W, left: WIDE_LEFT, maskImage: STAGE_MASK, WebkitMaskImage: STAGE_MASK }} draggable={false} />

          <form onSubmit={submit}>
            {mode === "login" ? (
              <>
                <button type="button" onClick={() => swap("login")} aria-label="로그인" className="absolute cursor-pointer rounded-lg" style={TAB_L} />
                <button type="button" onClick={() => swap("signup")} aria-label="회원가입" className="absolute cursor-pointer rounded-lg" style={TAB_R} />
                <input className={inputCls} style={LG_ID} value={id} autoFocus onChange={(e) => setId(e.target.value)} placeholder="3~16자" aria-label="아이디" />
                <input className={inputCls} style={LG_PW} type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="4자 이상" aria-label="비밀번호" />
                <button type="submit" disabled={busy} aria-label="로그인" className="absolute cursor-pointer rounded-xl" style={LG_BTN} />
              </>
            ) : (
              <>
                <input className={suInputCls} style={SU_ID} value={id} autoFocus onChange={(e) => setId(e.target.value)} placeholder="3~16자" aria-label="아이디" />
                <input className={suInputCls} style={SU_NICK} value={nick} maxLength={16} onChange={(e) => setNick(e.target.value)} placeholder="게임에 표시될 이름" aria-label="유저이름" />
                <input className={suInputCls} style={SU_PW} type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="4자 이상" aria-label="비밀번호" />
                <input className={suInputCls} style={SU_PWC} type="password" value={pwc} onChange={(e) => setPwc(e.target.value)} placeholder="다시 입력" aria-label="비밀번호 확인" />
                <button type="submit" disabled={busy} aria-label="회원가입" className="absolute cursor-pointer rounded-xl" style={SU_BTN} />
                <button type="button" onClick={() => swap("login")} aria-label="로그인으로 돌아가기" className="absolute cursor-pointer rounded" style={SU_BACK} />
              </>
            )}
          </form>
        </div>
      </div>

      <SiteFooter plain className="relative z-[1] -mt-[4dvh] mb-4 px-4" />

      {/* 눈 */}
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-10 h-full w-full" />

      {/* 에러 토스트 */}
      {error && (
        <div className="fixed left-1/2 top-6 z-20 -translate-x-1/2 rounded-xl border border-rose-500/50 bg-rose-950/90 px-4 py-2 text-center text-sm font-black text-rose-200 shadow-lg backdrop-blur">
          {error}
        </div>
      )}
    </main>
  );
}
