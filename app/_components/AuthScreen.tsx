"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  login,
  register,
  validateUsername,
  validatePassword,
  checkTaken,
  findId,
  resetPassword,
  type SessionUser,
} from "@/lib/game/auth3d";
import { t } from "@/lib/i18n";
import SiteFooter from "./SiteFooter";
import LanguageSwitcher from "./LanguageSwitcher";

// 로그인 = 아트(webp) + 완전 투명 컨트롤 그대로 유지.
// 회원가입 = 배경 아트 위에 "선명한 라이브 HTML 패널"을 얹는다.
//   · 라벨/입력/검증 문구를 래스터 이미지에 굽지 않고 실제 텍스트로 렌더 → 어떤 배율에서도 선명
//   · 입력칸은 반투명 블록 → 배경 그래픽이 비쳐 깨지지 않음
// 전체화면 배경 아트 — 로그인/회원가입 공통 배경
const LOGIN_BG = "/login-castle.webp";

// ── 검증 결과 ──
type Status = { kind: "ok" | "err"; msg: string } | null;

// initialMode: 처음 보여 줄 탭(체험판 결과 창의 「회원가입」이면 signup) · onTrial: 「가입 없이 한 판 해보기」(비회원 체험판)
export default function AuthScreen({ onAuth, initialMode = "login", onTrial }: { onAuth: (user: SessionUser, save: unknown, progress: unknown, recovery?: { code: string; reason: "signup" | "reset" }) => void; initialMode?: "login" | "signup"; onTrial?: () => void }) {
  const [mode, setMode] = useState<"login" | "signup" | "recover">(initialMode);
  // 계정 찾기
  const [rcode, setRcode] = useState("");
  const [foundId, setFoundId] = useState("");
  const [id, setId] = useState("");
  const [nick, setNick] = useState("");
  const [pw, setPw] = useState("");
  const [pwc, setPwc] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showPwc, setShowPwc] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 딥링크: #signup 으로 들어오면 회원가입 탭으로 시작
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 후 URL 해시를 읽어 탭 결정(SSR 하이드레이션 안전)
    if (typeof window !== "undefined" && window.location.hash === "#signup") setMode("signup");
  }, []);

  // ── 서버 중복 확인(입력이 멈추고 0.35초 뒤) ──
  const [taken, setTaken] = useState<{ key: string; u: boolean; n: boolean } | null>(null);
  const takenKey = `${id.trim().toLowerCase()}|${nick.trim().toLowerCase()}`;
  useEffect(() => {
    if (mode !== "signup" || (!id.trim() && !nick.trim())) return;
    const key = takenKey;
    const t = setTimeout(() => { void checkTaken(id, nick).then((r) => setTaken({ key, u: r.usernameTaken, n: r.nicknameTaken })); }, 350);
    return () => clearTimeout(t);
  }, [mode, takenKey, id, nick]);
  const checked = taken?.key === takenKey ? taken : null; // 현재 입력값 기준 결과만 사용

  // ── 실시간 검증 ──
  const idV: Status = useMemo(() => {
    if (!id.trim()) return null;
    const e = validateUsername(id);
    if (e) return { kind: "err", msg: t(e) };
    if (!checked) return { kind: "err", msg: t("확인 중…") };
    if (checked.u) return { kind: "err", msg: t("이미 사용 중인 아이디입니다.") };
    return { kind: "ok", msg: t("사용 가능한 아이디입니다!") };
  }, [id, checked]);

  const pwV: Status = useMemo(() => {
    if (!pw) return null;
    const e = validatePassword(pw);
    if (e) return { kind: "err", msg: t(e) };
    return { kind: "ok", msg: t("사용 가능한 비밀번호입니다.") };
  }, [pw]);

  const pwcV: Status = useMemo(() => {
    if (!pwc) return null;
    if (pw !== pwc) return { kind: "err", msg: t("비밀번호가 일치하지 않습니다.") };
    return { kind: "ok", msg: t("비밀번호가 일치합니다.") };
  }, [pw, pwc]);

  const nickV: Status = useMemo(() => {
    if (!nick.trim()) return null;
    if (!checked) return { kind: "err", msg: t("확인 중…") };
    if (checked.n) return { kind: "err", msg: t("이미 사용 중인 유저이름입니다.") };
    return { kind: "ok", msg: t("사용 가능한 유저이름입니다!") };
  }, [nick, checked]);

  const canSubmit =
    idV?.kind === "ok" && pwV?.kind === "ok" && pwcV?.kind === "ok" && nickV?.kind === "ok";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode !== "login" && pw !== pwc) { setError(t("비밀번호가 일치하지 않습니다.")); return; }
    setBusy(true); setError("");
    void (async () => {
      const res = mode === "login" ? await login(id, pw) : mode === "signup" ? await register(id, pw, nick) : await resetPassword(rcode, pw);
      setBusy(false);
      if (res.ok) onAuth(res.user, res.save, res.progress, res.recoveryCode ? { code: res.recoveryCode, reason: mode === "signup" ? "signup" : "reset" } : undefined);
      else setError(t(res.error)); // 서버 오류 문구(한국어)는 사전으로 번역
    })();
  };
  const lookupId = () => {
    if (busy || !rcode.trim()) return;
    setBusy(true); setError(""); setFoundId("");
    void findId(rcode).then((r) => { setBusy(false); if (r.ok) setFoundId(r.username); else setError(t(r.error)); });
  };
  const swap = (m: "login" | "signup" | "recover") => {
    if (m === mode) return;
    setMode(m); setError(""); setFoundId(""); setPw(""); setPwc("");
    setShowPw(false); setShowPwc(false);
  };
  const codeOk = rcode.replace(/[^a-zA-Z0-9]/g, "").length === 12;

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

  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center overflow-x-hidden bg-[#05070d] text-white">
      {/* 전체화면 배경 아트 + 가독성용 어둠 그라데이션 */}
      <img src={LOGIN_BG} alt="" aria-hidden className="fixed inset-0 h-full w-full select-none object-cover" draggable={false} />
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#05070d]/35 via-[#05070d]/25 to-[#05070d]/80" />

      {/* 언어 선택 — 좌측 상단(우측 상단은 사운드 버튼) */}
      <div className="fixed left-3 top-3 z-50">
        <LanguageSwitcher />
      </div>

      {mode === "login" ? (
        /* ── 로그인 ── */
        <AuthPanel
          frame="/login-frame.png" aspect="501 / 587" width="25rem"
          title={t("로그인")} subtitle="LOGIN" titleTop="14%" subtitleTop="20.5%"
          hollow={{ top: "24.7%", left: "14.8%", right: "12.8%", bottom: "13.1%" }}
        >
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field
              label={t("아이디")} icon={<UserIcon />}
              value={id} onChange={setId} autoFocus maxLength={16}
              placeholder={t("아이디를 입력하세요.")} status={null} hideStatus
            />
            <Field
              label={t("비밀번호")} icon={<LockIcon />}
              value={pw} onChange={setPw} type={showPw ? "text" : "password"}
              placeholder={t("비밀번호를 입력하세요.")} status={null} hideStatus
              reveal={showPw} onReveal={() => setShowPw((v) => !v)}
            />
            <SubmitButton label={t("로그인")} disabled={busy} />
            <button
              type="button" onClick={() => swap("signup")}
              className="mt-0.5 cursor-pointer text-center text-[0.85rem] font-semibold text-slate-300 transition hover:text-cyan-100"
            >
              {t("계정이 없으신가요?")} <span className="font-bold text-cyan-300">{t("회원가입 →")}</span>
            </button>
            <button
              type="button" onClick={() => swap("recover")}
              className="-mt-1 cursor-pointer text-center text-[0.78rem] font-semibold text-slate-400 transition hover:text-cyan-100"
            >
              {t("아이디·비밀번호를 잊으셨나요?")}
            </button>
          </form>
        </AuthPanel>
      ) : mode === "recover" ? (
        /* ── 계정 찾기(복구 코드) ── */
        <AuthPanel
          frame="/signup-frame.png" aspect="516 / 630" width="32rem"
          title={t("계정 찾기")} subtitle="RECOVERY" titleTop="19%" subtitleTop="25.5%"
          hollow={{ top: "29.4%", left: "14.3%", right: "15.5%", bottom: "13.5%" }}
        >
          <form onSubmit={submit} className="flex flex-col gap-1.5">
            <Field
              label={t("복구 코드")} icon={<KeyIcon />}
              value={rcode} onChange={(v) => { setRcode(v.toUpperCase()); setFoundId(""); }} autoFocus maxLength={16}
              placeholder="XXXX-XXXX-XXXX" status={foundId ? { kind: "ok", msg: t("아이디: {id}", { id: foundId }) } : null}
            />
            <button
              type="button" onClick={lookupId} disabled={busy || !codeOk}
              className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 py-1.5 text-[0.85rem] font-bold text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {foundId ? t("아이디는 「{id}」 입니다", { id: foundId }) : t("아이디 확인")}
            </button>
            <Field
              label={t("새 비밀번호")} icon={<LockIcon />}
              value={pw} onChange={setPw} type={showPw ? "text" : "password"}
              placeholder={t("새 비밀번호를 입력하세요.")} status={pwV}
              reveal={showPw} onReveal={() => setShowPw((v) => !v)}
            />
            <Field
              label={t("새 비밀번호 확인")} icon={<LockIcon />}
              value={pwc} onChange={setPwc} type={showPwc ? "text" : "password"}
              placeholder={t("새 비밀번호를 다시 입력하세요.")} status={pwcV}
              reveal={showPwc} onReveal={() => setShowPwc((v) => !v)}
            />
            <SubmitButton label={t("비밀번호 재설정")} disabled={busy || !codeOk || pwV?.kind !== "ok" || pwcV?.kind !== "ok"} />
            <button
              type="button" onClick={() => swap("login")}
              className="mt-0.5 cursor-pointer text-center text-[0.85rem] font-semibold text-slate-300 transition hover:text-cyan-100"
            >
              <span className="font-bold text-cyan-300">{t("← 로그인으로")}</span>
            </button>
          </form>
        </AuthPanel>
      ) : (
        /* ── 회원가입 ── */
        <AuthPanel
          frame="/signup-frame.png" aspect="516 / 630" width="32rem"
          title={t("회원가입")} subtitle="SIGN UP" titleTop="19%" subtitleTop="25.5%"
          hollow={{ top: "29.4%", left: "14.3%", right: "15.5%", bottom: "13.5%" }}
        >
          <form onSubmit={submit} className="flex flex-col gap-1.5">
            <Field
              label={t("유저이름")} icon={<UserIcon />}
              value={nick} onChange={setNick} autoFocus maxLength={16}
              placeholder={t("이름을 입력하세요.")} status={nickV}
            />
            <Field
              label={t("아이디")} icon={<UserIcon />}
              value={id} onChange={setId} maxLength={16}
              placeholder={t("아이디를 입력하세요.")} status={idV}
            />
            <Field
              label={t("비밀번호")} icon={<LockIcon />}
              value={pw} onChange={setPw} type={showPw ? "text" : "password"}
              placeholder={t("비밀번호를 입력하세요.")} status={pwV}
              reveal={showPw} onReveal={() => setShowPw((v) => !v)}
            />
            <Field
              label={t("비밀번호 확인")} icon={<LockIcon />}
              value={pwc} onChange={setPwc} type={showPwc ? "text" : "password"}
              placeholder={t("비밀번호를 다시 입력하세요.")} status={pwcV}
              reveal={showPwc} onReveal={() => setShowPwc((v) => !v)}
            />
            <SubmitButton label={t("회원가입")} disabled={busy || !canSubmit} />
            <button
              type="button" onClick={() => swap("login")}
              className="mt-0.5 cursor-pointer text-center text-[0.85rem] font-semibold text-slate-300 transition hover:text-cyan-100"
            >
              {t("이미 계정이 있으신가요?")} <span className="font-bold text-cyan-300">{t("로그인 →")}</span>
            </button>
          </form>
        </AuthPanel>
      )}

      {/* 비회원 체험 — 가입 전에 1스테이지를 한 판 해 볼 수 있게(체험 기록은 저장되지 않음) */}
      {onTrial && mode !== "recover" && (
        <button
          type="button" onClick={onTrial}
          className="relative z-[1] -mt-2 cursor-pointer rounded-full border border-amber-300/40 bg-black/45 px-5 py-2 text-[0.85rem] font-bold text-amber-100 shadow-[0_4px_14px_rgba(0,0,0,0.5)] backdrop-blur-sm transition hover:border-amber-200/70 hover:bg-black/60 hover:text-amber-50"
        >
          {t("가입 없이 한 판 해보기")} <span className="text-amber-300">→</span>
        </button>
      )}

      <SiteFooter plain intro className="relative z-[1] mb-4 mt-6 px-4" />

      {/* 눈 */}
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-10 h-full w-full" />

      {/* 제출 오류 토스트 */}
      {error && (
        <div className="fixed left-1/2 top-6 z-20 -translate-x-1/2 rounded-xl border border-rose-500/50 bg-rose-950/90 px-4 py-2 text-center text-sm font-black text-rose-200 shadow-lg backdrop-blur">
          {error}
        </div>
      )}
    </main>
  );
}

// ── 입력 필드(아이콘 배지 라벨 + 입력칸, 검증은 라벨 줄 오른쪽에 표시) ──
function Field({
  label, icon, value, onChange, placeholder, status,
  type = "text", maxLength, autoFocus, reveal, onReveal, hideStatus,
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  status: Status;
  type?: string;
  maxLength?: number;
  autoFocus?: boolean;
  reveal?: boolean;
  onReveal?: () => void;
  hideStatus?: boolean;
}) {
  return (
    <div>
      {/* 아이콘 배지 + 라벨 (+ 검증문구 우측) */}
      <div className="mb-1 flex items-center gap-2">
        <span className="flex h-[1.4rem] w-[1.4rem] shrink-0 items-center justify-center rounded-md border border-cyan-300/35 bg-cyan-400/10 text-cyan-300 shadow-[inset_0_0_6px_rgba(56,189,248,0.3)]">
          {icon}
        </span>
        <span className="text-[0.9rem] font-semibold text-slate-100">{label}</span>
        {!hideStatus && status && (
          <span className={"ml-auto truncate pl-2 text-[0.68rem] font-semibold " + (status.kind === "ok" ? "text-emerald-300" : "text-rose-300")}>
            {status.msg}
          </span>
        )}
      </div>
      <div className="relative">
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          autoFocus={autoFocus}
          aria-label={label}
          className={
            "w-full rounded-lg border bg-[#070e22]/85 py-2 pl-3 text-[0.9rem] font-medium text-cyan-50 caret-cyan-300 outline-none transition " +
            "[text-shadow:0_1px_2px_rgba(0,8,16,0.6)] shadow-[inset_0_1px_8px_rgba(0,0,0,0.45)] placeholder:font-normal placeholder:text-slate-500 " +
            "focus:bg-[#0a1430]/90 focus:ring-2 focus:ring-cyan-400/25 " +
            (onReveal ? "pr-10 " : "pr-3 ") +
            (status?.kind === "err"
              ? "border-rose-400/50 focus:border-rose-300/70"
              : status?.kind === "ok"
                ? "border-emerald-400/45 focus:border-emerald-300/70"
                : "border-cyan-200/20 focus:border-cyan-300/60")
          }
        />
        {onReveal && (
          <button
            type="button" onClick={onReveal} tabIndex={-1}
            aria-label={reveal ? t("비밀번호 숨기기") : t("비밀번호 보기")}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 transition hover:text-cyan-200"
          >
            {reveal ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
      </div>
    </div>
  );
}

// ── 공용 인증 패널(프레임 아트 이미지 + 네이비 바 제목 + 빈 중앙 폼) ──
function AuthPanel({ frame, aspect, width, title, subtitle, titleTop, subtitleTop, hollow, children }: {
  frame: string;
  aspect: string;             // "501/587"
  width: string;              // "25rem"
  title: string;
  subtitle: string;
  titleTop: string;           // 제목 top %
  subtitleTop: string;        // 서브타이틀 top %(네이비 바 중앙)
  hollow: { top: string; left: string; right: string; bottom: string }; // 빈 중앙 영역 inset %
  children: React.ReactNode;
}) {
  return (
    <div className="relative z-[1] flex w-full flex-1 items-center justify-center px-3 py-6">
      <div className="relative" style={{ width: `min(94vw, ${width})`, aspectRatio: aspect }}>
        {/* 크리스탈 프레임 아트 */}
        <img
          src={frame} alt="" aria-hidden draggable={false}
          className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none"
          style={{ objectFit: "fill", filter: "drop-shadow(0 0 26px rgba(56,189,248,0.35))" }}
        />
        {/* 제목 */}
        <div className="absolute inset-x-0 z-10 text-center" style={{ top: titleTop }}>
          <h1 className="text-[1.9rem] font-black leading-none tracking-[0.12em] [text-indent:0.12em] text-sky-50 [text-shadow:0_2px_2px_rgba(2,12,30,0.85),0_0_16px_rgba(56,189,248,0.65),0_0_34px_rgba(56,189,248,0.45)]">
            {title}
          </h1>
        </div>
        {/* 서브타이틀 (네이비 바 중앙) */}
        <div className="absolute inset-x-0 z-10 flex items-center justify-center gap-2 text-[0.66rem] font-bold text-cyan-200/90" style={{ top: subtitleTop }}>
          <Diamond className="h-[6px] w-[6px]" />
          <span className="pl-[0.4em] tracking-[0.4em]">{subtitle}</span>
          <Diamond className="h-[6px] w-[6px]" />
        </div>
        {/* 폼 (빈 중앙) */}
        <div
          className="absolute z-10 flex flex-col justify-center"
          style={{ top: hollow.top, left: hollow.left, right: hollow.right, bottom: hollow.bottom }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

// ── 제출 버튼(그라데이션 + 화살표) ──
function SubmitButton({ label, disabled }: { label: string; disabled?: boolean }) {
  return (
    <button
      type="submit" disabled={disabled}
      className="group relative flex w-full items-center justify-center rounded-lg border border-cyan-200/50 bg-gradient-to-b from-cyan-400 via-sky-500 to-blue-700 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),inset_0_0_0_1px_rgba(125,211,252,0.3),0_0_22px_rgba(56,189,248,0.55)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70 disabled:saturate-75"
    >
      <span className="text-[1.05rem] font-black tracking-wide text-white [text-shadow:0_1px_3px_rgba(2,12,30,0.65)]">{label}</span>
      <ChevronRight className="absolute right-4 text-white/90 transition group-hover:translate-x-0.5" />
    </button>
  );
}

// ── 아이콘(인라인 SVG — 항상 선명) ──
function UserIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
function KeyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" /><path d="M10.8 12.2 20 3M16 7l3 3M18 5l2 2" />
    </svg>
  );
}
function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1-2.16 2.92M6.5 6.5A13.3 13.3 0 0 0 2 11s3.5 7 10 7a9.3 9.3 0 0 0 4.3-1M3 3l18 18" />
    </svg>
  );
}
// 작은 다이아몬드(제목 장식용)
function Diamond({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 10 10" fill="none" aria-hidden>
      <path d="M5 0 9.5 5 5 10 0.5 5Z" fill="#7dd3fc" stroke="#e0f2fe" strokeWidth="0.7" />
      <path d="M5 0 7.25 5 5 10 2.75 5Z" fill="rgba(255,255,255,0.3)" />
    </svg>
  );
}
// 오른쪽 화살표(버튼용)
function ChevronRight({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
