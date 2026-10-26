"use client";

import { useState } from "react";
import { login, register, type SessionUser } from "@/lib/game/auth3d";
import SiteFooter from "./SiteFooter";

export default function AuthScreen({ onAuth }: { onAuth: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const res = mode === "login"
      ? login(username, password)
      : register(username, password, displayName);
    setBusy(false);
    if (res.ok) onAuth(res.user);
    else setError(res.error);
  };

  const swap = (m: "login" | "signup") => { setMode(m); setError(""); };

  return (
    <main className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-gradient-to-b from-[#0b1020] to-[#05070f] px-4 py-8 text-white">
      <div className="pointer-events-none absolute inset-0 opacity-40 [background:radial-gradient(circle_at_50%_25%,rgba(56,189,248,0.22),transparent_60%)]" />

      <div className="relative z-10 w-full max-w-sm">
        {/* 타이틀 */}
        <div className="mb-6 select-none text-center">
          <h1
            className="text-5xl font-black leading-none tracking-tight sm:text-6xl"
            style={{ backgroundImage: "linear-gradient(180deg,#ffe25a 0%,#ff8c1a 45%,#ff3b1a 78%,#c81414 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextStroke: "3px #2a0a00", filter: "drop-shadow(0 3px 0 rgba(0,0,0,0.6)) drop-shadow(0 0 18px rgba(255,120,20,0.55))" }}
          >
            서바이버 오브 미스
          </h1>
          <div className="mt-2 text-xs font-black tracking-[0.35em] text-amber-200/90 [text-shadow:_0_2px_4px_rgba(0,0,0,0.8)]">ROGUELIKE SURVIVAL</div>
        </div>

        <div className="rounded-3xl border-2 border-black/60 bg-slate-900/80 p-6 shadow-[0_6px_0_rgba(0,0,0,0.5)] backdrop-blur">
          {/* 탭 */}
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-black/40 p-1">
            <button onClick={() => swap("login")}
              className={`rounded-lg py-2 text-sm font-black transition-all ${mode === "login" ? "bg-sky-500 text-white" : "text-slate-400 hover:text-white"}`}>로그인</button>
            <button onClick={() => swap("signup")}
              className={`rounded-lg py-2 text-sm font-black transition-all ${mode === "signup" ? "bg-emerald-500 text-black" : "text-slate-400 hover:text-white"}`}>회원가입</button>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field label="아이디" value={username} onChange={setUsername} placeholder="3~16자" autoFocus />
            {mode === "signup" && (
              <Field label="닉네임 (선택)" value={displayName} onChange={setDisplayName} placeholder="게임에 표시될 이름" />
            )}
            <Field label="비밀번호" type="password" value={password} onChange={setPassword} placeholder="4자 이상" />

            {error && <p className="rounded-lg bg-rose-500/15 px-3 py-2 text-center text-xs font-bold text-rose-300 ring-1 ring-rose-500/40">{error}</p>}

            <button type="submit" disabled={busy}
              className={`mt-1 w-full rounded-xl border-2 border-black/50 py-3 text-base font-black shadow-[0_4px_0_rgba(0,0,0,0.5)] transition-all hover:brightness-110 active:translate-y-0.5 disabled:opacity-50 ${mode === "login" ? "bg-gradient-to-b from-sky-400 to-sky-600 text-white" : "bg-gradient-to-b from-emerald-400 to-emerald-600 text-black"}`}>
              {mode === "login" ? "로그인" : "회원가입하고 시작"}
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] leading-5 text-slate-500">
            🛡 <span className="font-bold text-slate-400">관리자 모드</span> — 아이디 <span className="font-black text-amber-300">1234</span> · 비밀번호 <span className="font-black text-amber-300">1234</span><br />
            로 로그인하면 모든 캐릭터·스테이지가 해금되고 재화가 무제한입니다.
          </p>
        </div>
        <p className="mt-4 text-center text-[11px] font-bold text-slate-600">계정은 이 브라우저에만 저장됩니다.</p>
      </div>
      <div className="absolute inset-x-0 bottom-3 flex justify-center px-4">
        <SiteFooter />
      </div>
    </main>
  );
}

function Field({ label, value, onChange, type = "text", placeholder, autoFocus }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; autoFocus?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-black text-slate-300">{label}</span>
      <input
        type={type}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="rounded-xl border-2 border-black/50 bg-slate-950/80 px-3 py-2.5 text-sm font-bold text-white outline-none ring-1 ring-white/10 transition-all placeholder:text-slate-600 focus:ring-2 focus:ring-sky-400"
      />
    </label>
  );
}
