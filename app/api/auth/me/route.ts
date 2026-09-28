import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ user: null });
  return NextResponse.json({
    user: {
      username: user.username,
      displayName: user.display_name,
      bestScore: user.best_score,
      bestStage: user.best_stage,
      gamesPlayed: user.games_played,
    },
  });
}
