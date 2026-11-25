import { body, currentAccount, fail } from "@/lib/server/auth";
import { mutate, serverRng } from "@/lib/server/game";
import { applyAction } from "@/lib/game/rules";

// 게임 행동(뽑기·강화·룬 각인·보상 수령·영웅 선택 등) — 클라이언트는 "무엇을 할지"만 보내고,
// 결과(난수·재화 차감·지급)는 서버가 계산해 저장한 뒤 최신 세이브/진행 데이터와 함께 돌려준다.
export async function POST(req: Request) {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  const a = await body<unknown>(req); if (!a) return fail("잘못된 요청입니다.");
  try {
    const out = await mutate(acc, (save, progress) => {
      const r = applyAction(save, progress, a, { admin: acc.isAdmin, rng: serverRng, now: new Date() });
      return r.ok ? { ok: true, result: r.result } : r;
    });
    if (!out.ok) return fail(out.error, 409);
    return Response.json({ save: out.save, progress: out.progress, result: out.result });
  } catch (e) {
    console.error("action failed:", e);
    return fail("처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
}
