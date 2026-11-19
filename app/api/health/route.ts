import { q, num, DB_KIND, dbErrorReason } from "@/lib/server/db";

// 배포 진단용: /api/health — DB 종류·연결 여부·계정 수(개인정보는 반환하지 않음)
export async function GET() {
  try {
    const r = await q<{ n: unknown }>(`SELECT COUNT(*) AS n FROM accounts`);
    return Response.json({ ok: true, db: DB_KIND, accounts: num(r[0]?.n) });
  } catch (e) {
    console.error("health failed:", e);
    return Response.json({ ok: false, db: DB_KIND, reason: dbErrorReason(e) }, { status: 500 });
  }
}
