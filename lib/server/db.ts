import "server-only";
import { neon } from "@neondatabase/serverless";

// ---------------------------------------------------------------------------
// 계정·세이브 데이터베이스
// - DATABASE_URL(또는 Vercel Neon 연동이 만드는 POSTGRES_URL)이 있으면 Neon Postgres
// - 없으면 로컬 개발용 SQLite(data/game.db) — 같은 SQL을 그대로 사용
// SQL 은 두 DB 공통 문법만 쓴다: $1 자리표시자, ON CONFLICT ... DO UPDATE, RETURNING.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
interface Backend { query(text: string, params?: unknown[]): Promise<Row[]>; }

/**
 * Postgres 연결 주소 찾기 — Vercel Neon 연동은 접두어 설정에 따라 변수 이름이 달라진다
 * (DATABASE_URL / POSTGRES_URL / STORAGE_URL / NEON_DATABASE_URL …). 이름 대신 값(postgres://)으로 찾는다.
 * 풀링 주소를 우선하고, 없으면 UNPOOLED/NON_POOLING 주소도 사용.
 */
function findPgUrl(): string {
  const env = process.env;
  const direct = env.DATABASE_URL || env.POSTGRES_URL || env.NEON_DATABASE_URL;
  if (direct) return direct;
  const all = Object.entries(env).filter(([, v]) => typeof v === "string" && /^postgres(ql)?:\/\//i.test(v)) as [string, string][];
  return (all.find(([k]) => !/UNPOOLED|NON_POOLING/i.test(k)) ?? all[0])?.[1] ?? "";
}
const PG_URL = findPgUrl();
export const DB_KIND: "postgres" | "sqlite" = PG_URL ? "postgres" : "sqlite";
const ON_VERCEL = !!process.env.VERCEL;

/** 오류를 이용자에게 보여줄 수 있는 원인 문구로(접속 주소·비밀번호는 노출하지 않음) */
export function dbErrorReason(e: unknown): string {
  const m = (e instanceof Error ? e.message : String(e)).replace(/postgres(ql)?:\/\/\S+/gi, "[DB URL]"); // 이용자 화면의 오류 원문에 섞여 나오므로 언어 중립 표기
  if (m.includes("DB_NOT_CONFIGURED")) return "서버에 DB 연결 정보가 없습니다(Vercel 환경변수 DATABASE_URL 확인 후 재배포).";
  if (/password authentication|authentication failed/i.test(m)) return "DB 비밀번호 인증에 실패했습니다(연결 정보가 바뀌었다면 재배포).";
  if (/ENOTFOUND|getaddrinfo|fetch failed|ECONNREFUSED|timeout/i.test(m)) return "DB 서버에 접속하지 못했습니다(Neon 프로젝트가 일시정지/삭제되었는지 확인).";
  // 클라이언트(lib/game/auth3d serverError)가 "DB 오류: {detail}" 키로 번역한다(detail 은 DB 원문 그대로)
  return "DB 오류: {detail}".replace("{detail}", () => m.slice(0, 160));
}

// 관리자 계정 — 소스에 두지 않고 환경변수로만 받는다(저장소가 공개돼도 해시가 새지 않게).
//   ADMIN_USERNAME       관리자 아이디
//   ADMIN_PASSWORD_HASH  `node tools/hash-password.mjs <비밀번호>` 로 만든 scrypt 해시
// 둘 다 없으면 관리자 계정을 새로 만들거나 바꾸지 않는다(DB 에 이미 있는 계정은 그대로).
export const ADMIN_USERNAME = (process.env.ADMIN_USERNAME ?? "").trim();
export const ADMIN_DISPLAY = "관리자";
const ADMIN_PW_HASH = (process.env.ADMIN_PASSWORD_HASH ?? "").trim();

function pgBackend(): Backend {
  const sql = neon(PG_URL);
  return { query: async (text, params = []) => (await sql.query(text, params)) as Row[] };
}

async function sqliteBackend(): Promise<Backend> {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdirSync } = await import("node:fs");
  const path = await import("node:path");
  const file = process.env.GAME_DB_PATH || path.join(process.cwd(), "data", "game.db");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 8000; PRAGMA foreign_keys = ON;");
  return {
    query: async (text, params = []) => {
      const q = text.replace(/\$(\d+)/g, "?$1"); // $1 → ?1 (SQLite 번호 자리표시자)
      const st = db.prepare(q);
      const args = params.map((v) => (typeof v === "boolean" ? (v ? 1 : 0) : v)) as (string | number | null)[];
      if (/^\s*(select|with)|returning/i.test(q)) return st.all(...args) as Row[];
      st.run(...args); return [];
    },
  };
}

const SCHEMA = (pg: boolean) => [
  `CREATE TABLE IF NOT EXISTS accounts (
    id ${pg ? "BIGSERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT"},
    username TEXT NOT NULL,
    username_ci TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    display_ci TEXT NOT NULL UNIQUE,
    pw_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS saves (
    account_id BIGINT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    save TEXT NOT NULL DEFAULT '{}',
    progress TEXT NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS runs (
    id ${pg ? "BIGSERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT"},
    account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    char_id TEXT NOT NULL,
    char_name TEXT NOT NULL,
    mode TEXT NOT NULL,
    score BIGINT NOT NULL,
    time BIGINT NOT NULL,
    kills BIGINT NOT NULL,
    level BIGINT NOT NULL,
    chapter BIGINT NOT NULL,
    at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_runs_account ON runs(account_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_exp ON auth_sessions(expires_at)`,
  // 진행 중인 판 — 시작 시각을 서버가 기록해 결과(생존 시간·처치 수)를 검증한다
  //   state: open(진행 중) / superseded(새 판 시작으로 닫힘, closed_at 까지만 인정) / ended(결과 처리 완료)
  `CREATE TABLE IF NOT EXISTS run_sessions (
    id TEXT PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    char_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    stage_id TEXT NOT NULL,
    start_chapter BIGINT NOT NULL,
    started_at BIGINT NOT NULL,
    closed_at BIGINT,
    state TEXT NOT NULL,
    clears BIGINT NOT NULL DEFAULT 0,
    elites BIGINT NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_run_sessions_account ON run_sessions(account_id)`,
  // 요청 횟수 제한(고정 구간 카운터) — 서버리스라 메모리 대신 DB 에 센다
  `CREATE TABLE IF NOT EXISTS rate_limits (
    k TEXT PRIMARY KEY,
    win BIGINT NOT NULL,
    n BIGINT NOT NULL,
    exp BIGINT NOT NULL
  )`,
  // 예전 버전 게임의 테이블(구 계정) 정리
  `DROP TABLE IF EXISTS scores`,
  `DROP TABLE IF EXISTS sessions`,
  `DROP TABLE IF EXISTS users`,
];

// 스키마 버전 — 마이그레이션을 추가하면 올린다(개발 서버 핫리로드 시에도 다시 준비되도록 캐시 키에 포함)
const SCHEMA_VERSION = 5;
const g = globalThis as unknown as { __gameDbReady?: Promise<Backend>; __gameDbVer?: number };

async function init(): Promise<Backend> {
  // Vercel 에서는 파일 DB 를 쓸 수 없다 — 연결 정보가 없으면 원인을 분명히 알린다
  if (DB_KIND === "sqlite" && ON_VERCEL) throw new Error("DB_NOT_CONFIGURED");
  const b = DB_KIND === "postgres" ? pgBackend() : await sqliteBackend();
  for (const s of SCHEMA(DB_KIND === "postgres")) await b.query(s);
  // 마이그레이션: 계정 복구 코드 해시(이미 있으면 무시)
  try { await b.query(`ALTER TABLE accounts ADD COLUMN recovery_hash TEXT`); } catch { /* 이미 있음 */ }
  await b.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_recovery ON accounts(recovery_hash)`);
  // 마이그레이션: 세이브 버전(동시에 두 곳에서 바꿀 때 서로 덮어쓰지 않게)
  try { await b.query(`ALTER TABLE saves ADD COLUMN rev BIGINT NOT NULL DEFAULT 0`); } catch { /* 이미 있음 */ }
  // 마이그레이션: 주간 도전 기록의 주간 키(일반 기록은 NULL) + 주간 랭킹 조회용 색인
  try { await b.query(`ALTER TABLE runs ADD COLUMN week TEXT`); } catch { /* 이미 있음 */ }
  await b.query(`CREATE INDEX IF NOT EXISTS idx_runs_week ON runs(mode, week)`);
  await b.query(`CREATE INDEX IF NOT EXISTS idx_runs_at ON runs(at)`);
  // 관리자 계정 보장(환경변수가 있을 때만 — 아이디/비밀번호가 바뀌면 덮어씀)
  if (ADMIN_USERNAME && ADMIN_PW_HASH.startsWith("scrypt$")) {
    const now = Date.now(), uci = ADMIN_USERNAME.toLowerCase();
    // 관리자 아이디가 바뀐 경우: 예전 관리자 계정이 쥐고 있던 "관리자" 유저이름을 비워 준다(유저이름 중복 방지)
    await b.query(`UPDATE accounts SET display_name = 'old_admin_' || id, display_ci = 'old_admin_' || id WHERE display_ci = $1 AND username_ci <> $2`, [ADMIN_DISPLAY.toLowerCase(), uci]);
    await b.query(
      `INSERT INTO accounts (username, username_ci, display_name, display_ci, pw_hash, is_admin, created_at)
       VALUES ($1, $2, $3, $4, $5, 1, $6)
       ON CONFLICT (username_ci) DO UPDATE SET pw_hash = EXCLUDED.pw_hash, is_admin = 1`,
      [ADMIN_USERNAME, uci, ADMIN_DISPLAY, ADMIN_DISPLAY.toLowerCase(), ADMIN_PW_HASH, now],
    );
    // 다른 계정이 관리자 권한을 갖지 않게
    await b.query(`UPDATE accounts SET is_admin = 0 WHERE username_ci <> $1 AND is_admin <> 0`, [uci]);
  } else if (ADMIN_USERNAME || ADMIN_PW_HASH) {
    console.warn("[db] ADMIN_USERNAME / ADMIN_PASSWORD_HASH 중 하나가 없거나 형식이 잘못돼 관리자 계정을 갱신하지 않았습니다.");
  }
  // 관리자(테스트 계정) 기록은 랭킹에 남기지 않는다 — 예전에 저장된 기록 정리(새 판은 /api/run 에서 아예 저장하지 않음)
  await b.query(`DELETE FROM runs WHERE account_id IN (SELECT id FROM accounts WHERE is_admin <> 0)`);
  return b;
}

/** DB 쿼리(최초 호출 시 스키마·관리자 계정 준비) */
export async function q<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  if (!g.__gameDbReady || g.__gameDbVer !== SCHEMA_VERSION) {
    g.__gameDbVer = SCHEMA_VERSION;
    g.__gameDbReady = init().catch((e) => { g.__gameDbReady = undefined; throw e; });
  }
  const b = await g.__gameDbReady;
  return (await b.query(text, params)) as T[];
}
/** runs 조회 조건 — 관리자 계정의 기록 제외(예전에 남은 관리자 기록도 랭킹·순위에 나오지 않게) */
export const NOT_ADMIN = `account_id NOT IN (SELECT id FROM accounts WHERE is_admin <> 0)`;
/** BIGINT 는 Postgres 드라이버에서 문자열로 올 수 있어 숫자로 변환 */
export const num = (v: unknown) => Number(v ?? 0);
