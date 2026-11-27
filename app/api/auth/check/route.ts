import { q } from "@/lib/server/db";
import { nameKey, reservedNickname, reservedUsername } from "@/lib/server/auth";
import { clientIp, MIN, overLimit } from "@/lib/server/ratelimit";

// 회원가입 실시간 중복 확인: /api/auth/check?u=아이디&n=유저이름
// 가입(register)과 같은 비교 키(nameKey)로 DB 의 username_ci / display_ci 를 직접 조회 — DB 에 있으면 사용 중, 없으면 사용 가능
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const u = nameKey(sp.get("u") ?? ""), n = nameKey(sp.get("n") ?? "");
  try {
    // 아이디 목록 긁어 가기 방지(입력 중 실시간 확인이라 넉넉하게)
    if (await overLimit(`check:ip:${clientIp(req)}`, 120, 10 * MIN)) return Response.json({ usernameTaken: false, nicknameTaken: false, limited: true }, { status: 429 });
    const rows = await q<{ username_ci: string; display_ci: string }>(`SELECT username_ci, display_ci FROM accounts WHERE username_ci = $1 OR display_ci = $2`, [u, n]); // 빈 문자열은 저장될 수 없는 값이라 조건이 자동으로 거짓
    return Response.json({
      usernameTaken: !!u && (reservedUsername(u) || rows.some((r) => r.username_ci === u)),
      nicknameTaken: !!n && (reservedNickname(n) || rows.some((r) => r.display_ci === n)),
    });
  } catch (e) {
    console.error("check failed:", e);
    return Response.json({ usernameTaken: false, nicknameTaken: false });
  }
}
