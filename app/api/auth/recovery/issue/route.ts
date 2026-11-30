import { currentAccount, fail } from "@/lib/server/auth";
import { dbErrorReason } from "@/lib/server/db";
import { issueRecoveryCode } from "@/lib/server/recovery";

// 로그인한 계정의 복구 코드 (재)발급 — 이전 코드는 무효가 된다
export async function POST() {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  try { return Response.json({ recoveryCode: await issueRecoveryCode(acc.id) }); }
  catch (e) { console.error("recovery issue failed:", e); return fail("복구 코드 발급 실패" + " — " + dbErrorReason(e), 500); } // 앞뒤를 클라이언트가 따로 t()
}
