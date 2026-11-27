import { randomBytes } from "node:crypto";
import { q, num, NOT_ADMIN } from "@/lib/server/db";
import { body, currentAccount, fail, type Account } from "@/lib/server/auth";
import { mutate, readState, serverRng } from "@/lib/server/game";
import { clampRun, CLEAR_MIN_SEC, ELITE_EVERY_SEC } from "@/lib/server/runs";
import { applyRunEnd, applyRunEvent } from "@/lib/game/rules";
import { CHARACTERS, STAGES, getCharacter } from "@/lib/game/content3d";
import type { GameResult3D } from "@/lib/game/engine3d";
import type { RunReward } from "@/lib/game/progress3d";
import { challengeFor } from "@/lib/game/weekly";
import { currentWeek, standing } from "@/lib/server/weekly";

// 한 판의 기록 — 시작(start) · 도중 이벤트(event) · 종료(end)
//  · start: 서버가 시작 시각을 기록하고 run id 발급. 보유하지 않은 영웅·잠긴 스테이지는 거부.
//           이전에 열려 있던 판은 "superseded"로 닫는다(그 판은 닫힌 시각까지의 시간만 인정 → 여러 판 동시 진행으로 보상 불리기 불가).
//  · event: 스테이지 보스 처치(clear, 판당 1회·120초 이후) / 중간보스 처치(elite, 20초당 1회까지)
//  · end:   결과를 경과 시간 기준으로 검증·보정 → 점수·골드·룬 조각·임무 기록을 서버가 계산, 랭킹 등록(판당 1회)
type RunRow = { id: string; mode: string; stage_id: string; char_id: string; start_chapter: unknown; started_at: unknown; closed_at: unknown; clears: unknown; elites: unknown };
const DAY = 86_400_000;

export async function POST(req: Request) {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  const b = await body<Record<string, unknown>>(req); if (!b) return fail("잘못된 요청입니다.");
  try {
    if (b.op === "start") return await start(acc, b);
    if (b.op === "event") return await event(acc, b);
    if (b.op === "end") return await end(acc, b);
    return fail("잘못된 요청입니다.");
  } catch (e) {
    console.error("run failed:", e);
    return fail("기록 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
}

async function start(acc: Account, b: Record<string, unknown>) {
  const mode = b.mode === "survival" ? "survival" : b.mode === "challenge" ? "challenge" : "stage";
  const charId = String(b.charId ?? "");
  if (!CHARACTERS.some((c) => c.id === charId)) return fail("알 수 없는 영웅입니다.");
  let stageId = "survival", startChapter = 1;
  if (mode === "challenge") {
    // 주간 도전: 이번 주 지정 영웅만(보유하지 않아도 대여). stage_id 에 주간 키를 기록
    const week = currentWeek();
    if (challengeFor(week).heroId !== charId) return fail("이번 주 시련의 지정 영웅이 아닙니다. 화면을 새로 고쳐 주세요.", 409);
    stageId = week;
  } else {
    const { save } = await readState(acc);
    if (!save.owned.includes(charId)) return fail("보유하지 않은 영웅입니다.", 403);
    if (mode === "stage") {
      const i = STAGES.findIndex((s) => s.id === b.stageId);
      if (i < 0) return fail("알 수 없는 스테이지입니다.");
      if (i > 0 && !save.clearedStages.includes(STAGES[i - 1].id)) return fail("잠긴 스테이지입니다.", 403);
      stageId = STAGES[i].id; startChapter = STAGES[i].startChapter;
    }
  }
  const now = Date.now(), id = randomBytes(16).toString("hex");
  await q(`UPDATE run_sessions SET state = 'superseded', closed_at = $2 WHERE account_id = $1 AND state = 'open'`, [acc.id, now]);
  await q(`DELETE FROM run_sessions WHERE account_id = $1 AND started_at < $2`, [acc.id, now - 2 * DAY]); // 오래된 기록 청소
  await q(`INSERT INTO run_sessions (id, account_id, char_id, mode, stage_id, start_chapter, started_at, state) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')`,
    [id, acc.id, charId, mode, stageId, startChapter, now]);
  return Response.json({ runId: id });
}

async function event(acc: Account, b: Record<string, unknown>) {
  const kind = b.kind === "clear" ? "clear" : b.kind === "elite" ? "elite" : null;
  if (!kind) return fail("잘못된 요청입니다.");
  const rows = await q<RunRow>(`SELECT * FROM run_sessions WHERE id = $1 AND account_id = $2 AND state = 'open'`, [String(b.runId ?? ""), acc.id]);
  const run = rows[0]; if (!run) return fail("진행 중인 판이 아닙니다.", 409);
  const elapsed = (Date.now() - num(run.started_at)) / 1000;
  // 조건을 만족할 때만 카운터를 올린다(동시에 두 번 와도 한 번만 통과하도록 WHERE 로 원자적 처리)
  const claimed = kind === "clear"
    ? (acc.isAdmin || elapsed >= CLEAR_MIN_SEC) && (await q(`UPDATE run_sessions SET clears = clears + 1 WHERE id = $1 AND clears = 0 RETURNING id`, [run.id])).length > 0
    : (await q(`UPDATE run_sessions SET elites = elites + 1 WHERE id = $1 AND elites < $2 RETURNING id`, [run.id, acc.isAdmin ? 1e6 : Math.floor(elapsed / ELITE_EVERY_SEC) + 1])).length > 0;
  if (!claimed) return fail("인정되지 않는 기록입니다.", 409);
  const mode = run.mode === "stage" ? "stage" : "survival"; // 주간 도전은 생존 규칙(스테이지 클리어 없음)
  const out = await mutate(acc, (save) => ({ ok: true, result: applyRunEvent(save, kind, mode, run.stage_id, serverRng) }));
  if (!out.ok) return fail(out.error, 409);
  return Response.json({ save: out.save, progress: out.progress, result: out.result });
}

async function end(acc: Account, b: Record<string, unknown>) {
  const abandoned = b.abandoned === true;
  // 판당 한 번만 — 상태를 먼저 ended 로 바꿔 선점(중복 요청은 여기서 걸러짐)
  const rows = await q<RunRow>(
    `UPDATE run_sessions SET state = 'ended' WHERE id = $1 AND account_id = $2 AND state IN ('open', 'superseded') RETURNING *`,
    [String(b.runId ?? ""), acc.id]);
  const run = rows[0]; if (!run) return fail("이미 처리됐거나 알 수 없는 기록입니다.", 409);
  const startedAt = num(run.started_at), closedAt = run.closed_at == null ? null : num(run.closed_at);
  try {
    const elapsedSec = ((closedAt ?? Date.now()) - startedAt) / 1000;
    const mode = run.mode === "survival" ? "survival" : run.mode === "challenge" ? "challenge" : "stage";
    const { result, clamped } = clampRun(b.result as Partial<GameResult3D>, { elapsedSec, mode, startChapter: num(run.start_chapter), admin: acc.isAdmin });
    if (clamped) console.warn(`[run] 결과 보정 account=${acc.id} run=${run.id} elapsed=${Math.round(elapsedSec)}s`, b.result, "→", result);

    const challenge = mode === "challenge", week = challenge ? run.stage_id : null;
    // 주간 도전 신기록 판정용 — 이번 판 기록 전, 그 주 내 최고 기록
    const prevBest = challenge && !abandoned && !acc.isAdmin ? (await standing(acc.id, "challenge", week!))?.best ?? 0 : 0;
    const out = await mutate(acc, (save, progress) => ({ ok: true, result: applyRunEnd(save, progress, result, abandoned, challenge) }));
    if (!out.ok) throw new Error(out.error);
    const { gold } = out.result;
    let reward: RunReward | null = null;
    if (out.result.reward && acc.isAdmin) {
      // 관리자(테스트 계정)는 랭킹·기록에 남기지 않는다 — 보상 화면만 보여 줌
      reward = { ...out.result.reward, rank: null, ...(challenge ? { newBestSurvival: false, bestSurvival: result.time } : {}) };
    } else if (out.result.reward) {
      await q(`INSERT INTO runs (account_id, display_name, char_id, char_name, mode, score, time, kills, level, chapter, at, week) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [acc.id, acc.displayName, run.char_id, getCharacter(run.char_id).name, mode, out.result.reward.score, result.time, result.kills, result.level, result.chapter, Date.now(), week]);
      if (challenge) {
        // 주간 도전: 순위·신기록은 그 주 도전 보드 기준
        const st = await standing(acc.id, "challenge", week!);
        reward = { ...out.result.reward, rank: st?.rank ?? null, newBestSurvival: result.time > prevBest, bestSurvival: Math.max(prevBest, result.time) };
      } else {
        reward = { ...out.result.reward, rank: await rankOf(acc.id, mode === "survival" ? "time" : "score", mode === "survival") };
      }
    }
    return Response.json({ save: out.save, progress: out.progress, gold, reward });
  } catch (e) {
    // 보상 처리에 실패하면 판을 되돌려 다시 보낼 수 있게
    await q(`UPDATE run_sessions SET state = $2 WHERE id = $1`, [run.id, closedAt == null ? "open" : "superseded"]).catch(() => {});
    throw e;
  }
}

/** 전체 보드에서 내 최고 기록의 순위(나보다 최고 기록이 높은 계정 수 + 1) — 주간 도전 기록·관리자 기록은 제외 */
async function rankOf(accountId: number, col: "score" | "time", survivalOnly: boolean): Promise<number | null> {
  const where = `${survivalOnly ? `WHERE mode = 'survival'` : `WHERE mode <> 'challenge'`} AND ${NOT_ADMIN}`;
  const mine = await q<{ m: unknown }>(`SELECT MAX(${col}) AS m FROM runs WHERE account_id = $1 ${survivalOnly ? "AND mode = 'survival'" : "AND mode <> 'challenge'"}`, [accountId]);
  if (mine[0]?.m == null) return null;
  const best = num(mine[0].m);
  const better = await q<{ c: unknown }>(`SELECT COUNT(*) AS c FROM (SELECT account_id, MAX(${col}) AS m FROM runs ${where} GROUP BY account_id) t WHERE t.m > $1`, [best]);
  return num(better[0]?.c) + 1;
}
