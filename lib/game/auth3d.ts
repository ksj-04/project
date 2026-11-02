// 클라이언트(브라우저) 전용 간이 계정 시스템 — localStorage 기반.
// 이 게임은 서버 없이 localStorage로만 동작하므로 계정도 로컬에 저장한다.
// (단일 플레이 로컬 게임용이라 비밀번호는 평문에 가깝게 보관된다 — 실제 보안용이 아님)

export interface Account { username: string; password: string; displayName: string; createdAt: number; }
export interface SessionUser { username: string; displayName: string; isAdmin: boolean; }

const USERS_KEY = "survival3d_users";
const SESSION_KEY = "survival3d_session";

// 관리자 계정 (아이디/비밀번호 모두 1234) — 모든 콘텐츠 해금·풀 상태
export const ADMIN_ID = "1234";
export const ADMIN_PW = "1234";
export const ADMIN_DISPLAY = "관리자";

export function isAdminCreds(username: string, password: string): boolean {
  return username === ADMIN_ID && password === ADMIN_PW;
}

// 아주 약한 난독화(평문 저장 방지용) — 보안이 아니라 눈에 안 띄게 하는 용도
function scramble(s: string): string {
  try { return btoa(unescape(encodeURIComponent(s))).split("").reverse().join(""); } catch { return s; }
}
function unscramble(s: string): string {
  try { return decodeURIComponent(escape(atob(s.split("").reverse().join("")))); } catch { return s; }
}

function readUsers(): Account[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Account[];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function writeUsers(users: Account[]) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(USERS_KEY, JSON.stringify(users)); } catch { /* ignore */ }
}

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

// 실시간 입력 검증용 — 이미 사용 중인 아이디/닉네임인지 (대소문자 무시)
export function isUsernameTaken(u: string): boolean {
  const name = u.trim().toLowerCase();
  if (!name) return false;
  if (name === ADMIN_ID.toLowerCase()) return true;
  return readUsers().some((x) => x.username.toLowerCase() === name);
}
export function isNicknameTaken(n: string): boolean {
  const name = n.trim().toLowerCase();
  if (!name) return false;
  if (name === ADMIN_DISPLAY.toLowerCase()) return true;
  return readUsers().some((x) => x.displayName.trim().toLowerCase() === name);
}

export type AuthResult = { ok: true; user: SessionUser } | { ok: false; error: string };

export function register(usernameRaw: string, password: string, displayNameRaw?: string): AuthResult {
  const username = usernameRaw.trim();
  if (username === ADMIN_ID) return { ok: false, error: "사용할 수 없는 아이디입니다." };
  const ue = validateUsername(username); if (ue) return { ok: false, error: ue };
  const pe = validatePassword(password); if (pe) return { ok: false, error: pe };
  const users = readUsers();
  if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return { ok: false, error: "이미 사용 중인 아이디입니다." };
  }
  const displayName = (displayNameRaw?.trim() || username).slice(0, 16);
  if (users.some((u) => u.displayName.trim().toLowerCase() === displayName.toLowerCase())) {
    return { ok: false, error: "이미 사용 중인 닉네임입니다." };
  }
  users.push({ username, password: scramble(password), displayName, createdAt: Date.now() });
  writeUsers(users);
  const user: SessionUser = { username, displayName, isAdmin: false };
  setSession(user);
  return { ok: true, user };
}

export function login(usernameRaw: string, password: string): AuthResult {
  const username = usernameRaw.trim();
  if (isAdminCreds(username, password)) {
    const user: SessionUser = { username: ADMIN_ID, displayName: ADMIN_DISPLAY, isAdmin: true };
    setSession(user);
    return { ok: true, user };
  }
  const users = readUsers();
  const found = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (!found || unscramble(found.password) !== password) {
    return { ok: false, error: "아이디 또는 비밀번호가 올바르지 않습니다." };
  }
  const user: SessionUser = { username: found.username, displayName: found.displayName, isAdmin: false };
  setSession(user);
  return { ok: true, user };
}

function setSession(user: SessionUser) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(user)); } catch { /* ignore */ }
}
export function currentUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as SessionUser;
    if (!u || typeof u.username !== "string") return null;
    return u;
  } catch { return null; }
}
export function logout() {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}
