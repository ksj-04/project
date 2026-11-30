"use client";

import { useState } from "react";
import { t, tj } from "@/lib/i18n";

// 복구 코드 안내 — 회원가입·비밀번호 재설정·재발급 직후 한 번만 보여준다.
// "저장했습니다"를 체크해야 닫을 수 있다(잃어버리면 계정 찾기 불가).
export default function RecoveryCodeModal({ code, username, reason, onDone }: { code: string; username: string; reason: "signup" | "reset" | "issue" | "first"; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* 클립보드 불가: 직접 적기 */ }
  };
  const download = () => {
    const text = t("팬더스 계정 복구 코드\n\n아이디: {username}\n복구 코드: {code}\n\n로그인 화면의 「아이디·비밀번호 찾기」에서 사용합니다.\n이 코드를 아는 사람은 비밀번호를 바꿀 수 있으니 안전한 곳에 보관하세요.\n", { username, code });
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = t("팬더스_복구코드_{username}.txt", { username }); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const head = reason === "signup" ? t("가입을 환영합니다") : reason === "reset" ? t("비밀번호가 변경되었습니다") : reason === "first" ? t("복구 코드가 발급되었습니다") : t("새 복구 코드가 발급되었습니다");
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#02050c]/80 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="rc-title">
      <div className="w-full max-w-md rounded-2xl border border-cyan-300/30 bg-gradient-to-b from-[#0d1a36] to-[#060c1c] p-6 text-white shadow-[0_0_40px_rgba(56,189,248,0.25),0_20px_50px_rgba(0,0,0,0.7)]">
        <p className="text-[0.72rem] font-bold tracking-[0.3em] text-cyan-300/80">RECOVERY CODE</p>
        <h2 id="rc-title" className="mt-1 text-xl font-black text-sky-50">{head}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          {tj("아이디나 비밀번호를 잊었을 때 이 {code}로 찾을 수 있습니다. 지금 한 번만 보여 드리니 꼭 저장해 두세요.", { code: <b className="text-cyan-200">{t("복구 코드")}</b> })}
          {(reason === "reset" || reason === "issue") && <>{" "}{t("이전 복구 코드는 더 이상 쓸 수 없습니다.")}</>}
        </p>

        <div className="mt-4 rounded-xl border border-cyan-300/40 bg-[#040a18] px-4 py-4 text-center">
          <div className="text-[0.7rem] font-semibold text-slate-400">{t("아이디")} <span className="text-slate-200">{username}</span></div>
          <div className="mt-1 select-all font-mono text-[1.7rem] font-black tracking-[0.12em] text-cyan-100 [text-shadow:0_0_14px_rgba(56,189,248,0.6)]">{code}</div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={copy} className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 py-2 text-sm font-bold text-cyan-100 transition hover:bg-cyan-400/20">{copied ? t("복사됨 ✓") : t("코드 복사")}</button>
          <button type="button" onClick={download} className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 py-2 text-sm font-bold text-cyan-100 transition hover:bg-cyan-400/20">{t("파일로 저장")}</button>
        </div>

        <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-200">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
          {t("복구 코드를 안전한 곳에 저장했습니다")}
        </label>
        <button type="button" disabled={!saved} onClick={onDone}
          className="mt-4 w-full rounded-lg border border-cyan-200/50 bg-gradient-to-b from-cyan-400 via-sky-500 to-blue-700 py-2.5 text-[1rem] font-black text-white shadow-[0_0_18px_rgba(56,189,248,0.45)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
          {t("확인")}
        </button>
      </div>
    </div>
  );
}
