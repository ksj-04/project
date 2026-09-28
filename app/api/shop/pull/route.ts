import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { pull } from "@/lib/profile";
import { PULL_MULTI_COUNT } from "@/lib/game/meta";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const { count } = await request.json().catch(() => ({}));
    const c = count === PULL_MULTI_COUNT ? PULL_MULTI_COUNT : 1;
    const res = pull(user.id, c);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
    return NextResponse.json({ profile: res.profile, results: res.results });
  } catch (e) {
    console.error("pull failed:", e);
    return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
