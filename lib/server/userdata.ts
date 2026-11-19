import "server-only";
import { q } from "./db";

const parse = (s: unknown) => { try { const o = JSON.parse(String(s ?? "")); return o && typeof o === "object" && Object.keys(o).length ? o : null; } catch { return null; } };

/** 계정의 세이브(재화·캐릭터·스테이지)와 진행(룬·생존 기록) — 없으면 null(클라이언트 기본값 사용) */
export async function loadUserData(accountId: number): Promise<{ save: unknown; progress: unknown }> {
  const rows = await q<{ save: string; progress: string }>(`SELECT save, progress FROM saves WHERE account_id = $1`, [accountId]);
  return { save: parse(rows[0]?.save), progress: parse(rows[0]?.progress) };
}
