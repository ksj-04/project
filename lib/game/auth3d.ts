// 계정 — 서버(DB) 기반. 회원가입/로그인하면 세션 쿠키가 발급되고,
// 세이브·진행 데이터는 서버에 저장되어 어느 기기에서 로그인해도 이어서 할 수 있다.

export interface SessionUser { username: string; displayName: string; isAdmin: boolean; }
export type AuthResult = { ok: true; user: SessionUser; save: unknown; progress: unknown } | { ok: false; error: string };

export function validateUsername(u: string): string | null {
  const name = u.trim();
  if (name.length < 3 || name.length > 16) return "아이디는 3~16자여야 합니다.";
  if (!/^[a-zA-Z0-9_가-힣]+$/.test(name)) return "아이디는 한글·영문·숫자·밑줄(_)만 사용할 수 있어요.";
  return null;
}
export function validatePassword(p: string): string | null {
  if (p.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (p.length > 32) return "비밀번호는 32자 이하여야 합니다.";
  return null;
}

async function post(url: string, data?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: data ? JSON.stringify(data) : undefined });
  let json: Record<string, unknown> = {}; try { json = await r.json(); } catch { /* 빈 응답 */ }
  return { status: r.status, json };
}
function toResult(status: number, json: Record<string, unknown>): AuthResult {
  if (status >= 200 && status < 300 && json.user) return { ok: true, user: json.user as SessionUser, save: json.save ?? null, progress: json.progress ?? null };
  return { ok: false, error: typeof json.error === "string" ? json.error : "서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요." };
}

export async function register(username: string, password: string, displayName?: string): Promise<AuthResult> {
  try { const { status, json } = await post("/api/auth/register", { username: username.trim(), password, displayName: displayName?.trim() }); return toResult(status, json); }
  catch { return { ok: false, error: "서버에 연결할 수 없습니다." }; }
}
export async function login(username: string, password: string): Promise<AuthResult> {
  try { const { status, json } = await post("/api/auth/login", { username: username.trim(), password }); return toResult(status, json); }
  catch { return { ok: false, error: "서버에 연결할 수 없습니다." }; }
}
/** 세션 복원(새로고침/재방문) — 로그인 상태가 아니면 null */
export async function fetchMe(): Promise<{ user: SessionUser; save: unknown; progress: unknown } | null> {
  try {
    const r = await fetch("/api/auth/me", { cache: "no-store" }); const j = await r.json();
    return j?.user ? { user: j.user as SessionUser, save: j.save ?? null, progress: j.progress ?? null } : null;
  } catch { return null; }
}
export async function logout(): Promise<void> { try { await post("/api/auth/logout"); } catch { /* ignore */ } }

/** 회원가입 실시간 중복 확인 */
export async function checkTaken(username: string, nickname: string): Promise<{ usernameTaken: boolean; nicknameTaken: boolean }> {
  try {
    const r = await fetch(`/api/auth/check?u=${encodeURIComponent(username.trim())}&n=${encodeURIComponent(nickname.trim())}`, { cache: "no-store" });
    return await r.json();
  } catch { return { usernameTaken: false, nicknameTaken: false }; }
}

/** 예전(브라우저 저장) 계정·세이브 데이터 삭제 — 서버 DB 로 옮기면서 기존 로컬 계정은 모두 폐기 */
export function purgeLegacyLocalData() {
  if (typeof window === "undefined") return;
  try {
    const ls = window.localStorage; const del: string[] = [];
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && /^survival3d_(users|session|save_v1|save_v2|progress_v1|ranking_v1)/.test(k)) del.push(k); }
    for (const k of del) ls.removeItem(k);
  } catch { /* ignore */ }
}
