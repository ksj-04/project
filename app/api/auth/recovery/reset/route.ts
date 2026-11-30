import { q, num, dbErrorReason } from "@/lib/server/db";
import { body, endAllSessions, fail, hashPassword, publicUser, startSession, validatePassword } from "@/lib/server/auth";
import { findByRecoveryCode, issueRecoveryCode } from "@/lib/server/recovery";
import { loadUserData } from "@/lib/server/userdata";
import { clientIp, MIN, overLimit, tooMany } from "@/lib/server/ratelimit";

// 비밀번호 재설정: 복구 코드 + 새 비밀번호 → 비밀번호 변경, 모든 기기 로그아웃, 새 복구 코드 발급 후 바로 로그인
export async function POST(req: Request) {
  const b = await body<{ code?: string; password?: string }>(req);
  if (!b?.code) return fail("복구 코드를 입력해 주세요.");
  const pe = validatePassword(b.password ?? ""); if (pe) return fail(pe);
  try {
    if (await overLimit(`recovery:ip:${clientIp(req)}`, 10, 15 * MIN)) return tooMany(15); // 코드 대입 방지(아이디 찾기와 같은 카운터)
    const acc = await findByRecoveryCode(b.code);
    if (!acc) return fail("복구 코드가 올바르지 않습니다.", 404);
    await q(`UPDATE accounts SET pw_hash = $1 WHERE id = $2`, [await hashPassword(b.password!), acc.id]);
    await endAllSessions(acc.id);
    const recoveryCode = await issueRecoveryCode(acc.id); // 사용한 코드는 폐기하고 새 코드로 교체
    await startSession(acc.id);
    const user = publicUser({ id: acc.id, username: acc.username, displayName: acc.display_name, isAdmin: num(acc.is_admin) === 1 });
    return Response.json({ user, ...(await loadUserData(acc.id)), recoveryCode });
  } catch (e) { console.error("recovery reset failed:", e); return fail("비밀번호 재설정 실패" + " — " + dbErrorReason(e), 500); } // 앞뒤를 클라이언트가 따로 t()
}
