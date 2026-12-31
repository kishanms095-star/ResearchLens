import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import { SERVER_CONFIG, SESSION_TTL_HOURS } from './config.ts';
import { getDb, logActivity, utcNowString } from './db.ts';

const BCRYPT_ROUNDS = 12;

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
  created_at: string;
  last_login_at: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;

  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    return bcrypt.compareSync(password, storedHash);
  }

  // Backward-compatible verification for pre-existing scrypt password hashes
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function needsPasswordRehash(storedHash: string): boolean {
  return !(
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$') ||
    storedHash.startsWith('$2y$')
  );
}

export function hashToken(token: string): string {
  // Opaque 256-bit random tokens hashed with SHA-256 survive server restarts reliably
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (trimmed.length < 3 || trimmed.length > 50) {
    return 'Username must be between 3 and 50 characters.';
  }
  if (!/^[A-Za-z0-9._\-\s]+$/.test(trimmed)) {
    return 'Username may only contain letters, numbers, spaces, dots, underscores, or hyphens.';
  }
  return null;
}

export function validateEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return 'Password must be 72 bytes or fewer.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

export async function createSession(userId: number): Promise<{ token: string; expiresAt: string }> {
  const db = await getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  await db.execute(`DELETE FROM sessions WHERE expires_at <= ?`, [nowIso]);
  await db.execute(
    `INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
    [tokenHash, userId, expiresAt, utcNowString()]
  );
  return { token, expiresAt };
}

export async function revokeAllUserSessions(userId: number): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM sessions WHERE user_id = ?`, [userId]);
}

export async function getAdminClaimStatus(): Promise<{
  hasAdmin: boolean;
  requiresPasscode: boolean;
}> {
  const db = await getDb();
  const row = await db.queryOne<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`
  );
  return {
    hasAdmin: Number(row?.cnt ?? 0) > 0,
    requiresPasscode: Boolean(SERVER_CONFIG.adminPasscode),
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const db = await getDb();
    const row = await db.queryOne<AuthUser & { expires_at: string }>(
      `SELECT u.id, COALESCE(u.username, u.full_name) AS username, u.full_name, u.email, u.role, u.status, u.created_at, u.last_login_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      [tokenHash]
    );

    if (!row) {
      res.status(401).json({ error: 'Session not found or expired. Please sign in again.' });
      return;
    }
    const expiresAtMs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      await db.execute(`DELETE FROM sessions WHERE token_hash = ?`, [tokenHash]);
      res.status(401).json({ error: 'Session has expired. Please sign in again.' });
      return;
    }
    if (row.status !== 'active') {
      res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
      return;
    }

    // Sliding session renewal so active users aren't abruptly logged out
    const ttlMs = SESSION_TTL_HOURS * 3600 * 1000;
    if (expiresAtMs - Date.now() < ttlMs / 2) {
      const nextExpiry = new Date(Date.now() + ttlMs).toISOString();
      await db.execute(`UPDATE sessions SET expires_at = ? WHERE token_hash = ?`, [
        nextExpiry,
        tokenHash,
      ]);
    }

    req.user = {
      id: Number(row.id),
      username: row.username,
      full_name: row.full_name,
      email: row.email,
      role: row.role,
      status: row.status,
      created_at: row.created_at,
      last_login_at: row.last_login_at,
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    console.error('Authentication check error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Database error while verifying session.' });
  }
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export async function isLoginRateLimited(email: string, req: Request): Promise<boolean> {
  const db = await getDb();
  const ip = getClientIp(req);
  const normalizedEmail = email.trim().toLowerCase();
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);

  const row = await db.queryOne<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt
     FROM login_logs
     WHERE success = 0
       AND created_at >= ?
       AND (email = ? OR (ip_address = ? AND ip_address != 'local'))`,
    [cutoff, normalizedEmail, ip]
  );

  return Number(row?.cnt ?? 0) >= 10;
}

export async function recordLoginAttempt(params: {
  userId: number | null;
  username?: string | null;
  email: string;
  success: boolean;
  req: Request;
  failureReason?: string;
}): Promise<void> {
  const db = await getDb();
  const ip = getClientIp(params.req);
  const ua = (reqHeader(params.req, 'user-agent') || 'unknown').slice(0, 250);
  const now = new Date();
  const loginDate = now.toISOString().slice(0, 10);
  const loginTime = now.toISOString().slice(11, 19) + ' UTC';
  const loginStatus = params.success ? 'success' : 'failed';
  const nowStr = utcNowString();

  await db.execute(
    `INSERT INTO login_logs (user_id, username, email, login_date, login_time, login_status, success, ip_address, user_agent, failure_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      params.username || null,
      params.email.trim().toLowerCase(),
      loginDate,
      loginTime,
      loginStatus,
      params.success ? 1 : 0,
      ip,
      ua,
      params.failureReason || null,
      nowStr,
    ]
  );

  if (params.success && params.userId) {
    await db.execute(`UPDATE users SET last_login_at = ? WHERE id = ?`, [nowStr, params.userId]);
    await logActivity(params.userId, 'login', 'user', params.userId, 'Authenticated via email');
  }
}

function getClientIp(req: Request): string {
  return (reqHeader(req, 'x-forwarded-for') || req.ip || 'local').split(',')[0].trim().slice(0, 100);
}

function reqHeader(req: Request, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}
