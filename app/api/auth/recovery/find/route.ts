import { body, fail } from "@/lib/server/auth";
import { dbErrorReason } from "@/lib/server/db";
import { findByRecoveryCode } from "@/lib/server/recovery";
import { clientIp, MIN, overLimit, tooMany } from "@/lib/server/ratelimit";

// 아이디 찾기: 복구 코드 → 아이디·유저이름
export async function POST(req: Request) {
  const b = await body<{ code?: string }>(req);
  if (!b?.code) return fail("복구 코드를 입력해 주세요.");
  try {
    if (await overLimit(`recovery:ip:${clientIp(req)}`, 10, 15 * MIN)) return tooMany(15); // 코드 대입 방지
    const acc = await findByRecoveryCode(b.code);
    if (!acc) return fail("복구 코드가 올바르지 않습니다.", 404);
    return Response.json({ username: acc.username, displayName: acc.display_name });
  } catch (e) { console.error("recovery find failed:", e); return fail("아이디 찾기 실패" + " — " + dbErrorReason(e), 500); } // 앞뒤를 클라이언트가 따로 t()
}
