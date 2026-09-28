import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { setLoadout } from "@/lib/profile";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const { slot, uid } = await request.json().catch(() => ({}));
    if (slot !== "weapon" && slot !== "armor" && slot !== "accessory") {
      return NextResponse.json({ error: "잘못된 슬롯입니다." }, { status: 400 });
    }
    const res = setLoadout(user.id, slot, typeof uid === "string" ? uid : null);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
    return NextResponse.json({ profile: res.profile });
  } catch (e) {
    console.error("loadout failed:", e);
    return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
