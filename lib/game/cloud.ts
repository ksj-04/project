// 서버 동기화 — 세이브/진행 데이터가 바뀌면 잠깐 모았다가(0.8초) 서버로 올린다.
// 페이지를 닫거나 숨길 때는 keepalive 로 즉시 전송해 마지막 변경도 잃지 않게 한다.
let pendingSave: unknown = undefined, pendingProgress: unknown = undefined;
let timer: ReturnType<typeof setTimeout> | null = null;
let enabled = false; // 로그인 상태에서만 전송

export function setCloudEnabled(on: boolean) { enabled = on; if (!on) { pendingSave = pendingProgress = undefined; if (timer) clearTimeout(timer); timer = null; } }

function schedule() {
  if (!enabled || typeof window === "undefined") return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flushCloud(); }, 800);
}
export function queueSave(save: unknown) { pendingSave = save; schedule(); }
export function queueProgress(progress: unknown) { pendingProgress = progress; schedule(); }

export async function flushCloud(keepalive = false): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!enabled || (pendingSave === undefined && pendingProgress === undefined)) return;
  const payload = { save: pendingSave ?? null, progress: pendingProgress ?? null };
  pendingSave = pendingProgress = undefined;
  try {
    const r = await fetch("/api/save", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), keepalive });
    if (!r.ok && r.status >= 500) { // 일시 오류: 다음 기회에 다시 보낸다
      if (pendingSave === undefined && payload.save) pendingSave = payload.save;
      if (pendingProgress === undefined && payload.progress) pendingProgress = payload.progress;
      schedule();
    }
  } catch {
    if (pendingSave === undefined && payload.save) pendingSave = payload.save;
    if (pendingProgress === undefined && payload.progress) pendingProgress = payload.progress;
    schedule();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => { void flushCloud(true); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flushCloud(true); });
}
