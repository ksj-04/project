import { q } from "@/lib/server/db";
import { body, currentAccount, fail } from "@/lib/server/auth";
import { loadUserData } from "@/lib/server/userdata";

const MAX = 64 * 1024; // 세이브 1건 최대 64KB

export async function GET() {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  return Response.json(await loadUserData(acc.id));
}

// 클라이언트가 바뀐 세이브/진행 데이터를 올린다(마지막 저장이 우선)
export async function PUT(req: Request) {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  const b = await body<{ save?: unknown; progress?: unknown }>(req); if (!b) return fail("잘못된 요청입니다.");
  const save = b.save != null ? JSON.stringify(b.save) : null, progress = b.progress != null ? JSON.stringify(b.progress) : null;
  if ((save?.length ?? 0) > MAX || (progress?.length ?? 0) > MAX) return fail("저장 데이터가 너무 큽니다.", 413);
  if (save == null && progress == null) return Response.json({ ok: true });
  try {
    await q(
      // CAST(.. AS TEXT): Postgres 가 null 파라미터의 타입을 추론할 수 있게(SQLite 도 같은 문법 지원)
      `INSERT INTO saves (account_id, save, progress, updated_at) VALUES ($1, COALESCE(CAST($2 AS TEXT), '{}'), COALESCE(CAST($3 AS TEXT), '{}'), $4)
       ON CONFLICT (account_id) DO UPDATE SET save = COALESCE(CAST($2 AS TEXT), saves.save), progress = COALESCE(CAST($3 AS TEXT), saves.progress), updated_at = $4`,
      [acc.id, save, progress, Date.now()]);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("save failed:", e);
    return fail("저장에 실패했습니다.", 500);
  }
}
