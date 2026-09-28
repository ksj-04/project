"use client";

import { useState } from "react";

export interface AuthedUser {
  username: string;
  displayName: string;
  bestScore: number;
  bestStage: number;
}

export default function AuthPanel({ onAuth }: { onAuth: (user: AuthedUser) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const url = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body =
        mode === "login"
          ? { username, password }
          : { username, displayName, password };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "요청에 실패했습니다.");
      onAuth(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    "w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white placeholder:text-slate-500 outline-none transition-all focus:border-sky-400";

  return (
    <div className="w-full max-w-md rounded-3xl border border-white/10 bg-slate-950/70 p-7 backdrop-blur">
      <div className="mb-6 flex rounded-xl bg-black/40 p-1">
        {(["login", "register"] as const).map((m) => (
          <button
            key={m}
            onClick={() => { setMode(m); setError(""); }}
            className={`flex-1 rounded-lg py-2 text-sm font-black transition-all ${
              mode === m ? "bg-sky-500 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {m === "login" ? "로그인" : "회원가입"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-400">아이디</label>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="영문/숫자 3~16자"
            autoComplete="username"
            className={inputClass}
            required
          />
        </div>

        {mode === "register" && (
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-400">
              유저 이름 (랭킹에 표시)
            </label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="2~12자, 자유롭게"
              className={inputClass}
              required
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-400">비밀번호</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8자 이상"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            className={inputClass}
            required
          />
        </div>

        {error && (
          <p className="rounded-lg bg-rose-500/15 px-3 py-2 text-sm font-bold text-rose-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 py-3 text-base font-black text-white transition-all hover:brightness-110 disabled:opacity-60"
        >
          {busy ? "처리 중..." : mode === "login" ? "로그인" : "가입하고 시작하기"}
        </button>
      </form>

      <p className="mt-4 text-center text-xs text-slate-500">
        랭킹은 회원만 볼 수 있습니다. 점수는 서버에 안전하게 저장됩니다.
      </p>
    </div>
  );
}
