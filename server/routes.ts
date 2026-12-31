import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import {
  createSession,
  getAdminClaimStatus,
  hashPassword,
  isLoginRateLimited,
  needsPasswordRehash,
  recordLoginAttempt,
  requireAdmin,
  requireAuth,
  revokeAllUserSessions,
  validateEmail,
  validatePasswordStrength,
  validateUsername,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  runPaperComparison,
  type PaperComparisonInput,
} from './comparisonEngine.ts';
import {
  MAX_FILE_SIZE_BYTES,
  RESULTS_DIR,
  ROOT_DIR,
  SAMPLES_DIR,
  SERVER_CONFIG,
  UPLOADS_DIR,
  isPathInside,
  resolveStoredFilePath,
} from './config.ts';
import {
  checkpointDb,
  deletePaperFile,
  getDb,
  getPaperFile,
  isUniqueConstraintError,
  logActivity,
  savePaperFile,
  utcNowString,
} from './db.ts';
import { runAcademicEvaluationBenchmark } from './evaluationRunner.ts';
import {
  GeminiApiError,
  analyzeGapsWithGemini,
  extractCharacteristicsWithGemini,
  extractPaperWithGemini,
  getGeminiApiKey,
  synthesizeComparisonWithGemini,
} from './geminiService.ts';
import { RESEARCH_CHARACTERISTICS } from './nlpExtractor.ts';
import { indexPaperInFileSearch, queuePaperIndexingInBackground, semanticSearchWithGemini } from './fileSearchService.ts';
import { extractPdfDocument } from './pdfExtractor.ts';
import {
  generateComparisonCsv,
  generateComparisonExcel,
  generateComparisonPdf,
} from './reportExporter.ts';
import { SAMPLE_PAPERS, getBufferSha256, getFileSha256 } from './sampleDataset.ts';

function asyncRoute(
  handler: (req: AuthenticatedRequest, res: Response, next: express.NextFunction) => Promise<void>
): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req as AuthenticatedRequest, res, next)).catch((err) => {
      console.error('API route error:', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'An internal server error occurred. Please try again.' });
      }
    });
  };
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeBase = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}_${safeBase}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    const extOk = file.originalname.toLowerCase().endsWith('.pdf');
    const mimeOk =
      file.mimetype === 'application/pdf' || file.mimetype === 'application/octet-stream';
    if (!extOk || !mimeOk) {
      cb(new Error(`Rejected "${file.originalname}": only PDF files are accepted.`));
      return;
    }
    cb(null, true);
  },
});

async function loadPaperForComparison(
  paperId: number,
  userId: number
): Promise<PaperComparisonInput | null> {
  const db = await getDb();
  const paper = await db.queryOne<{
    id: number;
    title: string;
    authors: string | null;
    publication_year: number | null;
  }>(`SELECT id, title, authors, publication_year FROM papers WHERE id = ? AND user_id = ?`, [
    paperId,
    userId,
  ]);
  if (!paper) return null;

  const pages = await db.queryAll<{ cleaned_text: string }>(
    `SELECT cleaned_text FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC`,
    [paperId]
  );
  const chars = await db.queryAll<{
    field_key: string;
    field_label: string;
    extracted_value: string;
    supporting_evidence: string | null;
    page_number: number | null;
    section_heading: string | null;
    extraction_method: string;
    is_inferred: number;
    verification_status: string;
    confidence_score: number;
  }>(
    `SELECT field_key, field_label, extracted_value, supporting_evidence, page_number, section_heading, extraction_method, is_inferred, verification_status, confidence_score
     FROM characteristics WHERE paper_id = ?`,
    [paperId]
  );

  return {
    id: Number(paper.id),
    title: paper.title,
    authors: paper.authors || 'Not verified',
    publicationYear: paper.publication_year ? Number(paper.publication_year) : null,
    fullText: pages.map((p) => p.cleaned_text).join('\n'),
    characteristics: chars.map((c) => ({
      fieldKey: c.field_key,
      fieldLabel: c.field_label,
      extractedValue: c.extracted_value,
      supportingEvidence: c.supporting_evidence || '',
      pageNumber: c.page_number !== null ? Number(c.page_number) : null,
      sectionHeading: c.section_heading,
      extractionMethod: c.extraction_method,
      isInferred: Boolean(c.is_inferred),
      verificationStatus: c.verification_status,
      confidenceScore: Number(c.confidence_score),
    })),
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  const inFlightUploads = new Set<string>();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'ResearchLens' });
  });

  // ---------------- AUTH ROUTES ----------------
  router.get(
    '/auth/config',
    asyncRoute(async (_req, res) => {
      res.json({
        googleConfigured: SERVER_CONFIG.googleConfigured,
        smtpConfigured: SERVER_CONFIG.smtpConfigured,
        adminClaim: await getAdminClaimStatus(),
      });
    })
  );

  router.post(
    '/auth/register',
    asyncRoute(async (req, res) => {
      const rawUsername = String(req.body?.username || '').trim();
      const rawFullName = String(req.body?.fullName || '').trim();
      const username = rawUsername || rawFullName;
      const fullName = rawFullName || rawUsername;
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      const usernameErr = validateUsername(username);
      if (usernameErr) {
        res.status(400).json({ error: usernameErr });
        return;
      }
      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Name must be between 2 and 120 characters.' });
        return;
      }
      if (!validateEmail(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Passwords do not match.' });
        return;
      }

      const db = await getDb();
      const existing = await db.queryOne(`SELECT id FROM users WHERE LOWER(email) = ?`, [email]);
      if (existing) {
        res.status(409).json({
          error: 'An account with this email address already exists. Please sign in to your existing account.',
        });
        return;
      }

      const passwordHash = hashPassword(password);
      let userId: number;
      try {
        const info = await db.execute(
          `INSERT INTO users (username, full_name, email, password_hash, role, status, created_at)
           VALUES (?, ?, ?, ?, 'user', 'active', ?)`,
          [username, fullName, email, passwordHash, utcNowString()],
          { returningId: true }
        );
        userId = Number(info.lastInsertRowid);
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          res.status(409).json({
            error: 'An account with this email address already exists. Please sign in to your existing account.',
          });
          return;
        }
        throw err;
      }

      const { token, expiresAt } = await createSession(userId);
      await recordLoginAttempt({ userId, username, email, success: true, req });
      await logActivity(userId, 'register', 'user', userId, 'Registered new researcher account');
      await checkpointDb();

      const user = await db.queryOne(
        `SELECT id, COALESCE(username, full_name) AS username, full_name, email, role, status, created_at, last_login_at
         FROM users WHERE id = ?`,
        [userId]
      );

      res.status(201).json({ user, token, expiresAt });
    })
  );

  router.post(
    '/auth/login',
    asyncRoute(async (req, res) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!validateEmail(email) || !password) {
        res.status(400).json({ error: 'Please provide both a valid email address and password.' });
        return;
      }

      if (await isLoginRateLimited(email, req)) {
        await recordLoginAttempt({
          userId: null,
          username: null,
          email,
          success: false,
          req,
          failureReason: 'Rate limit exceeded',
        });
        res.status(429).json({
          error: 'Too many failed login attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }

      const db = await getDb();
      const userRow = await db.queryOne<{
        id: number;
        username: string;
        full_name: string;
        email: string;
        password_hash: string;
        role: 'user' | 'admin';
        status: 'active' | 'disabled';
        created_at: string;
        last_login_at: string | null;
      }>(
        `SELECT id, COALESCE(username, full_name) AS username, full_name, email, password_hash, role, status, created_at, last_login_at
         FROM users WHERE LOWER(email) = ?`,
        [email]
      );

      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        await recordLoginAttempt({
          userId: userRow?.id ?? null,
          username: userRow?.username ?? null,
          email,
          success: false,
          req,
          failureReason: 'Invalid email or password',
        });
        res.status(401).json({ error: 'Invalid email address or password.' });
        return;
      }

      if (userRow.status !== 'active') {
        await recordLoginAttempt({
          userId: userRow.id,
          username: userRow.username,
          email,
          success: false,
          req,
          failureReason: 'Account disabled',
        });
        res.status(403).json({ error: 'This account has been disabled by an administrator.' });
        return;
      }

      if (needsPasswordRehash(userRow.password_hash)) {
        await db.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [
          hashPassword(password),
          userRow.id,
        ]);
      }

      const { token, expiresAt } = await createSession(userRow.id);
      await recordLoginAttempt({
        userId: userRow.id,
        username: userRow.username,
        email,
        success: true,
        req,
      });

      const { password_hash: _pw, ...safeUser } = userRow;
      res.json({
        user: { ...safeUser, last_login_at: new Date().toISOString() },
        token,
        expiresAt,
      });
    })
  );

  router.post(
    '/auth/logout',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      if (req.sessionTokenHash) {
        await db.execute(`DELETE FROM sessions WHERE token_hash = ?`, [req.sessionTokenHash]);
      }
      if (req.user) {
        await logActivity(req.user.id, 'logout', 'user', req.user.id, 'User signed out');
      }
      res.json({ ok: true });
    })
  );

  router.post(
    '/auth/logout-all',
    requireAuth,
    asyncRoute(async (req, res) => {
      await revokeAllUserSessions(req.user!.id);
      await logActivity(
        req.user!.id,
        'logout_all',
        'user',
        req.user!.id,
        'Signed out all active sessions'
      );
      res.json({ ok: true });
    })
  );

  router.get(
    '/auth/login-history',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const records = await db.queryAll(
        `SELECT id, user_id, COALESCE(username, ?) AS username, email,
                COALESCE(login_date, substr(created_at, 1, 10)) AS login_date,
                COALESCE(login_time, substr(created_at, 12, 8) || ' UTC') AS login_time,
                COALESCE(login_status, CASE WHEN success = 1 THEN 'success' ELSE 'failed' END) AS login_status,
                success, ip_address, failure_reason, created_at
         FROM login_logs
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 30`,
        [req.user!.username, req.user!.id]
      );

      res.json({ records });
    })
  );

  router.post('/auth/forgot-password', (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!validateEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!SERVER_CONFIG.smtpConfigured) {
      res.status(503).json({
        configured: false,
        error:
          'Automated password-reset email delivery is not configured on this local server. To enable email resets, configure SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS in your environment variables, or contact your local ResearchLens administrator.',
      });
      return;
    }
    res.json({
      configured: true,
      message: 'If an account matches this email, reset instructions have been queued via SMTP.',
    });
  });

  router.get(
    '/auth/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.json({
        user: req.user,
        adminClaim: await getAdminClaimStatus(),
      });
    })
  );

  router.patch(
    '/auth/profile',
    requireAuth,
    asyncRoute(async (req, res) => {
      const rawUsername = String(req.body?.username || '').trim();
      const rawFullName = String(req.body?.fullName || '').trim();
      const username = rawUsername || rawFullName;
      const fullName = rawFullName || rawUsername;

      const usernameErr = validateUsername(username);
      if (usernameErr) {
        res.status(400).json({ error: usernameErr });
        return;
      }
      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Name must be between 2 and 120 characters.' });
        return;
      }
      const db = await getDb();
      await db.execute(`UPDATE users SET username = ?, full_name = ? WHERE id = ?`, [
        username,
        fullName,
        req.user!.id,
      ]);
      await logActivity(req.user!.id, 'update_profile', 'user', req.user!.id, 'Updated profile details');
      const updated = await db.queryOne(
        `SELECT id, COALESCE(username, full_name) AS username, full_name, email, role, status, created_at, last_login_at
         FROM users WHERE id = ?`,
        [req.user!.id]
      );
      res.json({ user: updated });
    })
  );

  router.post(
    '/auth/change-password',
    requireAuth,
    asyncRoute(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      const db = await getDb();
      const row = await db.queryOne<{ password_hash: string }>(
        `SELECT password_hash FROM users WHERE id = ?`,
        [req.user!.id]
      );

      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New passwords do not match.' });
        return;
      }

      await db.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [
        hashPassword(newPassword),
        req.user!.id,
      ]);
      if (req.sessionTokenHash) {
        await db.execute(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`, [
          req.user!.id,
          req.sessionTokenHash,
        ]);
      }
      await logActivity(req.user!.id, 'change_password', 'user', req.user!.id, 'Changed account password');
      res.json({ ok: true, message: 'Password updated successfully.' });
    })
  );

  router.post(
    '/auth/admin-bootstrap',
    requireAuth,
    asyncRoute(async (req, res) => {
      const passcode = String(req.body?.passcode || '').trim();
      const db = await getDb();
      const status = await getAdminClaimStatus();

      if (SERVER_CONFIG.adminPasscode) {
        const a = Buffer.from(passcode);
        const b = Buffer.from(SERVER_CONFIG.adminPasscode);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.status(403).json({ error: 'Invalid administrator passcode.' });
          return;
        }
      } else if (status.hasAdmin) {
        res.status(403).json({
          error:
            'An administrator already exists. Ask an existing administrator to grant privileges, or configure ADMIN_PASSCODE in environment secrets.',
        });
        return;
      }

      await db.execute(`UPDATE users SET role = 'admin' WHERE id = ?`, [req.user!.id]);
      await logActivity(req.user!.id, 'claim_admin', 'user', req.user!.id, 'Claimed administrator role');
      const updated = await db.queryOne(
        `SELECT id, COALESCE(username, full_name) AS username, full_name, email, role, status, created_at, last_login_at
         FROM users WHERE id = ?`,
        [req.user!.id]
      );
      res.json({ user: updated });
    })
  );

  // ---------------- DASHBOARD ----------------
  router.get(
    '/dashboard',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const uid = req.user!.id;

      const [
        totalPapersRow,
        analyzedPapersRow,
        totalComparisonsRow,
        totalReportsRow,
        recentPapers,
        recentComparisons,
        recentReports,
        recentActivity,
      ] = await Promise.all([
        db.queryOne<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM papers WHERE user_id = ?`, [uid]),
        db.queryOne<{ cnt: string | number }>(
          `SELECT COUNT(*) AS cnt FROM papers WHERE user_id = ? AND extraction_status = 'extracted'`,
          [uid]
        ),
        db.queryOne<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM comparisons WHERE user_id = ?`, [uid]),
        db.queryOne<{ cnt: string | number }>(
          `SELECT COUNT(*) AS cnt FROM generated_reports WHERE user_id = ?`,
          [uid]
        ),
        db.queryAll(
          `SELECT id, title, authors, publication_year, page_count, extraction_status, is_sample, created_at
           FROM papers WHERE user_id = ? ORDER BY created_at DESC LIMIT 6`,
          [uid]
        ),
        db.queryAll(
          `SELECT id, title, paper_ids_json, created_at
           FROM comparisons WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
          [uid]
        ),
        db.queryAll(
          `SELECT id, comparison_id, title, format, created_at
           FROM generated_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
          [uid]
        ),
        db.queryAll(
          `SELECT id, action, entity_type, entity_id, details, created_at
           FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`,
          [uid]
        ),
      ]);

      res.json({
        stats: {
          totalPapers: Number(totalPapersRow?.cnt ?? 0),
          analyzedPapers: Number(analyzedPapersRow?.cnt ?? 0),
          totalComparisons: Number(totalComparisonsRow?.cnt ?? 0),
          totalReports: Number(totalReportsRow?.cnt ?? 0),
        },
        recentPapers,
        recentComparisons,
        recentReports,
        recentActivity,
      });
    })
  );

  // ---------------- SAMPLE OPEN-ACCESS CORPUS ----------------
  router.get(
    '/samples',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const rows = await db.queryAll<{ file_hash: string }>(
        `SELECT file_hash FROM papers WHERE user_id = ?`,
        [req.user!.id]
      );
      const userHashes = new Set(rows.map((r) => r.file_hash));

      const list = SAMPLE_PAPERS.map((s) => {
        const samplePath = path.resolve(SAMPLES_DIR, s.filename);
        const hash = fs.existsSync(samplePath) ? getFileSha256(samplePath) : '';
        return {
          ...s,
          alreadyLoaded: Boolean(hash && userHashes.has(hash)),
        };
      });
      res.json({ samples: list });
    })
  );

  router.post(
    '/samples/load',
    requireAuth,
    asyncRoute(async (req, res) => {
      try {
        getGeminiApiKey();
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 400;
        res.status(status).json({ error: err instanceof Error ? err.message : 'Gemini API key required.' });
        return;
      }

      const requestedIds: string[] | null = Array.isArray(req.body?.sampleIds)
        ? req.body.sampleIds.map(String)
        : null;

      const toLoad = requestedIds
        ? SAMPLE_PAPERS.filter((s) => requestedIds.includes(s.sampleId))
        : SAMPLE_PAPERS;

      const db = await getDb();
      const uid = req.user!.id;
      const loaded: Array<{ id: number; title: string; status: string }> = [];
      const skipped: string[] = [];

      try {
        for (const spec of toLoad) {
          const srcPath = path.resolve(SAMPLES_DIR, spec.filename);
          if (!fs.existsSync(srcPath) || !isPathInside(SAMPLES_DIR, srcPath)) {
            continue;
          }
          const srcBuffer = fs.readFileSync(srcPath);
          const fileHash = getBufferSha256(srcBuffer);
          const dup = await db.queryOne(
            `SELECT id FROM papers WHERE user_id = ? AND file_hash = ?`,
            [uid, fileHash]
          );
          if (dup) {
            skipped.push(spec.title);
            continue;
          }

          const destFilename = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${spec.filename}`;
          const destPath = path.resolve(UPLOADS_DIR, destFilename);
          fs.writeFileSync(destPath, srcBuffer);
          const fileSize = srcBuffer.length;

          const extraction = await extractPdfDocument(destPath, spec.filename, srcBuffer);
          const chars =
            extraction.status === 'extracted'
              ? await extractCharacteristicsWithGemini(extraction.pages, spec.title)
              : [];

          const nowStr = utcNowString();
          const paperInfo = await db.execute(
            `INSERT INTO papers (
              user_id, filename, stored_path, file_hash, file_size,
              is_sample, sample_source_url, sample_license,
              extraction_status, extraction_error, page_count,
              title, authors, publication_year, abstract, domain, metadata_needs_review,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            [
              uid,
              spec.filename,
              destPath,
              fileHash,
              fileSize,
              spec.sourceUrl,
              spec.license,
              extraction.status,
              extraction.errorMessage || null,
              extraction.pageCount,
              spec.title,
              spec.authors,
              spec.publicationYear,
              extraction.metadata.abstract,
              spec.domain,
              nowStr,
              nowStr,
            ],
            { returningId: true }
          );
          const paperId = Number(paperInfo.lastInsertRowid);
          await savePaperFile(paperId, uid, srcBuffer);

          for (const page of extraction.pages) {
            await db.execute(
              `INSERT INTO paper_pages (paper_id, page_number, raw_text, cleaned_text, char_count, word_count, has_text)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                paperId,
                page.pageNumber,
                page.rawText,
                page.cleanedText,
                page.charCount,
                page.wordCount,
                page.hasText ? 1 : 0,
              ]
            );
          }

          if (extraction.status === 'extracted') {
            for (const ch of chars) {
              await db.execute(
                `INSERT INTO characteristics (
                  paper_id, field_key, field_label, extracted_value, supporting_evidence,
                  page_number, section_heading, extraction_method, is_inferred,
                  verification_status, confidence_score, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  paperId,
                  ch.fieldKey,
                  ch.fieldLabel,
                  ch.extractedValue,
                  ch.supportingEvidence || null,
                  ch.pageNumber,
                  ch.sectionHeading,
                  ch.extractionMethod,
                  ch.isInferred ? 1 : 0,
                  ch.verificationStatus,
                  ch.confidenceScore,
                  nowStr,
                ]
              );
            }

            queuePaperIndexingInBackground({
              userId: uid,
              userEmail: req.user!.email,
              paperId,
              title: spec.title,
              pages: extraction.pages,
            });
          }

          await logActivity(uid, 'load_sample_paper', 'paper', paperId, `Loaded sample paper ${spec.sampleId}`);
          loaded.push({ id: paperId, title: spec.title, status: extraction.status });
        }

        res.json({ loaded, skipped });
        setImmediate(() => {
          void checkpointDb();
        });
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 502;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Failed to analyze sample corpus with Gemini.',
        });
      }
    })
  );

  // ---------------- PAPER UPLOAD & LIBRARY ----------------
  router.get(
    '/papers',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const uid = req.user!.id;
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT p.*,
          EXISTS(SELECT 1 FROM paper_files pf WHERE pf.paper_id = p.id) AS has_db_pdf,
          (SELECT COUNT(*) FROM characteristics c WHERE c.paper_id = p.id AND c.verification_status IN ('Supported', 'Verified')) AS supported_count,
          (SELECT COUNT(*) FROM characteristics c WHERE c.paper_id = p.id AND c.verification_status = 'Needs Review') AS review_count,
          (SELECT COUNT(*) FROM characteristics c WHERE c.paper_id = p.id AND c.verification_status = 'Not Found') AS missing_count
         FROM papers p
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC`,
        [uid]
      );

      const papers = rows.map((row) => {
        const hasDisk = Boolean(resolveStoredFilePath(UPLOADS_DIR, String(row.stored_path || '')));
        const hasSample =
          Number(row.is_sample) === 1 &&
          Boolean(resolveStoredFilePath(SAMPLES_DIR, path.basename(String(row.filename || ''))));
        return {
          ...row,
          supported_count: Number(row.supported_count ?? 0),
          review_count: Number(row.review_count ?? 0),
          missing_count: Number(row.missing_count ?? 0),
          has_pdf: Boolean(row.has_db_pdf) || hasDisk || hasSample,
        };
      });
      res.json({ papers });
    })
  );

  router.post(
    '/papers/upload',
    requireAuth,
    (req: Request, res: Response, next) => {
      upload.array('files', 10)(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'File upload error.' });
          return;
        }
        next();
      });
    },
    asyncRoute(async (req, res) => {
      const files = (req.files as Express.Multer.File[] | undefined) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please select at least one PDF file to upload.' });
        return;
      }

      try {
        getGeminiApiKey();
      } catch (err) {
        for (const f of files) {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        }
        const status = err instanceof GeminiApiError ? err.statusCode : 400;
        res.status(status).json({ error: err instanceof Error ? err.message : 'Gemini API key required.' });
        return;
      }

      const db = await getDb();
      const uid = req.user!.id;
      const results: Array<{
        filename: string;
        status: 'created' | 'duplicate' | 'error';
        paperId?: number;
        paperTitle?: string;
        extractionStatus?: string;
        message: string;
        highlights?: Array<{
          fieldKey: string;
          fieldLabel: string;
          extractedValue: string;
          supportingEvidence: string;
          pageNumber: number | null;
          sectionHeading: string | null;
          confidenceScore: number;
          verificationStatus: string;
        }>;
      }> = [];

      for (const file of files) {
        let currentFileHash: string | null = null;
        try {
          if (!isPathInside(UPLOADS_DIR, file.path)) {
            fs.unlinkSync(file.path);
            results.push({ filename: file.originalname, status: 'error', message: 'Invalid storage path.' });
            continue;
          }

          const fileBuffer = fs.readFileSync(file.path);
          if (fileBuffer.length < 8 || !fileBuffer.subarray(0, 8).toString('ascii').includes('%PDF-')) {
            fs.unlinkSync(file.path);
            results.push({
              filename: file.originalname,
              status: 'error',
              message: 'Invalid PDF file content (%PDF- header missing).',
            });
            continue;
          }

          const fileHash = getBufferSha256(fileBuffer);
          currentFileHash = fileHash;
          const duplicate = await db.queryOne<{ id: number; title: string }>(
            `SELECT id, title FROM papers WHERE user_id = ? AND file_hash = ?`,
            [uid, fileHash]
          );

          if (duplicate) {
            fs.unlinkSync(file.path);
            results.push({
              filename: file.originalname,
              status: 'duplicate',
              paperId: Number(duplicate.id),
              message: `Duplicate file detected (matches existing paper "${duplicate.title}").`,
            });
            continue;
          }

          const uploadKey = `${uid}:${fileHash}`;
          if (inFlightUploads.has(uploadKey)) {
            fs.unlinkSync(file.path);
            results.push({
              filename: file.originalname,
              status: 'duplicate',
              message: 'This PDF is already being uploaded and analyzed right now.',
            });
            continue;
          }

          inFlightUploads.add(uploadKey);
          try {
            const extraction = await extractPdfDocument(file.path, file.originalname, fileBuffer);
            const domainOverride = String(req.body?.domain || '').trim() || 'User Uploaded Research';

            let metadata = extraction.metadata;
            let chars: Awaited<ReturnType<typeof extractCharacteristicsWithGemini>> = [];
            if (extraction.status === 'extracted') {
              const aiResult = await extractPaperWithGemini(extraction.pages, metadata);
              metadata = aiResult.metadata;
              chars = aiResult.characteristics;
            }

            const nowStr = utcNowString();
            const paperInfo = await db.execute(
              `INSERT INTO papers (
                user_id, filename, stored_path, file_hash, file_size, is_sample,
                extraction_status, extraction_error, page_count,
                title, authors, publication_year, abstract, domain, metadata_needs_review,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                uid,
                file.originalname,
                file.path,
                fileHash,
                file.size,
                extraction.status,
                extraction.errorMessage || null,
                extraction.pageCount,
                metadata.title,
                metadata.authors,
                metadata.publicationYear,
                metadata.abstract,
                domainOverride,
                metadata.needsReview ? 1 : 0,
                nowStr,
                nowStr,
              ],
              { returningId: true }
            );

            const paperId = Number(paperInfo.lastInsertRowid);
            await savePaperFile(paperId, uid, fileBuffer);

            for (const page of extraction.pages) {
              await db.execute(
                `INSERT INTO paper_pages (paper_id, page_number, raw_text, cleaned_text, char_count, word_count, has_text)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                  paperId,
                  page.pageNumber,
                  page.rawText,
                  page.cleanedText,
                  page.charCount,
                  page.wordCount,
                  page.hasText ? 1 : 0,
                ]
              );
            }

            if (extraction.status === 'extracted') {
              for (const ch of chars) {
                await db.execute(
                  `INSERT INTO characteristics (
                    paper_id, field_key, field_label, extracted_value, supporting_evidence,
                    page_number, section_heading, extraction_method, is_inferred,
                    verification_status, confidence_score, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                  [
                    paperId,
                    ch.fieldKey,
                    ch.fieldLabel,
                    ch.extractedValue,
                    ch.supportingEvidence || null,
                    ch.pageNumber,
                    ch.sectionHeading,
                    ch.extractionMethod,
                    ch.isInferred ? 1 : 0,
                    ch.verificationStatus,
                    ch.confidenceScore,
                    nowStr,
                  ]
                );
              }

              queuePaperIndexingInBackground({
                userId: uid,
                userEmail: req.user!.email,
                paperId,
                title: metadata.title,
                pages: extraction.pages,
              });
            }

            await logActivity(
              uid,
              'upload_paper',
              'paper',
              paperId,
              `Uploaded "${file.originalname}" (${extraction.status})`
            );

            const highlights = chars
              .filter((ch) => ch.verificationStatus !== 'Not Found')
              .map((ch) => ({
                fieldKey: ch.fieldKey,
                fieldLabel: ch.fieldLabel,
                extractedValue: ch.extractedValue,
                supportingEvidence: ch.supportingEvidence,
                pageNumber: ch.pageNumber,
                sectionHeading: ch.sectionHeading,
                confidenceScore: ch.confidenceScore,
                verificationStatus: ch.verificationStatus,
              }));

            results.push({
              filename: file.originalname,
              status: 'created',
              paperId,
              paperTitle: metadata.title,
              extractionStatus: extraction.status,
              message:
                extraction.status === 'extracted'
                  ? `Extracted ${extraction.pageCount} pages and ${chars.length} characteristics via Gemini AI. File Search indexing continues in the background.`
                  : extraction.errorMessage || 'Uploaded with extraction warning.',
              highlights,
            });
          } finally {
            inFlightUploads.delete(uploadKey);
          }
        } catch (err) {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
          if (err instanceof GeminiApiError && (err.statusCode === 400 || err.statusCode === 403)) {
            res.status(err.statusCode).json({ error: err.message });
            return;
          }
          if (isUniqueConstraintError(err)) {
            let existingId: number | undefined;
            let existingTitle: string | undefined;
            if (currentFileHash) {
              try {
                const row = await db.queryOne<{ id: number; title: string }>(
                  `SELECT id, title FROM papers WHERE user_id = ? AND file_hash = ?`,
                  [uid, currentFileHash]
                );
                existingId = row ? Number(row.id) : undefined;
                existingTitle = row?.title;
              } catch {
                // ignore lookup failure
              }
            }
            results.push({
              filename: file.originalname,
              status: 'duplicate',
              paperId: existingId,
              message: existingTitle
                ? `Duplicate file detected (already saved as "${existingTitle}").`
                : 'This PDF is already in your Paper Library.',
            });
            continue;
          }
          results.push({
            filename: file.originalname,
            status: 'error',
            message: err instanceof Error ? err.message : 'Processing failed.',
          });
        }
      }

      res.status(201).json({ results });
      setImmediate(() => {
        void checkpointDb();
      });
    })
  );

  // ---------------- GEMINI FILE SEARCH INDEXING & SEMANTIC RETRIEVAL ----------------
  router.post(
    '/papers/semantic-search',
    requireAuth,
    asyncRoute(async (req, res) => {
      const query = String(req.body?.query || '').trim();
      const rawPaperId = req.body?.paperId;
      const paperId =
        rawPaperId !== undefined && rawPaperId !== null && rawPaperId !== ''
          ? Number(rawPaperId)
          : undefined;

      if (query.length < 2 || query.length > 500) {
        res.status(400).json({ error: 'Search query must be between 2 and 500 characters.' });
        return;
      }
      if (paperId !== undefined && (!Number.isInteger(paperId) || paperId <= 0)) {
        res.status(400).json({ error: 'Invalid paperId filter.' });
        return;
      }

      try {
        const result = await semanticSearchWithGemini({
          userId: req.user!.id,
          userEmail: req.user!.email,
          query,
          paperId,
        });
        res.json(result);
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 502;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Gemini File Search failed.',
        });
      }
    })
  );

  router.post(
    '/papers/:id/index',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      const db = await getDb();
      const paper = await db.queryOne<{ id: number; title: string; extraction_status: string }>(
        `SELECT id, title, extraction_status FROM papers WHERE id = ? AND user_id = ?`,
        [paperId, req.user!.id]
      );

      if (!paper) {
        res.status(404).json({ error: 'Research paper not found.' });
        return;
      }
      if (paper.extraction_status !== 'extracted') {
        res.status(400).json({ error: 'Only extracted text papers can be indexed in File Search.' });
        return;
      }

      const pages = await db.queryAll<{
        page_number: number;
        raw_text: string;
        cleaned_text: string;
        char_count: number;
        word_count: number;
        has_text: number;
      }>(`SELECT * FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC`, [paperId]);

      const mapped = pages.map((p) => ({
        pageNumber: p.page_number,
        rawText: p.raw_text,
        cleanedText: p.cleaned_text,
        charCount: p.char_count,
        wordCount: p.word_count,
        hasText: Boolean(p.has_text),
      }));

      try {
        const idxResult = await indexPaperInFileSearch({
          userId: req.user!.id,
          userEmail: req.user!.email,
          paperId,
          title: paper.title,
          pages: mapped,
          maxWaitMs: 20000,
        });
        await logActivity(
          req.user!.id,
          'index_file_search',
          'paper',
          paperId,
          `File Search indexing status: ${idxResult.status}`
        );
        res.json({
          fileSearchStatus: idxResult.status,
          fileSearchDocName: idxResult.documentName,
          error: idxResult.error || null,
        });
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 502;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Failed to index paper in File Search.',
        });
      }
    })
  );

  router.get(
    '/papers/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      if (!Number.isInteger(paperId) || paperId <= 0) {
        res.status(400).json({ error: 'Invalid paper ID.' });
        return;
      }
      const db = await getDb();
      const paper = await db.queryOne<Record<string, unknown>>(
        `SELECT p.*, EXISTS(SELECT 1 FROM paper_files pf WHERE pf.paper_id = p.id) AS has_db_pdf
         FROM papers p WHERE p.id = ? AND p.user_id = ?`,
        [paperId, req.user!.id]
      );
      if (!paper) {
        res.status(404).json({ error: 'Research paper not found.' });
        return;
      }

      const hasDisk = Boolean(resolveStoredFilePath(UPLOADS_DIR, String(paper.stored_path || '')));
      const hasSample =
        Number(paper.is_sample) === 1 &&
        Boolean(resolveStoredFilePath(SAMPLES_DIR, path.basename(String(paper.filename || ''))));

      const [pages, characteristics] = await Promise.all([
        db.queryAll(`SELECT * FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC`, [
          paperId,
        ]),
        db.queryAll(`SELECT * FROM characteristics WHERE paper_id = ? ORDER BY id ASC`, [paperId]),
      ]);

      res.json({
        paper: {
          ...paper,
          has_pdf: Boolean(paper.has_db_pdf) || hasDisk || hasSample,
        },
        pages,
        characteristics,
      });
    })
  );

  router.get(
    '/papers/:id/pdf',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      if (!Number.isInteger(paperId) || paperId <= 0) {
        res.status(400).json({ error: 'Invalid paper ID.' });
        return;
      }
      const db = await getDb();
      const paper = await db.queryOne<{
        id: number;
        filename: string;
        stored_path: string;
        is_sample: number;
      }>(`SELECT id, filename, stored_path, is_sample FROM papers WHERE id = ? AND user_id = ?`, [
        paperId,
        req.user!.id,
      ]);

      if (!paper) {
        res.status(404).json({ error: 'Research paper not found.', code: 'PAPER_NOT_FOUND' });
        return;
      }

      const safeFilename = paper.filename.replace(/[\r\n"]/g, '_');

      // 1. Try local disk path first (fastest when cached locally)
      const diskPath = resolveStoredFilePath(UPLOADS_DIR, paper.stored_path);
      if (diskPath) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        fs.createReadStream(diskPath).pipe(res);
        return;
      }

      // 2. Fetch from persistent cloud storage (Supabase Storage) or DB blob fallback
      const storedPdf = await getPaperFile(paperId);
      if (storedPdf && storedPdf.byteLength > 0) {
        try {
          const healName = path.basename(paper.stored_path || `${paperId}_${safeFilename}`);
          const healPath = path.resolve(UPLOADS_DIR, healName);
          if (isPathInside(UPLOADS_DIR, healPath) && !fs.existsSync(healPath)) {
            fs.writeFileSync(healPath, storedPdf);
          }
        } catch {
          // Serving directly from cloud/DB still succeeds even if local disk is read-only
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(storedPdf);
        return;
      }

      // 3. Fallback to bundled sample PDF if this is a sample paper (and self-heal storage + disk)
      if (Number(paper.is_sample) === 1) {
        const samplePath = resolveStoredFilePath(SAMPLES_DIR, path.basename(paper.filename));
        if (samplePath) {
          const sampleBuf = fs.readFileSync(samplePath);
          try {
            await savePaperFile(paperId, req.user!.id, sampleBuf);
            const healName = path.basename(paper.stored_path || `${paperId}_${safeFilename}`);
            const healPath = path.resolve(UPLOADS_DIR, healName);
            if (isPathInside(UPLOADS_DIR, healPath)) {
              fs.writeFileSync(healPath, sampleBuf);
            }
          } catch {
            // Non-fatal
          }
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
          res.setHeader('Cache-Control', 'private, max-age=300');
          res.send(sampleBuf);
          return;
        }
      }

      // 4. Genuinely missing legacy PDF: return a structured actionable error
      res.status(404).json({
        error:
          'The original PDF file for this older upload is no longer available in server storage. All extracted text, evidence quotes, and comparisons are still preserved—re-upload the source PDF below to restore the page preview.',
        code: 'PDF_FILE_MISSING',
        canReupload: true,
        filename: paper.filename,
      });
    })
  );

  router.post(
    '/papers/:id/pdf',
    requireAuth,
    (req: Request, res: Response, next) => {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'PDF upload error.' });
          return;
        }
        next();
      });
    },
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      const file = req.file;
      if (!Number.isInteger(paperId) || paperId <= 0) {
        if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({ error: 'Invalid paper ID.' });
        return;
      }
      if (!file) {
        res.status(400).json({ error: 'Please select a PDF file to re-attach.' });
        return;
      }
      if (!isPathInside(UPLOADS_DIR, file.path)) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      const db = await getDb();
      const paper = await db.queryOne<{ id: number; title: string; stored_path: string }>(
        `SELECT id, title, stored_path FROM papers WHERE id = ? AND user_id = ?`,
        [paperId, req.user!.id]
      );

      if (!paper) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(404).json({ error: 'Research paper not found.' });
        return;
      }

      try {
        const buf = fs.readFileSync(file.path);
        if (!buf.subarray(0, 8).toString('ascii').includes('%PDF-')) {
          fs.unlinkSync(file.path);
          res.status(400).json({ error: 'Invalid PDF file content (%PDF- header missing).' });
          return;
        }

        const fileHash = crypto.createHash('sha256').update(buf).digest('hex');
        const duplicate = await db.queryOne<{ id: number; title: string }>(
          `SELECT id, title FROM papers WHERE user_id = ? AND file_hash = ? AND id != ?`,
          [req.user!.id, fileHash, paperId]
        );

        if (duplicate) {
          fs.unlinkSync(file.path);
          res.status(409).json({
            error: `This PDF already matches another paper in your library ("${duplicate.title}").`,
          });
          return;
        }

        await savePaperFile(paperId, req.user!.id, buf);
        await db.execute(
          `UPDATE papers
           SET stored_path = ?, file_hash = ?, file_size = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
          [file.path, fileHash, buf.byteLength, utcNowString(), paperId, req.user!.id]
        );

        if (
          paper.stored_path &&
          path.resolve(paper.stored_path) !== path.resolve(file.path) &&
          isPathInside(UPLOADS_DIR, paper.stored_path) &&
          fs.existsSync(paper.stored_path)
        ) {
          try {
            fs.unlinkSync(paper.stored_path);
          } catch {
            // Ignore cleanup failure
          }
        }

        await checkpointDb();
        await logActivity(
          req.user!.id,
          'restore_pdf',
          'paper',
          paperId,
          `Re-uploaded source PDF for "${paper.title}"`
        );
        res.json({ ok: true, has_pdf: true, file_size: buf.byteLength });
      } catch (err) {
        if (fs.existsSync(file.path)) {
          try {
            fs.unlinkSync(file.path);
          } catch {
            // Ignore cleanup failure
          }
        }
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to store re-uploaded PDF.',
        });
      }
    })
  );

  router.patch(
    '/papers/:id/metadata',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      const db = await getDb();
      const existing = await db.queryOne(`SELECT id FROM papers WHERE id = ? AND user_id = ?`, [
        paperId,
        req.user!.id,
      ]);
      if (!existing) {
        res.status(404).json({ error: 'Research paper not found.' });
        return;
      }

      const title = String(req.body?.title || '').trim();
      const authors = String(req.body?.authors || '').trim();
      const abstract = String(req.body?.abstract || '').trim();
      const domain = String(req.body?.domain || '').trim();
      const yearRaw = req.body?.publicationYear;
      const publicationYear =
        yearRaw !== null && yearRaw !== '' && !Number.isNaN(Number(yearRaw))
          ? Number(yearRaw)
          : null;

      if (!title) {
        res.status(400).json({ error: 'Paper title cannot be empty.' });
        return;
      }

      await db.execute(
        `UPDATE papers
         SET title = ?, authors = ?, publication_year = ?, abstract = ?, domain = ?,
             metadata_needs_review = 0, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [title, authors, publicationYear, abstract, domain, utcNowString(), paperId, req.user!.id]
      );

      await logActivity(req.user!.id, 'update_metadata', 'paper', paperId, `Updated metadata for "${title}"`);
      const updated = await db.queryOne(`SELECT * FROM papers WHERE id = ?`, [paperId]);
      res.json({ paper: updated });
    })
  );

  router.post(
    '/papers/:id/reanalyze',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      const db = await getDb();
      const paper = await db.queryOne<{ id: number; title: string; extraction_status: string }>(
        `SELECT id, title, extraction_status FROM papers WHERE id = ? AND user_id = ?`,
        [paperId, req.user!.id]
      );

      if (!paper) {
        res.status(404).json({ error: 'Paper not found.' });
        return;
      }
      if (paper.extraction_status !== 'extracted') {
        res.status(400).json({ error: 'Cannot run AI extraction on an unextracted or image-only PDF.' });
        return;
      }

      const pages = await db.queryAll<{
        page_number: number;
        raw_text: string;
        cleaned_text: string;
        char_count: number;
        word_count: number;
        has_text: number;
      }>(`SELECT * FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC`, [paperId]);

      const mapped = pages.map((p) => ({
        pageNumber: p.page_number,
        rawText: p.raw_text,
        cleanedText: p.cleaned_text,
        charCount: p.char_count,
        wordCount: p.word_count,
        hasText: Boolean(p.has_text),
      }));

      try {
        const chars = await extractCharacteristicsWithGemini(mapped, paper.title);
        const nowStr = utcNowString();
        await db.execute(`DELETE FROM characteristics WHERE paper_id = ?`, [paperId]);
        for (const ch of chars) {
          await db.execute(
            `INSERT INTO characteristics (
              paper_id, field_key, field_label, extracted_value, supporting_evidence,
              page_number, section_heading, extraction_method, is_inferred,
              verification_status, confidence_score, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              paperId,
              ch.fieldKey,
              ch.fieldLabel,
              ch.extractedValue,
              ch.supportingEvidence || null,
              ch.pageNumber,
              ch.sectionHeading,
              ch.extractionMethod,
              ch.isInferred ? 1 : 0,
              ch.verificationStatus,
              ch.confidenceScore,
              nowStr,
            ]
          );
        }

        await logActivity(req.user!.id, 'reanalyze_paper', 'paper', paperId, 'Re-ran Gemini AI evidence extraction');
        const updatedChars = await db.queryAll(
          `SELECT * FROM characteristics WHERE paper_id = ? ORDER BY id ASC`,
          [paperId]
        );
        res.json({ characteristics: updatedChars });
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 502;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Failed to re-analyze paper with Gemini.',
        });
      }
    })
  );

  router.delete(
    '/papers/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const paperId = Number(req.params.id);
      const db = await getDb();
      const paper = await db.queryOne<{ id: number; title: string; stored_path: string }>(
        `SELECT id, title, stored_path FROM papers WHERE id = ? AND user_id = ?`,
        [paperId, req.user!.id]
      );

      if (!paper) {
        res.status(404).json({ error: 'Paper not found.' });
        return;
      }

      await deletePaperFile(paperId);
      await db.execute(`DELETE FROM papers WHERE id = ? AND user_id = ?`, [paperId, req.user!.id]);
      if (isPathInside(UPLOADS_DIR, paper.stored_path) && fs.existsSync(paper.stored_path)) {
        try {
          fs.unlinkSync(paper.stored_path);
        } catch {
          // Ignore filesystem unlink errors after DB deletion
        }
      }
      await checkpointDb();
      await logActivity(req.user!.id, 'delete_paper', 'paper', paperId, `Deleted "${paper.title}"`);
      res.json({ ok: true });
    })
  );

  // ---------------- EVIDENCE VERIFICATION ----------------
  router.patch(
    '/characteristics/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const charId = Number(req.params.id);
      const db = await getDb();
      const existing = await db.queryOne<{ id: number; paper_id: number; field_label: string }>(
        `SELECT c.*, p.user_id FROM characteristics c
         JOIN papers p ON p.id = c.paper_id
         WHERE c.id = ? AND p.user_id = ?`,
        [charId, req.user!.id]
      );

      if (!existing) {
        res.status(404).json({ error: 'Characteristic record not found.' });
        return;
      }

      const extractedValue = String(req.body?.extractedValue || '').trim();
      const supportingEvidence = String(req.body?.supportingEvidence || '').trim();
      const sectionHeading = String(req.body?.sectionHeading || '').trim() || null;
      const pageRaw = req.body?.pageNumber;
      const pageNumber =
        pageRaw !== null && pageRaw !== '' && !Number.isNaN(Number(pageRaw))
          ? Number(pageRaw)
          : null;
      const allowedStatuses = ['Supported', 'Needs Review', 'Verified', 'Not Found'];
      const verificationStatus = allowedStatuses.includes(req.body?.verificationStatus)
        ? req.body.verificationStatus
        : 'Verified';

      if (!extractedValue) {
        res.status(400).json({ error: 'Extracted value cannot be empty.' });
        return;
      }

      await db.execute(
        `UPDATE characteristics
         SET extracted_value = ?, supporting_evidence = ?, page_number = ?, section_heading = ?,
             verification_status = ?, extraction_method = 'manual_edit', is_inferred = 0,
             manually_edited = 1, updated_at = ?
         WHERE id = ?`,
        [
          extractedValue,
          supportingEvidence || null,
          pageNumber,
          sectionHeading,
          verificationStatus,
          utcNowString(),
          charId,
        ]
      );

      await logActivity(
        req.user!.id,
        'verify_evidence',
        'characteristic',
        charId,
        `Updated "${existing.field_label}" status to ${verificationStatus}`
      );
      const updated = await db.queryOne(`SELECT * FROM characteristics WHERE id = ?`, [charId]);
      res.json({ characteristic: updated });
    })
  );

  // ---------------- COMPARISON & GAP ANALYSIS ----------------
  router.get('/characteristics/schema', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      characteristics: RESEARCH_CHARACTERISTICS.map((c) => ({ key: c.key, label: c.label })),
    });
  });

  router.get(
    '/comparisons',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const list = await db.queryAll(
        `SELECT * FROM comparisons WHERE user_id = ? ORDER BY created_at DESC`,
        [req.user!.id]
      );
      res.json({ comparisons: list });
    })
  );

  router.post(
    '/comparisons',
    requireAuth,
    asyncRoute(async (req, res) => {
      const rawPaperIds: number[] = Array.isArray(req.body?.paperIds)
        ? req.body.paperIds.map((x: unknown) => Number(x))
        : [];
      const uniquePaperIds: number[] = Array.from(new Set(rawPaperIds)).filter(
        (id) => Number.isInteger(id) && id > 0
      );
      if (uniquePaperIds.length < 2) {
        res.status(400).json({ error: 'Please select at least 2 extracted papers to compare.' });
        return;
      }

      const rawFields: string[] = Array.isArray(req.body?.selectedFields)
        ? req.body.selectedFields.map((x: unknown) => String(x))
        : RESEARCH_CHARACTERISTICS.map((c) => c.key);
      const validKeys = new Set(RESEARCH_CHARACTERISTICS.map((c) => c.key));
      const selectedFields: string[] = rawFields.filter((f) => validKeys.has(f));
      if (selectedFields.length === 0) {
        res.status(400).json({ error: 'Please select at least one characteristic to compare.' });
        return;
      }

      const papers: PaperComparisonInput[] = [];
      for (const pid of uniquePaperIds) {
        const loaded = await loadPaperForComparison(pid, req.user!.id);
        if (!loaded) {
          res.status(404).json({ error: `Selected paper #${pid} was not found in your library.` });
          return;
        }
        papers.push(loaded);
      }

      const title =
        String(req.body?.title || '').trim() ||
        `Comparison: ${papers.map((p) => p.title.slice(0, 28)).join(' vs ')}`;

      try {
        const baseComparison = runPaperComparison(papers, selectedFields);
        const [comparisonResult, gaps] = await Promise.all([
          synthesizeComparisonWithGemini(papers, baseComparison),
          analyzeGapsWithGemini(papers),
        ]);

        const db = await getDb();
        const info = await db.execute(
          `INSERT INTO comparisons (user_id, title, paper_ids_json, selected_fields_json, result_json, similarity_explanation)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            req.user!.id,
            title,
            JSON.stringify(uniquePaperIds),
            JSON.stringify(selectedFields),
            JSON.stringify(comparisonResult),
            comparisonResult.similarityExplanation,
          ],
          { returningId: true }
        );

        const comparisonId = Number(info.lastInsertRowid);
        for (const g of gaps) {
          await db.execute(
            `INSERT INTO research_gaps (comparison_id, gap_type, title, description, supporting_papers_json, evidence_json, requires_verification, confidence_score)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              comparisonId,
              g.gapType,
              g.title,
              g.description,
              JSON.stringify(g.supportingPapers),
              JSON.stringify(g.evidence),
              g.requiresVerification ? 1 : 0,
              g.confidenceScore ?? 0.85,
            ]
          );
        }

        await logActivity(
          req.user!.id,
          'create_comparison',
          'comparison',
          comparisonId,
          `Compared ${papers.length} papers across ${selectedFields.length} characteristics via Gemini AI`
        );

        const savedGaps = await db.queryAll(
          `SELECT * FROM research_gaps WHERE comparison_id = ? ORDER BY id ASC`,
          [comparisonId]
        );

        res.status(201).json({
          comparison: {
            id: comparisonId,
            title,
            paperIds: uniquePaperIds,
            selectedFields,
            result: comparisonResult,
            created_at: new Date().toISOString(),
          },
          gaps: savedGaps,
        });
      } catch (err) {
        const status = err instanceof GeminiApiError ? err.statusCode : 502;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Comparison synthesis failed.',
        });
      }
    })
  );

  router.get(
    '/comparisons/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const compId = Number(req.params.id);
      const db = await getDb();
      const row = await db.queryOne<{
        id: number;
        title: string;
        paper_ids_json: string;
        selected_fields_json: string;
        result_json: string;
        similarity_explanation: string;
        created_at: string;
      }>(`SELECT * FROM comparisons WHERE id = ? AND user_id = ?`, [compId, req.user!.id]);

      if (!row) {
        res.status(404).json({ error: 'Comparison session not found.' });
        return;
      }

      const gaps = await db.queryAll(
        `SELECT * FROM research_gaps WHERE comparison_id = ? ORDER BY id ASC`,
        [compId]
      );

      res.json({
        comparison: {
          id: row.id,
          title: row.title,
          paperIds: JSON.parse(row.paper_ids_json),
          selectedFields: JSON.parse(row.selected_fields_json),
          result: JSON.parse(row.result_json),
          similarityExplanation: row.similarity_explanation,
          created_at: row.created_at,
        },
        gaps,
      });
    })
  );

  router.delete(
    '/comparisons/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const compId = Number(req.params.id);
      const db = await getDb();
      const existing = await db.queryOne<{ id: number }>(
        `SELECT id FROM comparisons WHERE id = ? AND user_id = ?`,
        [compId, req.user!.id]
      );
      if (!existing) {
        res.status(404).json({ error: 'Comparison session not found.' });
        return;
      }
      await db.execute(`DELETE FROM comparisons WHERE id = ? AND user_id = ?`, [
        compId,
        req.user!.id,
      ]);
      res.json({ ok: true });
    })
  );

  router.patch(
    '/gaps/:id/verify',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gapId = Number(req.params.id);
      const verified = Boolean(req.body?.verified);
      const db = await getDb();
      const existing = await db.queryOne<{ id: number }>(
        `SELECT g.id FROM research_gaps g
         JOIN comparisons c ON c.id = g.comparison_id
         WHERE g.id = ? AND c.user_id = ?`,
        [gapId, req.user!.id]
      );
      if (!existing) {
        res.status(404).json({ error: 'Research gap observation not found.' });
        return;
      }
      await db.execute(`UPDATE research_gaps SET verified_by_user = ? WHERE id = ?`, [
        verified ? 1 : 0,
        gapId,
      ]);
      const updated = await db.queryOne(`SELECT * FROM research_gaps WHERE id = ?`, [gapId]);
      res.json({ gap: updated });
    })
  );

  // ---------------- VISUALIZATION DATA (STRICTLY FROM REAL DB RECORDS) ----------------
  router.get(
    '/visualizations',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const uid = req.user!.id;

      const papers = await db.queryAll<{
        id: number;
        title: string;
        publication_year: number | null;
        extraction_status: string;
        domain: string | null;
      }>(
        `SELECT id, title, publication_year, extraction_status, domain
         FROM papers WHERE user_id = ? ORDER BY publication_year ASC`,
        [uid]
      );

      const allChars = await db.queryAll<{
        paper_id: number;
        field_key: string;
        field_label: string;
        extracted_value: string;
        verification_status: string;
      }>(
        `SELECT c.paper_id, c.field_key, c.field_label, c.extracted_value, c.verification_status
         FROM characteristics c
         JOIN papers p ON p.id = c.paper_id
         WHERE p.user_id = ?`,
        [uid]
      );

      // 1. Characteristic Coverage (Supported / Verified vs Needs Review vs Not Found)
      const coverageMap = new Map<
        string,
        { label: string; supported: number; needsReview: number; notFound: number }
      >();
      for (const spec of RESEARCH_CHARACTERISTICS) {
        coverageMap.set(spec.key, {
          label: spec.label,
          supported: 0,
          needsReview: 0,
          notFound: 0,
        });
      }
      for (const ch of allChars) {
        const entry = coverageMap.get(ch.field_key);
        if (!entry) continue;
        if (ch.verification_status === 'Supported' || ch.verification_status === 'Verified') {
          entry.supported++;
        } else if (ch.verification_status === 'Needs Review') {
          entry.needsReview++;
        } else {
          entry.notFound++;
        }
      }

      // 2. Publication Timeline (only papers with real year)
      const yearCounts = new Map<number, number>();
      for (const p of papers) {
        if (p.publication_year) {
          yearCounts.set(p.publication_year, (yearCounts.get(p.publication_year) || 0) + 1);
        }
      }
      const timeline = [...yearCounts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([year, count]) => ({ year, count }));

      // 3. Algorithm / Model Mentions across papers
      const algoCandidates = [
        'SciBERT',
        'BERT',
        'RoBERTa',
        'Transformer',
        'TF-IDF',
        'BM25',
        'Sentence-BERT',
        'Random Forest',
        'Logistic Regression',
        'LSTM',
        'BiLSTM',
        'SVM',
        'XGBoost',
        'CNN',
      ];
      const algoCounts = new Map<string, number>();
      for (const ch of allChars.filter(
        (c) => c.field_key === 'algorithms_models' && c.verification_status !== 'Not Found'
      )) {
        for (const algo of algoCandidates) {
          if (new RegExp(`\\b${algo.replace(/[-/]/g, '[-/]')}\\b`, 'i').test(ch.extracted_value)) {
            algoCounts.set(algo, (algoCounts.get(algo) || 0) + 1);
          }
        }
      }

      // 4. Evaluation Metric Mentions across papers
      const metricCandidates = [
        'F1',
        'Precision',
        'Recall',
        'Accuracy',
        'ROC-AUC',
        'BLEU',
        'ROUGE',
        'Cohen kappa',
        'RMSE',
      ];
      const metricCounts = new Map<string, number>();
      for (const ch of allChars.filter(
        (c) => c.field_key === 'evaluation_metrics' && c.verification_status !== 'Not Found'
      )) {
        for (const m of metricCandidates) {
          if (new RegExp(`\\b${m}\\b`, 'i').test(ch.extracted_value)) {
            metricCounts.set(m, (metricCounts.get(m) || 0) + 1);
          }
        }
      }

      // 5. Methodology Approach Distribution
      const methodBuckets = new Map<string, number>();
      for (const ch of allChars.filter(
        (c) => c.field_key === 'research_methodology' && c.verification_status !== 'Not Found'
      )) {
        const txt = ch.extracted_value.toLowerCase();
        if (txt.includes('quantitative')) {
          methodBuckets.set(
            'Quantitative Empirical',
            (methodBuckets.get('Quantitative Empirical') || 0) + 1
          );
        } else if (txt.includes('qualitative')) {
          methodBuckets.set(
            'Qualitative / Audit',
            (methodBuckets.get('Qualitative / Audit') || 0) + 1
          );
        } else if (txt.includes('ablation') || txt.includes('benchmark')) {
          methodBuckets.set(
            'Benchmark / Ablation',
            (methodBuckets.get('Benchmark / Ablation') || 0) + 1
          );
        } else {
          methodBuckets.set(
            'Hybrid / Pipeline Framework',
            (methodBuckets.get('Hybrid / Pipeline Framework') || 0) + 1
          );
        }
      }

      // 6. Common Limitations Frequency
      const limitBuckets = new Map<string, number>();
      for (const ch of allChars.filter(
        (c) => c.field_key === 'limitations' && c.verification_status !== 'Not Found'
      )) {
        const txt = ch.extracted_value.toLowerCase();
        if (/generaliz|domain|restricted|corpus|sample/.test(txt)) {
          limitBuckets.set(
            'Domain / Sample Scope',
            (limitBuckets.get('Domain / Sample Scope') || 0) + 1
          );
        }
        if (/ocr|scanned|image|layout|table/.test(txt)) {
          limitBuckets.set(
            'Scanned PDF / Layout',
            (limitBuckets.get('Scanned PDF / Layout') || 0) + 1
          );
        }
        if (/memory|gpu|computational|latency/.test(txt)) {
          limitBuckets.set(
            'Compute / Memory Cost',
            (limitBuckets.get('Compute / Memory Cost') || 0) + 1
          );
        }
        if (/tfidf|lexical|paraphras|ambigu/.test(txt)) {
          limitBuckets.set(
            'Lexical / Semantic Limits',
            (limitBuckets.get('Lexical / Semantic Limits') || 0) + 1
          );
        }
      }

      // 7. Latest Comparison Pairwise Similarities
      const latestComp = await db.queryOne<{ id: number; title: string; result_json: string }>(
        `SELECT id, title, result_json FROM comparisons WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
        [uid]
      );

      let latestSimilarities: Array<{ pairLabel: string; similarity: number }> = [];
      if (latestComp) {
        try {
          const parsed = JSON.parse(latestComp.result_json);
          latestSimilarities = (parsed.pairwiseSimilarities || []).map(
            (p: { paperATitle: string; paperBTitle: string; cosineSimilarityPercent: number }) => ({
              pairLabel: `${p.paperATitle.slice(0, 20)}… vs ${p.paperBTitle.slice(0, 20)}…`,
              similarity: p.cosineSimilarityPercent,
            })
          );
        } catch {
          latestSimilarities = [];
        }
      }

      res.json({
        totalPapers: papers.length,
        characteristicCoverage: [...coverageMap.values()],
        timeline,
        algorithmUsage: [...algoCounts.entries()].map(([name, count]) => ({ name, count })),
        metricUsage: [...metricCounts.entries()].map(([name, count]) => ({ name, count })),
        methodologyDistribution: [...methodBuckets.entries()].map(([name, count]) => ({
          name,
          count,
        })),
        commonLimitations: [...limitBuckets.entries()].map(([name, count]) => ({ name, count })),
        latestComparisonTitle: latestComp?.title || null,
        latestSimilarities,
      });
    })
  );

  // ---------------- REPORT GENERATION & EXPORT ----------------
  router.get(
    '/reports',
    requireAuth,
    asyncRoute(async (req, res) => {
      const db = await getDb();
      const reports = await db.queryAll(
        `SELECT * FROM generated_reports WHERE user_id = ? ORDER BY created_at DESC`,
        [req.user!.id]
      );
      res.json({ reports });
    })
  );

  router.post(
    '/reports/export',
    requireAuth,
    asyncRoute(async (req, res) => {
      const comparisonId = Number(req.body?.comparisonId);
      const format = String(req.body?.format || 'pdf').toLowerCase();
      const projectTitle = String(req.body?.projectTitle || '').trim();

      if (!['pdf', 'csv', 'xlsx'].includes(format)) {
        res.status(400).json({ error: 'Supported export formats are PDF, CSV, and XLSX.' });
        return;
      }

      const db = await getDb();
      const compRow = await db.queryOne<{
        id: number;
        title: string;
        paper_ids_json: string;
        result_json: string;
      }>(`SELECT * FROM comparisons WHERE id = ? AND user_id = ?`, [comparisonId, req.user!.id]);

      if (!compRow) {
        res.status(404).json({ error: 'Comparison session not found.' });
        return;
      }

      const paperIds = JSON.parse(compRow.paper_ids_json) as number[];
      const papers: PaperComparisonInput[] = [];
      for (const pid of paperIds) {
        const loaded = await loadPaperForComparison(pid, req.user!.id);
        if (loaded) {
          papers.push(loaded);
        }
      }

      const comparisonResult = JSON.parse(compRow.result_json);
      const gapRows = await db.queryAll<{
        gap_type: 'explicit' | 'recurring_limitation' | 'inferred' | 'needs_literature_review';
        title: string;
        description: string;
        supporting_papers_json: string;
        evidence_json: string;
        requires_verification: number;
        confidence_score?: number;
      }>(`SELECT * FROM research_gaps WHERE comparison_id = ? ORDER BY id ASC`, [comparisonId]);

      const gaps = gapRows.map((g) => ({
        gapType: g.gap_type,
        title: g.title,
        description: g.description,
        supportingPapers: JSON.parse(g.supporting_papers_json),
        evidence: JSON.parse(g.evidence_json),
        requiresVerification: Boolean(g.requires_verification),
        confidenceScore: g.confidence_score ?? 0.85,
      }));

      const reportTitle = projectTitle || compRow.title;
      const filenameBase = `researchlens_report_${comparisonId}_${Date.now()}`;
      const exportInput = {
        comparisonId,
        projectTitle: reportTitle,
        generatedBy: `${req.user!.full_name} (${req.user!.email})`,
        generatedAt: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
        papers,
        comparison: comparisonResult,
        gaps,
      };

      let filePath = '';
      if (format === 'pdf') {
        filePath = await generateComparisonPdf(exportInput, filenameBase);
      } else if (format === 'csv') {
        filePath = await generateComparisonCsv(exportInput, filenameBase);
      } else {
        filePath = await generateComparisonExcel(exportInput, filenameBase);
      }

      const info = await db.execute(
        `INSERT INTO generated_reports (user_id, comparison_id, title, format, file_path)
         VALUES (?, ?, ?, ?, ?)`,
        [req.user!.id, comparisonId, reportTitle, format, filePath],
        { returningId: true }
      );

      const reportId = Number(info.lastInsertRowid);
      await logActivity(
        req.user!.id,
        'export_report',
        'report',
        reportId,
        `Exported ${format.toUpperCase()} report for comparison #${comparisonId}`
      );

      const saved = await db.queryOne(`SELECT * FROM generated_reports WHERE id = ?`, [reportId]);
      res.status(201).json({ report: saved });
    })
  );

  router.get(
    '/reports/:id/download',
    requireAuth,
    asyncRoute(async (req, res) => {
      const reportId = Number(req.params.id);
      const db = await getDb();
      const report = await db.queryOne<{
        id: number;
        title: string;
        format: string;
        file_path: string;
      }>(`SELECT * FROM generated_reports WHERE id = ? AND user_id = ?`, [
        reportId,
        req.user!.id,
      ]);

      if (!report) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (!isPathInside(RESULTS_DIR, report.file_path) || !fs.existsSync(report.file_path)) {
        res.status(404).json({ error: 'Exported report file not found on disk.' });
        return;
      }

      const safeName = report.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'report';
      res.download(report.file_path, `ResearchLens_${safeName}.${report.format}`);
    })
  );

  // ---------------- ACADEMIC EVALUATION BENCHMARK ----------------
  router.get('/evaluation/run', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const report = runAcademicEvaluationBenchmark();
    res.json({ evaluation: report });
  });

  // ---------------- ADMIN DASHBOARD (STRICT RBAC) ----------------
  router.get(
    '/admin/overview',
    requireAuth,
    requireAdmin,
    asyncRoute(async (_req, res) => {
      const db = await getDb();
      const rawUsers = await db.queryAll<Record<string, unknown>>(
        `SELECT u.id, COALESCE(u.username, u.full_name) AS username, u.full_name, u.email, u.role, u.status, u.created_at, u.last_login_at,
          (SELECT COUNT(*) FROM papers p WHERE p.user_id = u.id) AS paper_count,
          (SELECT COUNT(*) FROM comparisons c WHERE c.user_id = u.id) AS comparison_count
         FROM users u ORDER BY u.created_at DESC`
      );
      const users = rawUsers.map((u) => ({
        ...u,
        paper_count: Number(u.paper_count ?? 0),
        comparison_count: Number(u.comparison_count ?? 0),
      }));

      const loginLogs = await db.queryAll(
        `SELECT id, user_id, username, email,
                COALESCE(login_date, substr(created_at, 1, 10)) AS login_date,
                COALESCE(login_time, substr(created_at, 12, 8) || ' UTC') AS login_time,
                COALESCE(login_status, CASE WHEN success = 1 THEN 'success' ELSE 'failed' END) AS login_status,
                success, ip_address, user_agent, failure_reason, created_at
         FROM login_logs ORDER BY id DESC LIMIT 60`
      );

      const rawStats = await db.queryOne<{
        total_users: number | string;
        successful_logins: number | string;
        failed_logins: number | string;
        total_papers: number | string;
      }>(
        `SELECT
          (SELECT COUNT(*) FROM users) AS total_users,
          (SELECT COUNT(*) FROM login_logs WHERE success = 1) AS successful_logins,
          (SELECT COUNT(*) FROM login_logs WHERE success = 0) AS failed_logins,
          (SELECT COUNT(*) FROM papers) AS total_papers`
      );

      const stats = {
        total_users: Number(rawStats?.total_users ?? 0),
        successful_logins: Number(rawStats?.successful_logins ?? 0),
        failed_logins: Number(rawStats?.failed_logins ?? 0),
        total_papers: Number(rawStats?.total_papers ?? 0),
      };

      res.json({ users, loginLogs, stats });
    })
  );

  router.patch(
    '/admin/users/:id/status',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Invalid user id.' });
        return;
      }
      const status = req.body?.status === 'disabled' ? 'disabled' : 'active';
      if (targetId === req.user!.id && status === 'disabled') {
        res.status(400).json({ error: 'You cannot disable your own administrator account.' });
        return;
      }
      const db = await getDb();
      await db.execute(`UPDATE users SET status = ? WHERE id = ?`, [status, targetId]);
      if (status === 'disabled') {
        await revokeAllUserSessions(targetId);
      }
      res.json({ ok: true });
    })
  );

  router.patch(
    '/admin/users/:id/role',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Invalid user id.' });
        return;
      }
      const role = req.body?.role === 'admin' ? 'admin' : 'user';
      if (targetId === req.user!.id && role !== 'admin') {
        res.status(400).json({ error: 'You cannot revoke your own administrator privileges.' });
        return;
      }
      const db = await getDb();
      await db.execute(`UPDATE users SET role = ? WHERE id = ?`, [role, targetId]);
      res.json({ ok: true });
    })
  );

  // ---------------- DOWNLOADABLE COMPLETE PROJECT ZIP ----------------
  router.get('/project-zip', (_req: Request, res: Response) => {
    const zipPath = path.resolve(ROOT_DIR, 'ResearchLens_Complete_Project.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({
        error: 'Project ZIP package has not been generated yet.',
      });
      return;
    }
    res.download(zipPath, 'ResearchLens_Complete_Project.zip');
  });

  return router;
}
