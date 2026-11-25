import { currentAccount, fail } from "@/lib/server/auth";
import { loadUserData } from "@/lib/server/userdata";

// 세이브/진행 데이터 읽기 전용.
// (예전의 PUT — 클라이언트가 세이브 전체를 덮어쓰던 방식 — 은 재화 조작이 가능해 없앴다.
//  변경은 모두 /api/action · /api/run 에서 서버가 계산한다.)
export async function GET() {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  return Response.json(await loadUserData(acc.id));
}
