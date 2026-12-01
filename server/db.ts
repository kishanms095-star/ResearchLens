import Database from 'better-sqlite3';
import { DB_PATH, ensureDirectories } from './config.ts';

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  ensureDirectories();
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  dbInstance = db;
  return db;
}

export function initSchema(db: Database.Database): void {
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

    CREATE INDEX IF NOT EXISTS idx_papers_user ON papers(user_id);
    CREATE INDEX IF NOT EXISTS idx_paper_pages_paper ON paper_pages(paper_id, page_number);
    CREATE INDEX IF NOT EXISTS idx_characteristics_paper ON characteristics(paper_id);
    CREATE INDEX IF NOT EXISTS idx_comparisons_user ON comparisons(user_id);
    CREATE INDEX IF NOT EXISTS idx_gaps_comparison ON research_gaps(comparison_id);
    CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_logs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  `);

  // Safe non-destructive migrations for existing databases
  const userCols = (
    db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!userCols.includes('username')) {
    db.exec(`ALTER TABLE users ADD COLUMN username TEXT;`);
  }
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

  const gapCols = (
    db.prepare(`PRAGMA table_info(research_gaps)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!gapCols.includes('confidence_score')) {
    db.exec(`ALTER TABLE research_gaps ADD COLUMN confidence_score REAL NOT NULL DEFAULT 0.85;`);
  }

  const logCols = (
    db.prepare(`PRAGMA table_info(login_logs)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!logCols.includes('username')) {
    db.exec(`ALTER TABLE login_logs ADD COLUMN username TEXT;`);
  }
  if (!logCols.includes('login_date')) {
    db.exec(`ALTER TABLE login_logs ADD COLUMN login_date TEXT;`);
  }
  if (!logCols.includes('login_time')) {
    db.exec(`ALTER TABLE login_logs ADD COLUMN login_time TEXT;`);
  }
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

export function logActivity(
  userId: number,
  action: string,
  entityType: string,
  entityId: number | null,
  details?: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)`
  ).run(userId, action, entityType, entityId, details || null);
}
