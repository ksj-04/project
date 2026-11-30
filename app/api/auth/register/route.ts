import { q, num, dbErrorReason } from "@/lib/server/db";
import { issueRecoveryCode } from "@/lib/server/recovery";
import { body, fail, hashPassword, nameKey, publicUser, reservedNickname, reservedUsername, startSession, validateNickname, validatePassword, validateUsername } from "@/lib/server/auth";
import { clientIp, MIN, overLimit, tooMany } from "@/lib/server/ratelimit";

// 회원가입 → 계정 생성 + 빈 세이브 + 로그인 세션
export async function POST(req: Request) {
  const b = await body<{ username?: string; password?: string; displayName?: string }>(req);
  if (!b) return fail("잘못된 요청입니다.");
  // 저장·비교 모두 NFC 로(중복 확인 /api/auth/check 와 같은 키 — 화면에서 '사용 가능'이면 여기서도 통과)
  const username = (b.username ?? "").normalize("NFC").trim(), password = b.password ?? "";
  const nick = ((b.displayName ?? "").normalize("NFC").trim() || username).slice(0, 16);
  const err = validateUsername(username) ?? validatePassword(password) ?? validateNickname(nick);
  if (err) return fail(err);
  if (reservedUsername(username)) return fail("사용할 수 없는 아이디입니다.");
  if (reservedNickname(nick)) return fail("사용할 수 없는 유저이름입니다.");
  const uci = nameKey(username), nci = nameKey(nick);
  try {
    if (await overLimit(`register:ip:${clientIp(req)}`, 5, 60 * MIN)) return tooMany(60); // 계정 대량 생성 방지
    const dup = await q<{ username_ci: string; display_ci: string }>(`SELECT username_ci, display_ci FROM accounts WHERE username_ci = $1 OR display_ci = $2`, [uci, nci]);
    if (dup.some((d) => d.username_ci === uci)) return fail("이미 사용 중인 아이디입니다.", 409);
    if (dup.some((d) => d.display_ci === nci)) return fail("이미 사용 중인 유저이름입니다.", 409);
    const now = Date.now();
    const rows = await q<{ id: unknown }>(
      `INSERT INTO accounts (username, username_ci, display_name, display_ci, pw_hash, is_admin, created_at) VALUES ($1, $2, $3, $4, $5, 0, $6) RETURNING id`,
      [username, uci, nick, nci, await hashPassword(password), now]);
    const id = num(rows[0]?.id);
    await q(`INSERT INTO saves (account_id, save, progress, updated_at) VALUES ($1, '{}', '{}', $2)`, [id, now]);
    const recoveryCode = await issueRecoveryCode(id); // 가입 직후 한 번만 보여주는 복구 코드
    await startSession(id);
    return Response.json({ user: publicUser({ id, username, displayName: nick, isAdmin: false }), save: null, progress: null, recoveryCode });
  } catch (e) {
    const msg = String(e);
    // 확인과 저장 사이에 다른 사람이 먼저 가져간 경우(DB UNIQUE 제약) — 어느 쪽이 겹쳤는지 알려 준다
    if (/unique|duplicate/i.test(msg)) return fail(/display_ci/i.test(msg) ? "이미 사용 중인 유저이름입니다." : /username_ci/i.test(msg) ? "이미 사용 중인 아이디입니다." : "이미 사용 중인 아이디 또는 유저이름입니다.", 409);
    console.error("register failed:", e);
    // 「무엇 — 원인」 형식: 클라이언트(lib/game/auth3d serverError)가 앞뒤를 따로 t() 한다
    return fail("회원가입에 실패했습니다" + " — " + dbErrorReason(e), 500);
  }
}
