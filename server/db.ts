import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import pg from 'pg';
import {
  DB_PATH,
  SAMPLES_DIR,
  SERVER_CONFIG,
  UPLOADS_DIR,
  ensureDirectories,
  resolveStoredFilePath,
} from './config.ts';
import {
  buildPaperObjectPath,
  deletePdfFromSupabase,
  downloadPdfFromSupabase,
  isSupabaseStorageConfigured,
  uploadPdfToSupabase,
} from './supabaseStorage.ts';

const { Pool } = pg;

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface ExecuteOptions {
  returningId?: boolean;
}

export interface AppDb {
  readonly dialect: 'postgres' | 'sqlite';
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[], options?: ExecuteOptions): Promise<RunResult>;
  checkpoint(): Promise<void>;
  close(): Promise<void>;
}

let activeDb: AppDb | null = null;
let initPromise: Promise<AppDb> | null = null;

export function utcNowString(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  if (e.code === '23505' || e.code === 'SQLITE_CONSTRAINT_UNIQUE') return true;
  const msg = String(e.message || '');
  return /UNIQUE constraint failed|duplicate key value violates unique constraint/i.test(msg);
}

/**
 * Safely converts SQLite-style `?` positional parameters to PostgreSQL `$1, $2...`
 * placeholders while ignoring `?` inside single-quoted SQL string literals.
 */
function toPostgresPlaceholders(sql: string): string {
  let out = '';
  let idx = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingle && sql[i + 1] === "'") {
        out += "'";
        i++;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (ch === '?' && !inSingle) {
      idx++;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function shouldUseSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return true;
  }
}

async function initPostgresSchema(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'disabled')),
        file_search_store_name TEXT,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
        last_login_at TEXT
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(LOWER(email));

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS login_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        username TEXT,
        email TEXT NOT NULL,
        login_date TEXT,
        login_time TEXT,
        login_status TEXT NOT NULL DEFAULT 'failed',
        success INTEGER NOT NULL CHECK(success IN (0, 1)),
        ip_address TEXT,
        user_agent TEXT,
        failure_reason TEXT,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        details TEXT,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS papers (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        file_hash TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        is_sample INTEGER NOT NULL DEFAULT 0,
        sample_source_url TEXT,
        sample_license TEXT,
        extraction_status TEXT NOT NULL DEFAULT 'pending'
          CHECK(extraction_status IN ('pending', 'extracted', 'scanned_image_only', 'failed')),
        extraction_error TEXT,
        page_count INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL,
        authors TEXT,
        publication_year INTEGER,
        abstract TEXT,
        domain TEXT,
        metadata_needs_review INTEGER NOT NULL DEFAULT 0,
        file_search_doc_name TEXT,
        file_search_status TEXT NOT NULL DEFAULT 'not_indexed',
        file_search_error TEXT,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
        updated_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
        UNIQUE(user_id, file_hash)
      );

      CREATE TABLE IF NOT EXISTS paper_pages (
        id SERIAL PRIMARY KEY,
        paper_id INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
        page_number INTEGER NOT NULL,
        raw_text TEXT NOT NULL,
        cleaned_text TEXT NOT NULL,
        char_count INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        has_text INTEGER NOT NULL DEFAULT 0,
        UNIQUE(paper_id, page_number)
      );

      CREATE TABLE IF NOT EXISTS characteristics (
        id SERIAL PRIMARY KEY,
        paper_id INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
        field_key TEXT NOT NULL,
        field_label TEXT NOT NULL,
        extracted_value TEXT NOT NULL,
        supporting_evidence TEXT,
        page_number INTEGER,
        section_heading TEXT,
        extraction_method TEXT NOT NULL,
        is_inferred INTEGER NOT NULL DEFAULT 0,
        verification_status TEXT NOT NULL DEFAULT 'Needs Review'
          CHECK(verification_status IN ('Supported', 'Needs Review', 'Verified', 'Not Found')),
        confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0,
        manually_edited INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
        UNIQUE(paper_id, field_key)
      );

      CREATE TABLE IF NOT EXISTS comparisons (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        paper_ids_json TEXT NOT NULL,
        selected_fields_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        similarity_explanation TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS research_gaps (
        id SERIAL PRIMARY KEY,
        comparison_id INTEGER NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
        gap_type TEXT NOT NULL
          CHECK(gap_type IN ('explicit', 'recurring_limitation', 'inferred', 'needs_literature_review')),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        supporting_papers_json TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        requires_verification INTEGER NOT NULL DEFAULT 1,
        verified_by_user INTEGER NOT NULL DEFAULT 0,
        confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.85,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS generated_reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        comparison_id INTEGER NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        format TEXT NOT NULL CHECK(format IN ('pdf', 'csv', 'xlsx')),
        file_path TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE TABLE IF NOT EXISTS paper_files (
        paper_id INTEGER PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
        mime_type TEXT NOT NULL DEFAULT 'application/pdf',
        storage_path TEXT,
        content_blob BYTEA,
        file_size INTEGER NOT NULL,
        updated_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      );

      CREATE INDEX IF NOT EXISTS idx_papers_user ON papers(user_id);
      CREATE INDEX IF NOT EXISTS idx_paper_pages_paper ON paper_pages(paper_id, page_number);
      CREATE INDEX IF NOT EXISTS idx_characteristics_paper ON characteristics(paper_id);
      CREATE INDEX IF NOT EXISTS idx_comparisons_user ON comparisons(user_id);
      CREATE INDEX IF NOT EXISTS idx_gaps_comparison ON research_gaps(comparison_id);
      CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_logs(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_login_logs_user ON login_logs(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_login_logs_email ON login_logs(email, created_at);
    `);
  } finally {
    client.release();
  }
}

function initSqliteSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'disabled')),
      file_search_store_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      email TEXT NOT NULL,
      login_date TEXT,
      login_time TEXT,
      login_status TEXT NOT NULL DEFAULT 'failed',
      success INTEGER NOT NULL CHECK(success IN (0, 1)),
      ip_address TEXT,
      user_agent TEXT,
      failure_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS papers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      is_sample INTEGER NOT NULL DEFAULT 0,
      sample_source_url TEXT,
      sample_license TEXT,
      extraction_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(extraction_status IN ('pending', 'extracted', 'scanned_image_only', 'failed')),
      extraction_error TEXT,
      page_count INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      authors TEXT,
      publication_year INTEGER,
      abstract TEXT,
      domain TEXT,
      metadata_needs_review INTEGER NOT NULL DEFAULT 0,
      file_search_doc_name TEXT,
      file_search_status TEXT NOT NULL DEFAULT 'not_indexed',
      file_search_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, file_hash)
    );

    CREATE TABLE IF NOT EXISTS paper_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      paper_id INTEGER NOT NULL,
      page_number INTEGER NOT NULL,
      raw_text TEXT NOT NULL,
      cleaned_text TEXT NOT NULL,
      char_count INTEGER NOT NULL DEFAULT 0,
      word_count INTEGER NOT NULL DEFAULT 0,
      has_text INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE,
      UNIQUE(paper_id, page_number)
    );

    CREATE TABLE IF NOT EXISTS characteristics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      paper_id INTEGER NOT NULL,
      field_key TEXT NOT NULL,
      field_label TEXT NOT NULL,
      extracted_value TEXT NOT NULL,
      supporting_evidence TEXT,
      page_number INTEGER,
      section_heading TEXT,
      extraction_method TEXT NOT NULL,
      is_inferred INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'Needs Review'
        CHECK(verification_status IN ('Supported', 'Needs Review', 'Verified', 'Not Found')),
      confidence_score REAL NOT NULL DEFAULT 0,
      manually_edited INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE,
      UNIQUE(paper_id, field_key)
    );

    CREATE TABLE IF NOT EXISTS comparisons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      paper_ids_json TEXT NOT NULL,
      selected_fields_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      similarity_explanation TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS research_gaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comparison_id INTEGER NOT NULL,
      gap_type TEXT NOT NULL
        CHECK(gap_type IN ('explicit', 'recurring_limitation', 'inferred', 'needs_literature_review')),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      supporting_papers_json TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      requires_verification INTEGER NOT NULL DEFAULT 1,
      verified_by_user INTEGER NOT NULL DEFAULT 0,
      confidence_score REAL NOT NULL DEFAULT 0.85,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (comparison_id) REFERENCES comparisons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS generated_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      comparison_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      format TEXT NOT NULL CHECK(format IN ('pdf', 'csv', 'xlsx')),
      file_path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (comparison_id) REFERENCES comparisons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS paper_files (
      paper_id INTEGER PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      storage_path TEXT,
      content_blob BLOB,
      file_size INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_papers_user ON papers(user_id);
    CREATE INDEX IF NOT EXISTS idx_paper_pages_paper ON paper_pages(paper_id, page_number);
    CREATE INDEX IF NOT EXISTS idx_characteristics_paper ON characteristics(paper_id);
    CREATE INDEX IF NOT EXISTS idx_comparisons_user ON comparisons(user_id);
    CREATE INDEX IF NOT EXISTS idx_gaps_comparison ON research_gaps(comparison_id);
    CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_logs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  `);

  const userCols = (
    db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!userCols.includes('username')) db.exec(`ALTER TABLE users ADD COLUMN username TEXT;`);
  if (!userCols.includes('file_search_store_name')) {
    db.exec(`ALTER TABLE users ADD COLUMN file_search_store_name TEXT;`);
  }
  db.exec(`
    UPDATE users SET username = full_name WHERE username IS NULL OR trim(username) = '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(LOWER(email));
  `);

  const paperCols = (
    db.prepare(`PRAGMA table_info(papers)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!paperCols.includes('file_search_doc_name')) {
    db.exec(`ALTER TABLE papers ADD COLUMN file_search_doc_name TEXT;`);
  }
  if (!paperCols.includes('file_search_status')) {
    db.exec(`ALTER TABLE papers ADD COLUMN file_search_status TEXT NOT NULL DEFAULT 'not_indexed';`);
  }
  if (!paperCols.includes('file_search_error')) {
    db.exec(`ALTER TABLE papers ADD COLUMN file_search_error TEXT;`);
  }

  const pfCols = (
    db.prepare(`PRAGMA table_info(paper_files)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!pfCols.includes('storage_path')) {
    db.exec(`ALTER TABLE paper_files ADD COLUMN storage_path TEXT;`);
  }

  const gapCols = (
    db.prepare(`PRAGMA table_info(research_gaps)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!gapCols.includes('confidence_score')) {
    db.exec(`ALTER TABLE research_gaps ADD COLUMN confidence_score REAL NOT NULL DEFAULT 0.85;`);
  }

  const logCols = (
    db.prepare(`PRAGMA table_info(login_logs)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!logCols.includes('username')) db.exec(`ALTER TABLE login_logs ADD COLUMN username TEXT;`);
  if (!logCols.includes('login_date')) db.exec(`ALTER TABLE login_logs ADD COLUMN login_date TEXT;`);
  if (!logCols.includes('login_time')) db.exec(`ALTER TABLE login_logs ADD COLUMN login_time TEXT;`);
  if (!logCols.includes('login_status')) {
    db.exec(`ALTER TABLE login_logs ADD COLUMN login_status TEXT NOT NULL DEFAULT 'failed';`);
  }
  db.exec(`
    UPDATE login_logs
    SET
      login_date = COALESCE(login_date, substr(created_at, 1, 10)),
      login_time = COALESCE(login_time, substr(created_at, 12, 8)),
      login_status = CASE WHEN success = 1 THEN 'success' ELSE 'failed' END
    WHERE login_date IS NULL OR login_time IS NULL;
    CREATE INDEX IF NOT EXISTS idx_login_logs_user ON login_logs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_login_logs_email ON login_logs(email, created_at);
  `);
}

function backfillMissingSqlitePaperFiles(db: Database.Database): void {
  try {
    const missing = db
      .prepare(
        `SELECT p.id, p.filename, p.stored_path, p.is_sample
         FROM papers p
         LEFT JOIN paper_files pf ON pf.paper_id = p.id
         WHERE pf.paper_id IS NULL`
      )
      .all() as Array<{
      id: number;
      filename: string;
      stored_path: string;
      is_sample: number;
    }>;

    if (missing.length === 0) return;

    const upsert = db.prepare(
      `INSERT OR REPLACE INTO paper_files (paper_id, mime_type, content_blob, file_size, updated_at)
       VALUES (?, 'application/pdf', ?, ?, ?)`
    );
    const now = utcNowString();

    for (const row of missing) {
      let resolved = resolveStoredFilePath(UPLOADS_DIR, row.stored_path);
      if (!resolved && row.is_sample === 1) {
        const sampleCandidate = resolveStoredFilePath(SAMPLES_DIR, path.basename(row.filename));
        if (sampleCandidate) resolved = sampleCandidate;
      }
      if (!resolved) continue;
      const buf = fs.readFileSync(resolved);
      if (buf.byteLength > 0) {
        upsert.run(row.id, buf, buf.byteLength, now);
      }
    }
  } catch {
    // Non-fatal during startup backfill
  }
}

function createPostgresDb(connectionString: string): { db: AppDb; pool: pg.Pool } {
  const pool = new Pool({
    connectionString,
    ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });

  const db: AppDb = {
    dialect: 'postgres',
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const result = await pool.query(toPostgresPlaceholders(sql), params);
      return (result.rows[0] as T | undefined) ?? undefined;
    },
    async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const result = await pool.query(toPostgresPlaceholders(sql), params);
      return result.rows as T[];
    },
    async execute(sql: string, params: unknown[] = [], options?: ExecuteOptions): Promise<RunResult> {
      let finalSql = toPostgresPlaceholders(sql).trim();
      if (options?.returningId && !/\bRETURNING\b/i.test(finalSql)) {
        finalSql = `${finalSql.replace(/;+$/, '')} RETURNING id`;
      }
      const result = await pool.query(finalSql, params);
      const insertedId =
        options?.returningId && result.rows[0] && 'id' in result.rows[0]
          ? Number(result.rows[0].id)
          : 0;
      return {
        lastInsertRowid: insertedId,
        changes: result.rowCount ?? 0,
      };
    },
    async checkpoint(): Promise<void> {
      // PostgreSQL handles WAL durability natively
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };

  return { db, pool };
}

function createSqliteDb(): { db: AppDb; sqlite: Database.Database } {
  ensureDirectories();
  const sqlite = new Database(DB_PATH);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = FULL');
  sqlite.pragma('foreign_keys = ON');
  initSqliteSchema(sqlite);
  backfillMissingSqlitePaperFiles(sqlite);

  const db: AppDb = {
    dialect: 'sqlite',
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...params) as T | undefined;
    },
    async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async execute(sql: string, params: unknown[] = []): Promise<RunResult> {
      const info = sqlite.prepare(sql).run(...params);
      return {
        lastInsertRowid: Number(info.lastInsertRowid),
        changes: Number(info.changes),
      };
    },
    async checkpoint(): Promise<void> {
      try {
        sqlite.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // Non-fatal if another connection holds a read lock
      }
    },
    async close(): Promise<void> {
      try {
        sqlite.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // ignore
      }
      sqlite.close();
    },
  };

  return { db, sqlite };
}

export async function getDb(): Promise<AppDb> {
  if (activeDb) return activeDb;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (SERVER_CONFIG.databaseUrl) {
      const { db, pool } = createPostgresDb(SERVER_CONFIG.databaseUrl);
      await initPostgresSchema(pool);
      activeDb = db;
      console.log(
        `ResearchLens connected to PostgreSQL${isSupabaseStorageConfigured() ? ' + Supabase Storage' : ''}.`
      );
      return db;
    }

    const { db } = createSqliteDb();
    activeDb = db;
    console.log('ResearchLens running with local SQLite database.');
    return db;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function initDb(): Promise<AppDb> {
  return getDb();
}

export async function checkpointDb(): Promise<void> {
  if (!activeDb) return;
  await activeDb.checkpoint();
}

export async function closeDb(): Promise<void> {
  if (!activeDb) return;
  const db = activeDb;
  activeDb = null;
  initPromise = null;
  await db.close();
}

/**
 * Persists a paper's PDF bytes to Supabase Storage when configured (keeping the database
 * lean), falling back cleanly to the `paper_files` DB blob column if Storage isn't configured
 * or an upload error occurs.
 */
export async function savePaperFile(
  paperId: number,
  userId: number,
  pdfBuffer: Buffer
): Promise<{ storagePath: string | null }> {
  const db = await getDb();
  const now = utcNowString();
  let storagePath: string | null = null;

  if (isSupabaseStorageConfigured()) {
    const objectPath = buildPaperObjectPath(userId, paperId);
    const uploadRes = await uploadPdfToSupabase(objectPath, pdfBuffer);
    if (uploadRes.ok) {
      storagePath = uploadRes.objectPath;
    } else {
      console.warn(
        `Supabase Storage upload fallback to DB blob for paper #${paperId}: ${uploadRes.error || 'unknown error'}`
      );
    }
  }

  const blobToSave = storagePath ? null : pdfBuffer;

  await db.execute(
    `INSERT INTO paper_files (paper_id, mime_type, storage_path, content_blob, file_size, updated_at)
     VALUES (?, 'application/pdf', ?, ?, ?, ?)
     ON CONFLICT(paper_id) DO UPDATE SET
       mime_type = excluded.mime_type,
       storage_path = excluded.storage_path,
       content_blob = excluded.content_blob,
       file_size = excluded.file_size,
       updated_at = excluded.updated_at`,
    [paperId, storagePath, blobToSave, pdfBuffer.byteLength, now]
  );

  return { storagePath };
}

export async function getPaperFile(paperId: number): Promise<Buffer | null> {
  const db = await getDb();
  const row = await db.queryOne<{
    storage_path: string | null;
    content_blob: Buffer | Uint8Array | null;
  }>(`SELECT storage_path, content_blob FROM paper_files WHERE paper_id = ?`, [paperId]);

  if (!row) return null;

  if (row.storage_path && isSupabaseStorageConfigured()) {
    const remoteBuf = await downloadPdfFromSupabase(row.storage_path);
    if (remoteBuf && remoteBuf.byteLength > 0) {
      return remoteBuf;
    }
  }

  if (row.content_blob) {
    const buf = Buffer.from(row.content_blob);
    if (buf.byteLength > 0) return buf;
  }

  return null;
}

export async function deletePaperFile(paperId: number): Promise<void> {
  const db = await getDb();
  const row = await db.queryOne<{ storage_path: string | null }>(
    `SELECT storage_path FROM paper_files WHERE paper_id = ?`,
    [paperId]
  );
  if (row?.storage_path && isSupabaseStorageConfigured()) {
    await deletePdfFromSupabase(row.storage_path);
  }
}

export async function logActivity(
  userId: number,
  action: string,
  entityType: string,
  entityId: number | null,
  details?: string
): Promise<void> {
  try {
    const db = await getDb();
    await db.execute(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, action, entityType, entityId, details || null, utcNowString()]
    );
  } catch {
    // Non-fatal audit logging failure
  }
}
