import "server-only";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Keep a single connection across dev hot-reloads.
const globalForDb = globalThis as unknown as { __gameDb?: DatabaseSync };

// Resolve a writable location for the SQLite file. Some hosts (serverless /
// read-only deploys) can't write to the project directory, so fall back to a
// temp dir. Set GAME_DB_PATH to point at a persistent volume in production.
function openDatabase(): DatabaseSync {
  const candidates = [
    process.env.GAME_DB_PATH,
    path.join(process.cwd(), "data", "game.db"),
    path.join(os.tmpdir(), "tangtang-survivors", "game.db"),
  ].filter((p): p is string => Boolean(p));

  let lastError: unknown;
  for (const file of candidates) {
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      return new DatabaseSync(file, { enableForeignKeyConstraints: true });
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("데이터베이스 파일을 열 수 없습니다.");
}

function createDb(): DatabaseSync {
  const db = openDatabase();

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 8000;

    CREATE TABLE IF NOT EXISTS users (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      username     TEXT    NOT NULL UNIQUE,
      username_ci  TEXT    NOT NULL UNIQUE,
      display_name TEXT    NOT NULL,
      pw_hash      TEXT    NOT NULL,
      created_at   INTEGER NOT NULL,
      best_score   INTEGER NOT NULL DEFAULT 0,
      best_stage   INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT    PRIMARY KEY,
      user_id    INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scores (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL,
      score      INTEGER NOT NULL,
      stage      INTEGER NOT NULL,
      kills      INTEGER NOT NULL DEFAULT 0,
      duration   INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_scores_score ON scores(score DESC);
    CREATE INDEX IF NOT EXISTS idx_users_best ON users(best_score DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  `);

  // --- migrations: add profile columns to users if missing ---
  const cols = new Set(
    db
      .prepare("PRAGMA table_info(users)")
      .all<{ name: string }>()
      .map((c) => c.name)
  );
  const addColumn = (name: string, ddl: string) => {
    if (!cols.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${ddl}`);
  };
  addColumn("gold", "gold INTEGER NOT NULL DEFAULT 0");
  addColumn("diamond", "diamond INTEGER NOT NULL DEFAULT 0");
  addColumn("characters", `characters TEXT NOT NULL DEFAULT '["rookie"]'`);
  addColumn("equipment", `equipment TEXT NOT NULL DEFAULT '[]'`);
  addColumn("loadout", `loadout TEXT NOT NULL DEFAULT '{}'`);
  addColumn("selected_char", `selected_char TEXT NOT NULL DEFAULT 'rookie'`);
  addColumn("cleared_stage", "cleared_stage INTEGER NOT NULL DEFAULT 0");
  addColumn("is_admin", "is_admin INTEGER NOT NULL DEFAULT 0");

  return db;
}

// Lazily open the database on first use so importing this module (e.g. during
// `next build` page-data collection) does not open/lock the file.
export function getDb(): DatabaseSync {
  if (!globalForDb.__gameDb) {
    globalForDb.__gameDb = createDb();
  }
  return globalForDb.__gameDb;
}

/**
 * True when an error is SQLite's "database is locked/busy". This almost always
 * means more than one server process is using data/game.db at once (e.g. two
 * `npm run dev` instances or a leftover zombie process). The fix is to run a
 * single server, not a code change.
 */
export function isLockedError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : String(e).toLowerCase();
  return msg.includes("locked") || msg.includes("busy");
}
