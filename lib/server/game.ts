import "server-only";
import { randomInt } from "node:crypto";
import { q, num } from "./db";
import type { Account } from "./auth";
import { prepareSave, type Rng, type SaveData } from "@/lib/game/save3d";
import { normalizeProgress, type Progress } from "@/lib/game/progress3d";

/** 서버 난수(crypto) — 0 이상 1 미만 */
export const serverRng: Rng = () => randomInt(0, 2 ** 47) / 2 ** 47;

const parse = (s: unknown) => { try { return JSON.parse(String(s ?? "")); } catch { return null; } };

async function loadRow(accountId: number): Promise<{ save: unknown; progress: unknown; rev: number }> {
  // 세이브 행이 없는 계정(환경변수로 만든 관리자 등)은 빈 행을 만든다
  await q(`INSERT INTO saves (account_id, save, progress, updated_at) VALUES ($1, '{}', '{}', $2) ON CONFLICT (account_id) DO NOTHING`, [accountId, Date.now()]);
  const rows = await q<{ save: string; progress: string; rev: unknown }>(`SELECT save, progress, rev FROM saves WHERE account_id = $1`, [accountId]);
  const r = rows[0];
  return { save: parse(r?.save), progress: parse(r?.progress), rev: num(r?.rev) };
}

/** 계정의 현재 세이브·진행(규칙에 맞게 정리된 사본) */
export async function readState(acc: Account): Promise<{ save: SaveData; progress: Progress }> {
  const r = await loadRow(acc.id);
  return { save: prepareSave(r.save, acc.isAdmin), progress: normalizeProgress(r.progress, acc.isAdmin) };
}

export type Mutation<R> = { ok: true; result: R } | { ok: false; error: string };
export type Mutated<R> = { ok: true; save: SaveData; progress: Progress; result: R } | { ok: false; error: string };

/**
 * 세이브·진행 데이터를 읽어 fn 으로 바꾸고 저장한다.
 * 그사이 다른 요청(다른 탭·기기)이 먼저 저장했으면 rev 가 달라 저장되지 않으므로, 최신 값으로 처음부터 다시 한다.
 * fn 이 ok:false 를 돌려주면 아무것도 저장하지 않는다.
 */
export async function mutate<R>(acc: Account, fn: (save: SaveData, progress: Progress) => Mutation<R>): Promise<Mutated<R>> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await loadRow(acc.id);
    const save = prepareSave(row.save, acc.isAdmin), progress = normalizeProgress(row.progress, acc.isAdmin);
    const out = fn(save, progress);
    if (!out.ok) return out;
    const done = await q(
      `UPDATE saves SET save = $2, progress = $3, updated_at = $4, rev = rev + 1 WHERE account_id = $1 AND rev = $5 RETURNING rev`,
      [acc.id, JSON.stringify(save), JSON.stringify(progress), Date.now(), row.rev]);
    if (done.length) return { ok: true, save, progress, result: out.result };
  }
  throw new Error("SAVE_CONFLICT");
}
