// 클라이언트 → 서버 게임 행동. 재화·캐릭터·룬·보상은 서버가 계산하고, 돌려받은 최신 데이터를 캐시에 넣는다.
//  · 요청은 한 줄로 세워 순서대로 보낸다(연타·동시 요청으로 순서가 뒤바뀌지 않게).
//  · 로그인이 만료되면(401) onSessionExpired 리스너에 알리고, 서버 연결 실패는 onActionError 로 알린다(조용히 사라지지 않게).
//  · 판 결과는 전송에 실패하면 브라우저에 보관했다가 다음 로그인 때 자동으로 다시 보낸다.
//  · setLocalMode(true)(개발용 미리보기)면 서버 없이 같은 규칙(rules.ts)을 브라우저에서 실행한다.
import { activeUsername, isAdminActive, loadSave, setSaveCache, type PullResult, type SaveData } from "./save3d";
import { loadProgress, setProgressCache, type Progress, type RunReward } from "./progress3d";
import { applyAction, type ClaimActResult, type GameAction, type PullActResult, type RuneActResult } from "./rules";
import type { Reward } from "./quest";
import type { GameResult3D } from "./engine3d";
import type { Standing, WeeklyStatus } from "./weekly";
import { t } from "@/lib/i18n";
// 오류 문구(서버 문구 포함)는 한국어 원문으로 돌려주고, 표시하는 쪽에서 t() 한다(사전 lib/i18n/dict/app.ts).
// 서버 문구를 끼워 넣는 합성 문장만 여기서 {자리표시자} 로 번역해 만든다.

// ───────── 알림 ─────────
type Fn<T> = (v: T) => void;
const expiredL = new Set<Fn<void>>(), errorL = new Set<Fn<string>>();
export function onSessionExpired(f: Fn<void>) { expiredL.add(f); return () => { expiredL.delete(f); }; }
export function onActionError(f: Fn<string>) { errorL.add(f); return () => { errorL.delete(f); }; }
const expired = () => expiredL.forEach((f) => f());
const reportError = (m: string) => errorL.forEach((f) => f(m));

let localMode = false;
/** 개발용 미리보기(/uidev): 서버 대신 브라우저에서 규칙 실행 */
export function setLocalMode(on: boolean) { localMode = on; }

// ───────── 요청 줄 세우기 ─────────
let chain: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const p = chain.then(job, job);
  chain = p.catch(() => {});
  return p;
}
/** 대기 중인 요청이 모두 끝날 때까지(로그아웃 전에) */
export function settle(): Promise<void> { return chain.then(() => {}, () => {}); }

const NET_ERR = "서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.";
async function post(url: string, data: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    let json: Record<string, unknown> = {}; try { json = await r.json(); } catch { /* 빈 응답 */ }
    return { status: r.status, json };
  } catch { return { status: 0, json: {} }; }
}
const errText = (json: Record<string, unknown>, fallback: string) => (typeof json.error === "string" ? json.error : fallback);
function absorb(json: Record<string, unknown>) {
  if ("save" in json) setSaveCache(json.save);
  if ("progress" in json) setProgressCache(json.progress);
}

export type ActOut<R> = { ok: true; save: SaveData; progress: Progress; result: R } | { ok: false; error: string };

/** 게임 행동 1건 — 서버가 처리한 결과와 최신 세이브/진행 데이터 */
export function act<R = unknown>(a: GameAction): Promise<ActOut<R>> {
  return enqueue(async (): Promise<ActOut<R>> => {
    if (localMode) {
      const s = loadSave(), p = loadProgress();
      const out = applyAction(s, p, a, { admin: isAdminActive(), rng: Math.random, now: new Date() });
      if (!out.ok) return out;
      setSaveCache(s); setProgressCache(p);
      return { ok: true, save: loadSave(), progress: loadProgress(), result: out.result as R };
    }
    const { status, json } = await post("/api/action", a);
    if (status === 200) { absorb(json); return { ok: true, save: loadSave(), progress: loadProgress(), result: json.result as R }; }
    if (status === 401) { expired(); return { ok: false, error: "로그인이 만료되었습니다." }; }
    const error = status === 0 ? NET_ERR : errText(json, "처리에 실패했습니다.");
    if (status === 0 || status >= 500) reportError(error);
    return { ok: false, error };
  });
}

// ───────── 화면에서 쓰는 행동들(예전 동기 함수와 같은 모양, 이제 Promise) ─────────
export async function gachaPull(count: 1 | 10, pay: "ticket" | "gold"): Promise<{ ok: boolean; save: SaveData; results: PullResult[]; milestones: number[] }> {
  const o = await act<PullActResult>({ t: "pull", count, pay });
  return o.ok ? { ok: true, save: o.save, results: o.result.results, milestones: o.result.milestones } : { ok: false, save: loadSave(), results: [], milestones: [] };
}
const saveOf = async (a: GameAction) => { const o = await act(a); return o.ok ? o.save : loadSave(); };
export const selectCharacter = (id: string) => saveOf({ t: "select", id });
export const upgradeChar = (id: string) => saveOf({ t: "upgradeChar", id });
export const claimSelector = (id: string) => saveOf({ t: "claimSelector", id });

export type RuneUpgrade = ({ ok: true; progress: Progress; save: SaveData } & RuneActResult) | { ok: false; reason: string };
export async function upgradeRune(kind: "common" | "hero", id: string): Promise<RuneUpgrade> {
  const o = await act<RuneActResult>({ t: "rune", kind, id });
  return o.ok ? { ok: true, progress: o.progress, save: o.save, ...o.result } : { ok: false, reason: o.error };
}
export async function claimTier(id: string): Promise<Progress | null> {
  const o = await act({ t: "claimTier", id }); return o.ok ? o.progress : null;
}

export interface ClaimOutcome { ok: boolean; save: SaveData; granted: Reward; reason?: string; day: number; count: number }
async function claim(a: GameAction): Promise<ClaimOutcome> {
  const o = await act<ClaimActResult>(a);
  return o.ok
    ? { ok: true, save: o.save, granted: o.result.granted, day: o.result.day ?? 0, count: o.result.count ?? 0 }
    : { ok: false, save: loadSave(), granted: {}, reason: o.error, day: 0, count: 0 };
}
export const claimAttendance = () => claim({ t: "attend" });
export const claimMission = (id: string) => claim({ t: "mission", id });
export const claimDailyChest = (at: number) => claim({ t: "dailyChest", at });
export const claimWeeklyChest = () => claim({ t: "weeklyChest" });
export const claimAllMissions = (kind: "daily" | "weekly") => claim({ t: "claimAll", kind });
/** 훈련 종료 — done=true 면 처음 한 번 보상(뽑기권·골드), false 면 건너뜀으로 표시 */
export const finishTutorial = (done: boolean) => claim({ t: "tutorial", done });

// 마우스 감도 — 슬라이더를 움직이는 동안은 화면에만 반영하고, 멈추면 한 번 저장
let sensTimer: ReturnType<typeof setTimeout> | null = null, sensPending: number | null = null;
export function setSensitivity(v: number): SaveData {
  const s = loadSave(); s.sensitivity = Math.max(0.2, Math.min(3, v)); setSaveCache(s);
  sensPending = s.sensitivity;
  if (sensTimer) clearTimeout(sensTimer);
  sensTimer = setTimeout(flushPrefs, 600);
  return loadSave();
}
/** 미뤄 둔 설정 저장을 바로 보냄 */
export function flushPrefs(): Promise<unknown> {
  if (sensTimer) { clearTimeout(sensTimer); sensTimer = null; }
  if (sensPending == null) return Promise.resolve();
  const v = sensPending; sensPending = null;
  return act({ t: "sens", v });
}

// ───────── 주간 시즌 ─────────
/** 이번 주 내 순위 + 지난주 정산 정보(실패 시 null) */
export async function fetchWeekly(): Promise<WeeklyStatus | null> {
  if (localMode) return null;
  try {
    const r = await fetch("/api/weekly", { cache: "no-store" });
    if (r.status === 401) { expired(); return null; }
    return r.ok ? ((await r.json()) as WeeklyStatus) : null;
  } catch { return null; }
}
/** 지난주 순위 보상 받기 */
export function claimWeekly(): Promise<ActOut<{ granted: Reward; week: string; challenge: Standing | null; score: Standing | null }>> {
  return enqueue(async () => {
    const { status, json } = await post("/api/weekly", {});
    if (status === 200) { absorb(json); return { ok: true as const, save: loadSave(), progress: loadProgress(), result: json.result as { granted: Reward; week: string; challenge: Standing | null; score: Standing | null } }; }
    if (status === 401) { expired(); return { ok: false as const, error: "로그인이 만료되었습니다." }; }
    const error = status === 0 ? NET_ERR : errText(json, "정산에 실패했습니다.");
    if (status === 0 || status >= 500) reportError(error);
    return { ok: false as const, error };
  });
}

// ───────── 한 판 기록 ─────────
export interface RunStart { charId: string; mode: "stage" | "survival" | "challenge"; stageId: string }
export type RunEnd = { ok: true; save: SaveData; progress: Progress; reward: RunReward | null; gold: number } | { ok: false; error: string; pending?: boolean };

let current: Promise<string | null> | null = null; // 진행 중인 판의 서버 run id

/** 판 시작(엔진 생성 시) — 서버가 시작 시각을 기록 */
export function beginRun(info: RunStart) {
  if (localMode) { current = null; return; }
  current = enqueue(async () => {
    const { status, json } = await post("/api/run", { op: "start", ...info });
    if (status === 200 && typeof json.runId === "string") return json.runId;
    if (status === 401) expired();
    else reportError(t("{error} 이번 판은 기록되지 않습니다.", { error: t(status === 0 ? NET_ERR : errText(json, "판을 시작하지 못했습니다.")) }));
    return null;
  });
}

/** 판 도중 보스(clear)·중간보스(elite) 처치 — 서버가 확인 후 뽑기권·임무 기록 */
export function runEvent(kind: "clear" | "elite"): Promise<ActOut<{ granted: number }> | null> {
  const cur = current; if (!cur) return Promise.resolve(null);
  return enqueue(async () => {
    const runId = await cur; if (!runId) return null;
    const { status, json } = await post("/api/run", { op: "event", runId, kind });
    if (status === 200) { absorb(json); return { ok: true as const, save: loadSave(), progress: loadProgress(), result: json.result as { granted: number } }; }
    if (status === 401) expired();
    return { ok: false as const, error: errText(json, NET_ERR) };
  });
}

/** 판 종료 — abandoned=true 면 중간에 버린 판(임무 기록만). 전송 실패 시 보관 후 다음 로그인 때 재전송 */
export function endRun(r: GameResult3D, abandoned: boolean): Promise<RunEnd> {
  const cur = current; current = null;
  if (!cur) return Promise.resolve({ ok: false, error: localMode ? "미리보기" : "기록되지 않은 판입니다." });
  return enqueue(async (): Promise<RunEnd> => {
    const runId = await cur; if (!runId) return { ok: false, error: "기록되지 않은 판입니다." };
    const payload = { op: "end", runId, abandoned, result: { kills: r.kills, level: r.level, time: r.time, gold: r.gold, chapter: r.chapter } };
    const { status, json } = await post("/api/run", payload);
    if (status === 200) { absorb(json); return { ok: true, save: loadSave(), progress: loadProgress(), reward: (json.reward as RunReward | null) ?? null, gold: Number(json.gold) || 0 }; }
    if (status === 0 || status === 401 || status >= 500) {
      stash(payload);
      if (status === 401) expired();
      const error = "기록을 서버에 보내지 못했습니다 — 다음에 접속하면 자동으로 다시 보냅니다.";
      if (!abandoned) reportError(error);
      return { ok: false, error, pending: true };
    }
    return { ok: false, error: errText(json, "기록 처리에 실패했습니다.") };
  });
}

// 보내지 못한 판 결과 — 계정별로 브라우저에 보관(최대 20건, 2일 이내만 재전송: 서버도 2일 지난 판은 지운다)
type Pending = { at: number; payload: Record<string, unknown> };
const pendKey = () => { const u = activeUsername(); return u ? `pd_pending_runs:${u}` : null; };
function readPending(key: string): Pending[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writePending(key: string, list: Pending[]) {
  try { if (list.length) localStorage.setItem(key, JSON.stringify(list.slice(-20))); else localStorage.removeItem(key); } catch { /* 저장소 사용 불가 */ }
}
function stash(payload: Record<string, unknown>) {
  const key = pendKey(); if (!key) return;
  writePending(key, [...readPending(key), { at: Date.now(), payload }]);
}
/** 로그인 직후 호출 — 보관된 판 결과를 다시 보낸다. 하나라도 반영되면 true */
export function flushPendingRuns(): Promise<boolean> {
  if (localMode) return Promise.resolve(false);
  return enqueue(async () => {
    const key = pendKey(); if (!key) return false;
    const list = readPending(key).filter((x) => Date.now() - x.at < 2 * 86_400_000);
    const keep: Pending[] = []; let applied = false;
    for (const item of list) {
      const { status, json } = await post("/api/run", item.payload);
      if (status === 200) { absorb(json); applied = true; }
      else if (status === 0 || status === 401 || status >= 500) keep.push(item); // 아직 못 보냄 — 다음 기회에
      // 그 밖의 4xx(이미 처리됨 등)는 버린다
    }
    writePending(key, keep);
    return applied;
  });
}
