import "server-only";
import type { GameResult3D } from "@/lib/game/engine3d";

// 한 판 결과 검증 — 게임은 브라우저에서 돌아가므로 결과를 완전히 믿을 수는 없다.
// 대신 서버가 기록한 실제 경과 시간을 기준으로 "물리적으로 가능한 최대치"로 잘라낸다(정상 플레이는 영향 없음).
//  · 생존 시간 ≤ 서버가 잰 경과 시간 (+ 여유 5초) — 일시정지 시간도 경과에 포함되므로 정상 기록은 항상 이 안에 든다
//  · 처치 수  ≤ 초당 25마리 (동시 적 최대 100마리, 전장 소멸 궁극기 포함해도 넉넉한 값)
//  · 챕터     ≤ 시작 챕터 + 경과 시간/보스 주기 (스테이지 보스 300초·생존 웨이브 150초보다 짧게 잡음)
//  · 골드     ≤ 처치당 15 + 챕터당 800 (일반 몹 1~4, 엘리트 24, 보스 ≈ 230+, 획득 2배 캐릭터 포함)
//  · 레벨     ≤ 위 처치·챕터로 얻을 수 있는 최대 경험치로 도달 가능한 레벨(엔진 공식: 5에서 시작, 1.35배씩)
export const KILLS_PER_SEC = 25;
const TIME_SLACK = 5;

const int = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

function maxLevelFor(xp: number): number {
  let lv = 1, need = 5, total = 0;
  while (lv < 500 && total + need <= xp) { total += need; lv++; need = Math.floor(need * 1.35); }
  return lv;
}

export interface RunInfo { elapsedSec: number; mode: "stage" | "survival" | "challenge"; startChapter: number; admin: boolean }

/** 보고된 결과를 검증 가능한 범위로 자른 값(관리자는 시간만 검사 — 보스 즉시 소환 등 테스트 기능 때문) */
export function clampRun(raw: Partial<GameResult3D> | null | undefined, info: RunInfo): { result: GameResult3D; clamped: boolean } {
  const r = raw ?? {};
  const time = int(r.time, Math.floor(info.elapsedSec) + TIME_SLACK);
  const survival = info.mode !== "stage"; // 주간 도전도 오래 생존하기 규칙
  if (info.admin) {
    const result = { time, kills: int(r.kills, 1e7), chapter: Math.max(1, int(r.chapter, 1e4)), level: Math.max(1, int(r.level, 1e4)), gold: int(r.gold, 1e9), survival };
    return { result, clamped: result.time !== int(r.time, 1e9) };
  }
  const kills = int(r.kills, KILLS_PER_SEC * time + 30);
  // 챕터는 보스를 잡아야 오른다: 스테이지 보스는 300초마다, 생존 웨이브는 150초마다 → 각각 240초·120초로 넉넉히
  // (주간 도전 '폭군'은 보스 주기 120초 → 100초로 잡음)
  const chapter = Math.max(1, int(r.chapter, survival ? 1 + Math.floor(time / (info.mode === "challenge" ? 100 : 120)) : info.startChapter + Math.floor(time / 240)));
  const gold = int(r.gold, 15 * kills + 800 * (chapter - (survival ? 1 : info.startChapter)) + 200);
  const level = Math.max(1, int(r.level, maxLevelFor(25 * kills + 300 * chapter + 50)));
  const result: GameResult3D = { time, kills, chapter, gold, level, survival };
  const clamped = result.time !== int(r.time, 1e9) || kills !== int(r.kills, 1e9) || chapter !== Math.max(1, int(r.chapter, 1e9)) || gold !== int(r.gold, 1e9) || level !== Math.max(1, int(r.level, 1e9));
  return { result, clamped };
}

/** 판 도중 이벤트의 최소 조건 — 스테이지 보스는 300초에 처음 등장, 중간보스는 40초 이후 수십 초 간격 */
export const CLEAR_MIN_SEC = 120;
export const ELITE_EVERY_SEC = 20;
