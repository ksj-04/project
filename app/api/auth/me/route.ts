import { currentAccount, publicUser } from "@/lib/server/auth";
import { loadUserData } from "@/lib/server/userdata";

// 세션 복원: 로그인 상태면 계정 + 서버 세이브를 돌려준다
export async function GET() {
  try {
    const acc = await currentAccount();
    if (!acc) return Response.json({ user: null });
    return Response.json({ user: publicUser(acc), ...(await loadUserData(acc.id)) });
  } catch (e) {
    console.error("me failed:", e);
    return Response.json({ user: null, error: "서버에 연결할 수 없습니다." }, { status: 500 });
  }
}
