import { q, num, dbErrorReason } from "@/lib/server/db";
import { body, fail, publicUser, startSession, verifyPassword } from "@/lib/server/auth";
import { loadUserData } from "@/lib/server/userdata";

// 로그인 → 세션 발급 + 서버에 저장된 세이브/진행 데이터를 함께 돌려준다(어느 기기에서든 이어하기)
export async function POST(req: Request) {
  const b = await body<{ username?: string; password?: string }>(req);
  const username = (b?.username ?? "").trim(), password = b?.password ?? "";
  if (!username || !password) return fail("아이디와 비밀번호를 입력해 주세요.");
  try {
    const rows = await q<{ id: unknown; username: string; display_name: string; pw_hash: string; is_admin: unknown; recovery_hash: string | null }>(
      `SELECT id, username, display_name, pw_hash, is_admin, recovery_hash FROM accounts WHERE username_ci = $1`, [username.toLowerCase()]);
    const r = rows[0];
    if (!r || !(await verifyPassword(password, r.pw_hash))) return fail("아이디 또는 비밀번호가 올바르지 않습니다.", 401);
    const acc = { id: num(r.id), username: r.username, displayName: r.display_name, isAdmin: num(r.is_admin) === 1, needsRecovery: !r.recovery_hash };
    await startSession(acc.id);
    return Response.json({ user: publicUser(acc), ...(await loadUserData(acc.id)) });
  } catch (e) {
    console.error("login failed:", e);
    return fail(`로그인에 실패했습니다 — ${dbErrorReason(e)}`, 500);
  }
}
