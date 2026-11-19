import { endSession } from "@/lib/server/auth";

export async function POST() {
  try { await endSession(); } catch (e) { console.error("logout failed:", e); }
  return Response.json({ ok: true });
}
