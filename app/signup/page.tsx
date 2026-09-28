"use client";

import { useState } from "react";
import Link from "next/link";

export default function SignupPage() {
  const [error, setError] = useState("");
  const [joinedName, setJoinedName] = useState("");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const passwordConfirm = String(form.get("passwordConfirm") ?? "");

    if (password.length < 8) {
      setError("비밀번호는 8자 이상이어야 합니다.");
      return;
    }
    if (password !== passwordConfirm) {
      setError("비밀번호가 서로 다릅니다.");
      return;
    }
    setError("");
    setJoinedName(name);
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900 outline-none transition-all focus:border-gray-900";

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-white px-6 py-10 font-sans">
      <main className="w-full max-w-md rounded-3xl border border-gray-100 bg-white p-8 shadow-[0_20px_60px_rgba(0,0,0,0.06)] sm:p-10">
        <Link
          href="/"
          className="inline-block rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-bold tracking-[0.2em] text-gray-900 hover:bg-gray-100"
        >
          DONGYANG MIRAE UNIVERSITY
        </Link>

        {joinedName ? (
          <div className="mt-8 space-y-4">
            <h1 className="text-3xl font-black text-gray-900">가입 완료</h1>
            <p className="leading-7 text-gray-700">
              {joinedName}님, 동양미래대학교 회원이 되신 것을 환영합니다.
            </p>
            <Link
              href="/"
              className="flex h-12 items-center justify-center rounded-full bg-gray-900 px-6 text-sm font-bold text-white hover:bg-gray-700"
            >
              처음 화면으로
            </Link>
          </div>
        ) : (
          <>
            <h1 className="mt-8 text-3xl font-black text-gray-900">회원가입</h1>
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <label className="block text-sm font-bold text-gray-700">
                이름
                <input name="name" required className={inputClass} />
              </label>
              <label className="block text-sm font-bold text-gray-700">
                이메일
                <input name="email" type="email" required className={inputClass} />
              </label>
              <label className="block text-sm font-bold text-gray-700">
                비밀번호
                <input name="password" type="password" required minLength={8} className={inputClass} />
              </label>
              <label className="block text-sm font-bold text-gray-700">
                비밀번호 확인
                <input name="passwordConfirm" type="password" required className={inputClass} />
              </label>

              {error && <p className="text-sm font-bold text-red-600">{error}</p>}

              <button
                type="submit"
                className="flex h-12 w-full items-center justify-center rounded-full bg-gray-900 px-6 text-sm font-bold text-white hover:bg-gray-700"
              >
                가입하기
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
