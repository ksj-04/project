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

const PG_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
export const DB_KIND: "postgres" | "sqlite" = PG_URL ? "postgres" : "sqlite";

// 관리자 계정 — 비밀번호는 scrypt 해시로만 보관(평문 없음)
export const ADMIN_USERNAME = "poiuy90784";
export const ADMIN_DISPLAY = "관리자";
const ADMIN_PW_HASH = "scrypt$5e60d0c7eb38a0bafc067633da9ffc39$5d713696be34004a64319bf699ae7948e9ed5dc06cbb55ee6b424fb490a20b30797a81103a020bcc21dbe6c96fe0f692eff357bb4a13e93c5c7ba1ba121db1be";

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
  // 예전 버전 게임의 테이블(구 계정) 정리
  `DROP TABLE IF EXISTS scores`,
  `DROP TABLE IF EXISTS sessions`,
  `DROP TABLE IF EXISTS users`,
];

const g = globalThis as unknown as { __gameDbReady?: Promise<Backend> };

async function init(): Promise<Backend> {
  const b = DB_KIND === "postgres" ? pgBackend() : await sqliteBackend();
  for (const s of SCHEMA(DB_KIND === "postgres")) await b.query(s);
  // 관리자 계정 보장(아이디/비밀번호가 바뀌면 덮어씀)
  const now = Date.now();
  await b.query(
    `INSERT INTO accounts (username, username_ci, display_name, display_ci, pw_hash, is_admin, created_at)
     VALUES ($1, $2, $3, $4, $5, 1, $6)
     ON CONFLICT (username_ci) DO UPDATE SET pw_hash = EXCLUDED.pw_hash, is_admin = 1`,
    [ADMIN_USERNAME, ADMIN_USERNAME.toLowerCase(), ADMIN_DISPLAY, ADMIN_DISPLAY.toLowerCase(), ADMIN_PW_HASH, now],
  );
  // 다른 계정이 관리자 권한을 갖지 않게
  await b.query(`UPDATE accounts SET is_admin = 0 WHERE username_ci <> $1 AND is_admin <> 0`, [ADMIN_USERNAME.toLowerCase()]);
  return b;
}

/** DB 쿼리(최초 호출 시 스키마·관리자 계정 준비) */
export async function q<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  if (!g.__gameDbReady) g.__gameDbReady = init().catch((e) => { g.__gameDbReady = undefined; throw e; });
  const b = await g.__gameDbReady;
  return (await b.query(text, params)) as T[];
}
/** BIGINT 는 Postgres 드라이버에서 문자열로 올 수 있어 숫자로 변환 */
export const num = (v: unknown) => Number(v ?? 0);
