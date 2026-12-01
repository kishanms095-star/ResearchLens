import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const PROCESSED_DIR = path.resolve(DATA_DIR, 'processed');
export const RESULTS_DIR = path.resolve(DATA_DIR, 'results');
export const SAMPLES_DIR = path.resolve(DATA_DIR, 'samples');
export const DB_PATH = path.resolve(DATA_DIR, 'researchlens.db');

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per PDF
export const SESSION_TTL_HOURS = 24;

export const SERVER_CONFIG = {
  port: Number(process.env.PORT || 3000),
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  adminPasscode: (process.env.ADMIN_PASSCODE || '').trim(),
  googleConfigured: Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  ),
  smtpConfigured: Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  ),
};

export function ensureDirectories(): void {
  for (const dir of [DATA_DIR, UPLOADS_DIR, PROCESSED_DIR, RESULTS_DIR, SAMPLES_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function isPathInside(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}
