// 게임 행동 규칙 — 클라이언트가 "무엇을 할지"(GameAction)만 보내면 서버가 이 함수로 실제 결과를 계산한다.
// 입력은 신뢰할 수 없으므로 여기서 모두 검증한다. save/progress 는 직접 바뀌며, ok 일 때만 호출자가 저장한다.
import {
  bumpQuest, opClaimSelector, opClearStage, opGachaPull, opGrantTickets, opSelect, opSensitivity, opTutorial, opUpgradeChar,
  type PullResult, type Rng, type SaveData,
} from "./save3d";
import { TUTORIAL_REWARD } from "./tutorial";
import { opClaimTier, opRunProgress, opUpgradeHeroRune, opUpgradeRune, type Progress, type RuneId, type RunReward } from "./progress3d";
import { opAttend, opClaimAll, opDailyChest, opMission, opWeeklyChest } from "./questActions";
import type { Reward } from "./quest";
import type { GameResult3D } from "./engine3d";

export type GameAction =
  | { t: "select"; id: string }
  | { t: "sens"; v: number }
  | { t: "pull"; count: 1 | 10; pay: "ticket" | "gold" }
  | { t: "claimSelector"; id: string }
  | { t: "upgradeChar"; id: string }
  | { t: "rune"; kind: "common" | "hero"; id: string }
  | { t: "claimTier"; id: string }
  | { t: "attend" }
  | { t: "mission"; id: string }
  | { t: "dailyChest"; at: number }
  | { t: "weeklyChest" }
  | { t: "claimAll"; kind: "daily" | "weekly" }
  | { t: "tutorial"; done: boolean };

/** 행동별 결과(화면 연출용) */
export interface PullActResult { results: PullResult[]; milestones: number[] }
export interface RuneActResult { success: boolean; chance: number; level: number; pityGained: number }
export interface ClaimActResult { granted: Reward; day?: number; count?: number }

export interface RuleCtx { admin: boolean; rng: Rng; now: Date }
export type RuleOut = { ok: true; result: unknown } | { ok: false; error: string };

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 64) : "");
const ok = (result: unknown = {}): RuleOut => ({ ok: true, result });
const no = (error: string): RuleOut => ({ ok: false, error });

export function applyAction(s: SaveData, p: Progress, raw: unknown, ctx: RuleCtx): RuleOut {
  if (!raw || typeof raw !== "object") return no("잘못된 요청입니다.");
  const a = raw as Record<string, unknown>;
  switch (a.t) {
    case "select": return opSelect(s, str(a.id)) ? ok() : no("보유하지 않은 영웅입니다.");
    case "sens": opSensitivity(s, Number(a.v)); return ok();
    case "pull": {
      const out = opGachaPull(s, Number(a.count), a.pay === "gold" ? "gold" : "ticket", ctx.rng, ctx.now.getTime());
      return out.ok ? ok({ results: out.results, milestones: out.milestones } satisfies PullActResult) : no(out.reason);
    }
    case "claimSelector": return opClaimSelector(s, str(a.id)) ? ok() : no("지정 선택권을 사용할 수 없습니다.");
    case "upgradeChar": return opUpgradeChar(s, str(a.id)) ? ok() : no("강화할 수 없습니다.");
    case "rune": {
      const out = a.kind === "hero" ? opUpgradeHeroRune(p, s, str(a.id), ctx.admin, ctx.rng) : opUpgradeRune(p, s, str(a.id) as RuneId, ctx.admin, ctx.rng);
      return out.ok ? ok({ success: out.success, chance: out.chance, level: out.level, pityGained: out.pityGained } satisfies RuneActResult) : no(out.reason);
    }
    case "claimTier": return opClaimTier(p, str(a.id)) ? ok() : no("받을 수 없는 보상입니다.");
    case "attend": { const o = opAttend(s, p, ctx.now); return o.ok ? ok({ granted: o.granted, day: o.day } satisfies ClaimActResult) : no(o.reason); }
    case "mission": { const o = opMission(s, p, str(a.id), ctx.now); return o.ok ? ok({ granted: o.granted } satisfies ClaimActResult) : no(o.reason); }
    case "dailyChest": { const o = opDailyChest(s, p, Number(a.at), ctx.now); return o.ok ? ok({ granted: o.granted } satisfies ClaimActResult) : no(o.reason); }
    case "weeklyChest": { const o = opWeeklyChest(s, p, ctx.now); return o.ok ? ok({ granted: o.granted } satisfies ClaimActResult) : no(o.reason); }
    case "claimAll": { const o = opClaimAll(s, p, a.kind === "weekly" ? "weekly" : "daily", ctx.now); return o.ok ? ok({ granted: o.granted, count: o.count } satisfies ClaimActResult) : no(o.reason); }
    case "tutorial": return ok({ granted: opTutorial(s, a.done === true, TUTORIAL_REWARD) } satisfies ClaimActResult);
    default: return no("알 수 없는 요청입니다.");
  }
}

// ───────── 한 판(run) 관련 — 서버 app/api/run 이 실행 ─────────

/** 판 도중 이벤트: 스테이지 보스 처치(clear) / 중간보스 처치(elite) — 50% 확률 뽑기권 3장 + 임무 기록 */
export function applyRunEvent(s: SaveData, kind: "clear" | "elite", mode: "stage" | "survival", stageId: string, rng: Rng): { granted: number } {
  const granted = opGrantTickets(s, rng);
  if (kind === "clear") { if (mode === "stage") opClearStage(s, stageId); bumpQuest(s, { clears: 1 }); }
  else bumpQuest(s, { elites: 1 });
  return { granted };
}

/**
 * 판 종료 — r 은 서버가 검증·보정한 결과.
 * 끝까지 한 판: 골드·룬 조각·생존 기록·임무 기록. 중간에 버린 판: 임무 기록만(1분 이상이면 전투 1회).
 */
export function applyRunEnd(s: SaveData, p: Progress, r: GameResult3D, abandoned: boolean, challenge = false): { gold: number; reward: Omit<RunReward, "rank"> | null } {
  if (abandoned) {
    bumpQuest(s, { runs: r.time >= 60 ? 1 : 0, kills: r.kills, playSec: r.time, survRuns: r.survival && r.time >= 60 ? 1 : 0 });
    return { gold: 0, reward: null };
  }
  s.gold += r.gold;
  bumpQuest(s, { runs: 1, kills: r.kills, playSec: r.time, survRuns: r.survival ? 1 : 0 });
  return { gold: r.gold, reward: opRunProgress(p, r, !challenge) }; // 주간 도전은 개인 생존 최고 기록에 넣지 않음
}

/** 주간 정산 — 지난주 순위 보상 지급(주당 1회). 보상 계산은 서버(api/weekly)가 순위로 한다 */
export function applyWeeklyClaim(s: SaveData, p: Progress, week: string, reward: Reward): { ok: true } | { ok: false; error: string } {
  if (s.weeklyClaimed.includes(week)) return { ok: false, error: "이미 정산받은 주입니다." };
  s.weeklyClaimed = [...s.weeklyClaimed, week].slice(-12);
  s.gold += reward.gold ?? 0; s.tickets += reward.tickets ?? 0; s.selectorTickets += reward.selector ?? 0; p.shards += reward.shards ?? 0;
  return { ok: true };
}
