// Client-safe fetch helpers. Never import server-only modules here.

/**
 * Reads a Response body as JSON without throwing the cryptic
 * "Unexpected end of JSON input" when the body is empty or not JSON
 * (e.g. a 500 with no body, or an HTML error page). Returns {} for an
 * empty body so callers can fall back to a status-based message.
 */
export async function readJson(res: Response): Promise<Record<string, unknown>> {
  let text = "";
  try {
    text = await res.text();
  } catch {
    return {};
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`서버 응답을 처리하지 못했습니다. (HTTP ${res.status})`);
  }
}

/** POST JSON and return parsed data; throws Error(message) on failure. */
export async function postJson<T = Record<string, unknown>>(
  url: string,
  body: unknown
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "서버에 연결할 수 없습니다. 개발 서버(npm run dev)가 실행 중인지 확인하고 페이지를 새로고침해 주세요."
    );
  }
  const data = await readJson(res);
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : `요청에 실패했습니다. (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}
