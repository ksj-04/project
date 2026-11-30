import { q, num, dbErrorReason } from "@/lib/server/db";
import { body, fail, nameKey, publicUser, startSession, verifyPassword } from "@/lib/server/auth";
import { loadUserData } from "@/lib/server/userdata";
import { bump, clientIp, MIN, overLimit, peek, reset, tooMany } from "@/lib/server/ratelimit";

// 비밀번호 대입 방지:
//  · IP 당 10분에 30회까지 시도
//  · 같은 IP 에서 한 계정에 15분 동안 8회 틀리면 잠시 차단
//  · 어떤 IP 든 한 계정에 15분 동안 50회 틀리면 잠시 차단(여러 IP 로 나눠 시도하는 경우)
const FAIL_WIN = 15 * MIN;

// 로그인 → 세션 발급 + 서버에 저장된 세이브/진행 데이터를 함께 돌려준다(어느 기기에서든 이어하기)
export async function POST(req: Request) {
  const b = await body<{ username?: string; password?: string }>(req);
  const username = (b?.username ?? "").trim(), password = b?.password ?? "";
  if (!username || !password) return fail("아이디와 비밀번호를 입력해 주세요.");
  try {
    const ip = clientIp(req), uci = nameKey(username).slice(0, 32); // 가입 때와 같은 비교 키
    if (await overLimit(`login:ip:${ip}`, 30, 10 * MIN)) return tooMany(10);
    const pairKey = `login-fail:${uci}:${ip}`, userKey = `login-fail:${uci}`;
    if ((await peek(pairKey, FAIL_WIN)) >= 8 || (await peek(userKey, FAIL_WIN)) >= 50) return tooMany(15);

    const rows = await q<{ id: unknown; username: string; display_name: string; pw_hash: string; is_admin: unknown; recovery_hash: string | null }>(
      `SELECT id, username, display_name, pw_hash, is_admin, recovery_hash FROM accounts WHERE username_ci = $1`, [uci]);
    const r = rows[0];
    if (!r || !(await verifyPassword(password, r.pw_hash))) {
      await bump(pairKey, FAIL_WIN); await bump(userKey, FAIL_WIN);
      return fail("아이디 또는 비밀번호가 올바르지 않습니다.", 401);
    }
    await reset(pairKey);
    const acc = { id: num(r.id), username: r.username, displayName: r.display_name, isAdmin: num(r.is_admin) === 1, needsRecovery: !r.recovery_hash };
    await startSession(acc.id);
    return Response.json({ user: publicUser(acc), ...(await loadUserData(acc.id)) });
  } catch (e) {
    console.error("login failed:", e);
    // 「무엇 — 원인」 형식: 클라이언트(lib/game/auth3d serverError)가 앞뒤를 따로 t() 한다
    return fail("로그인에 실패했습니다" + " — " + dbErrorReason(e), 500);
  }
}
