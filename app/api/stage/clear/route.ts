import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { clearStage } from "@/lib/profile";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const { stage } = await request.json().catch(() => ({}));
    const stageIndex = Math.floor(Number(stage));
    if (!Number.isFinite(stageIndex)) return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
    const res = clearStage(user.id, stageIndex);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
    return NextResponse.json({ profile: res.profile, reward: res.reward });
  } catch (e) {
    console.error("stage clear failed:", e);
    return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
