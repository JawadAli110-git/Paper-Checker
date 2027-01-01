import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  isSmtpConfigured,
  OtpAuthStore,
  sendOtpEmail,
  verifySessionToken,
} from './server/otpAuthStore';
import {
  isValidEmail,
  validateOtpCode,
  validatePasswordPair,
  validateRegistrationInput,
  validateResetEmailInput,
  validateSignInInput,
} from './src/utils/authValidation';
import { INITIAL_CRITERIA_TEMPLATES, SUBJECTS } from './src/data/subjects';
import type { Exam, GradedPaper, SubjectId } from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const otpStore = new OtpAuthStore();
const VALID_SUBJECT_IDS = new Set<string>(SUBJECTS.map((s) => s.id));

// Read public Firebase web config for verifying Firebase ID tokens via Identity Toolkit REST API
const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseApiKey = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    firebaseApiKey = String(parsed.apiKey || '');
  } catch {
    firebaseApiKey = '';
  }
}

// Confined local storage directory for uploaded PDF answer keys
const KEYS_DIR = path.resolve(process.cwd(), 'uploads', 'keys');
fs.mkdirSync(KEYS_DIR, { recursive: true });

// Shared server-side Gemini client (API key strictly stays on server)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const DEFAULT_MODEL = 'gemini-helium';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SEARCH_VERIFICATION_SUBJECTS = new Set(['physics', 'chemistry']);

interface VerifiedUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'teacher';
  emailVerified: boolean;
  authProvider: 'otp' | 'firebase';
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedUser;
}

// Verify either a signed MarkDesk OTP session token (mdk.*) or a Firebase Google ID token
async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with your verified account.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token || token.length > 4096) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  // Path 1: MarkDesk signed OTP session token
  if (token.startsWith('mdk.')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const storedUser = otpStore.getUserByUid(payload.uid);
    if (!storedUser) {
      res.status(401).json({ error: 'Account session is no longer active. Please sign in again.' });
      return;
    }
    req.authUser = {
      uid: storedUser.uid,
      email: storedUser.email,
      displayName: storedUser.displayName,
      role: storedUser.role,
      emailVerified: true,
      authProvider: 'otp',
    };
    otpStore.upsertDirectoryUser(req.authUser);
    next();
    return;
  }

  // Path 2: Firebase Google ID token via Identity Toolkit REST API
  if (!firebaseApiKey) {
    res.status(503).json({ error: 'Firebase configuration missing on server.' });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
      return;
    }
    const payload = (await verifyRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = payload.users?.[0];
    if (!user?.localId || !user.emailVerified) {
      res.status(403).json({ error: 'Verified email account required before using this service.' });
      return;
    }
    const email = user.email || '';
    const isAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    req.authUser = {
      uid: user.localId,
      email,
      displayName: user.displayName || email.split('@')[0] || 'Teacher',
      role: isAdmin ? 'admin' : 'teacher',
      emailVerified: Boolean(user.emailVerified),
      authProvider: 'firebase',
    };
    otpStore.upsertDirectoryUser(req.authUser);
    next();
  } catch {
    res.status(500).json({ error: 'Failed to verify authentication token.' });
  }
}

function formatSmtpSendError(error: unknown): { status: number; message: string } {
  if (!isSmtpConfigured()) {
    return {
      status: 503,
      message:
        'Email sending is not configured yet. Add SMTP_USER (markdesksupport@gmail.com) and SMTP_PASS (your 16-letter Gmail App Password) in AI Studio Settings → Secrets.',
    };
  }
  const raw = error instanceof Error ? error.message : '';
  if (/Invalid login|Username and Password not accepted|535|EAUTH/i.test(raw)) {
    return {
      status: 502,
      message:
        'Gmail rejected the SMTP login. Double-check SMTP_USER (full Gmail address) and SMTP_PASS (16-letter Google App Password) in AI Studio Settings → Secrets.',
    };
  }
  return {
    status: 502,
    message: 'Could not send the verification code email right now. Please try again in a moment.',
  };
}

function resolveConfinedKeyPath(keyId: string): string | null {
  if (!SAFE_ID_REGEX.test(keyId)) return null;
  const candidate = path.resolve(KEYS_DIR, `${keyId}.pdf`);
  if (!candidate.startsWith(KEYS_DIR + path.sep)) return null;
  return candidate;
}

const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max PDF key
});

const GRADE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      description: 'List of every Section B or C question visible on the scanned student answer page.',
      items: {
        type: 'object',
        properties: {
          question_number: {
            type: 'string',
            description: 'Question label as written on the paper, e.g. B-1, B-2, C-1.',
          },
          section: {
            type: 'string',
            description: 'Either B or C.',
          },
          marks_given: {
            type: 'number',
            description: 'Marks awarded in 0.5 increments only (e.g., 2.25 becomes 2.5). Do NOT sum paper totals.',
          },
          total_marks: {
            type: 'number',
            description: 'Maximum marks for this question according to the answer key.',
          },
          remark: {
            type: 'string',
            description: 'Short, practical teacher-ready remark explaining the marks awarded or deducted.',
          },
          needs_review: {
            type: 'boolean',
            description: 'True if handwriting is unclear, AI is unsure, or a non-key fact could not be verified.',
          },
          review_reason: {
            type: 'string',
            description: 'Brief explanation when needs_review is true; empty string otherwise.',
          },
          verified_outside_key: {
            type: 'boolean',
            description: 'True if a valid Physics/Chemistry fact outside the key was verified via search.',
          },
        },
        required: [
          'question_number',
          'section',
          'marks_given',
          'total_marks',
          'remark',
          'needs_review',
        ],
      },
    },
  },
  required: ['questions'],
};

function extractJsonObject(rawText: string): { questions?: unknown[] } {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('AI response did not contain valid JSON.');
  }
}

function extractGroundingSources(steps: unknown): Array<{ url: string; title?: string }> {
  const sources: Array<{ url: string; title?: string }> = [];
  if (!Array.isArray(steps)) return sources;
  const seen = new Set<string>();
  for (const step of steps) {
    if (step && typeof step === 'object' && (step as { type?: string }).type === 'model_output') {
      const content = (step as { content?: unknown[] }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
          const annotations = (block as { annotations?: unknown[] }).annotations;
          if (!Array.isArray(annotations)) continue;
          for (const ann of annotations) {
            if (
              ann &&
              typeof ann === 'object' &&
              (ann as { type?: string }).type === 'url_citation' &&
              typeof (ann as { url?: string }).url === 'string'
            ) {
              const url = (ann as { url: string }).url;
              if (!seen.has(url)) {
                seen.add(url);
                sources.push({
                  url,
                  title: typeof (ann as { title?: string }).title === 'string' ? (ann as { title: string }).title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // --- 6-Digit Email OTP Authentication Routes ---

  app.get('/api/auth/smtp-status', (_req, res) => {
    res.json({ configured: isSmtpConfigured() });
  });

  app.post('/api/auth/register/send-otp', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const fullName = String(body.fullName || '');
    const email = String(body.email || '');
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');

    const check = validateRegistrationInput({ fullName, email, password, confirmPassword });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    if (!isSmtpConfigured()) {
      const formatted = formatSmtpSendError(null);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    const result = otpStore.createRegistrationOtp({ fullName, email, password });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, retryAfterSec: result.retryAfterSec });
      return;
    }

    try {
      await sendOtpEmail({
        to: result.email,
        code: result.code,
        purpose: 'register',
        recipientName: fullName.trim().replace(/\s+/g, ' ').slice(0, 120),
      });
      res.json({
        ok: true,
        email: result.email,
        message: `A 6-digit verification code has been sent to ${result.email}.`,
      });
    } catch (error) {
      otpStore.clearOtp('register', result.email);
      const formatted = formatSmtpSendError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/auth/register/verify-otp', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '');
    const code = String(body.code || '');

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const codeCheck = validateOtpCode(code);
    if (!codeCheck.valid) {
      res.status(400).json({ error: codeCheck.error });
      return;
    }

    const result = otpStore.verifyRegistrationOtp(email, code);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      user: result.user,
      token: result.token,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '');
    const password = String(body.password || '');

    const check = validateSignInInput({ email, password });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const result = otpStore.loginWithPassword(email, password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      user: result.user,
      token: result.token,
    });
  });

  app.post('/api/auth/reset/send-otp', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '');

    const check = validateResetEmailInput(email);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    if (!isSmtpConfigured()) {
      const formatted = formatSmtpSendError(null);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    const result = otpStore.createPasswordResetOtp(email);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, retryAfterSec: result.retryAfterSec });
      return;
    }

    if (result.shouldSendEmail && result.code) {
      try {
        await sendOtpEmail({
          to: result.email,
          code: result.code,
          purpose: 'reset',
          recipientName: result.displayName,
        });
      } catch (error) {
        otpStore.clearOtp('reset', result.email);
        const formatted = formatSmtpSendError(error);
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }
    }

    res.json({
      ok: true,
      email: result.email,
      message: `If an account exists for ${result.email}, a 6-digit password reset code has been sent.`,
    });
  });

  app.post('/api/auth/reset/verify-otp', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '');
    const code = String(body.code || '');
    const newPassword = String(body.newPassword || '');
    const confirmPassword = String(body.confirmPassword || '');

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const codeCheck = validateOtpCode(code);
    if (!codeCheck.valid) {
      res.status(400).json({ error: codeCheck.error });
      return;
    }
    const pwCheck = validatePasswordPair(newPassword, confirmPassword);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const result = otpStore.verifyPasswordResetOtp(email, code, newPassword);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      message: 'Your password has been updated. You can now sign in with your new password.',
    });
  });

  // --- Persistent Workspace API Routes (for OTP-authenticated Staff Accounts) ---

  app.get('/api/workspace/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.json(otpStore.getWorkspaceState(req.authUser));
  });

  app.post('/api/workspace/criteria/save', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can edit subject marking criteria.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const subjectId = String(body.subjectId || '');
    const subjectName = String(body.subjectName || '');
    const newText = String(body.newText || '');
    const changeNote = String(body.changeNote || '');

    if (!VALID_SUBJECT_IDS.has(subjectId)) {
      res.status(400).json({ error: 'Invalid subject identifier.' });
      return;
    }
    if (newText.trim().length < 10) {
      res.status(400).json({ error: 'Marking criteria text is too short.' });
      return;
    }

    const updated = otpStore.saveCriteriaVersion(
      req.authUser,
      subjectId as SubjectId,
      subjectName || subjectId,
      newText,
      changeNote || 'Updated criteria'
    );
    res.json({ criteria: updated, allCriteria: otpStore.getWorkspaceState(req.authUser).criteria });
  });

  app.post('/api/workspace/criteria/init', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can initialize marking criteria.' });
      return;
    }
    const templates = SUBJECTS.map((s) => ({
      subjectId: s.id,
      subjectName: s.name,
      text: INITIAL_CRITERIA_TEMPLATES[s.id],
    }));
    const allCriteria = otpStore.initCriteriaDefaults(req.authUser, templates);
    res.json({ allCriteria });
  });

  // --- Admin-only Classes & Checker Assignment Routes ---

  app.post('/api/workspace/classes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can create classes.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      const created = otpStore.createClass(req.authUser, {
        name: String(body.name || ''),
        description: String(body.description || ''),
      });
      res.status(201).json({ schoolClass: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create class.' });
    }
  });

  app.delete('/api/workspace/classes/:classId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can delete classes.' });
      return;
    }
    try {
      const removed = otpStore.deleteClass(req.authUser, String(req.params.classId || ''));
      if (!removed) {
        res.status(404).json({ error: 'Class not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Cannot delete class.' });
    }
  });

  app.post('/api/workspace/assignments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can assign checkers to classes.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const classId = String(body.classId || '').trim();
    const userEmail = String(body.userEmail || '').trim();
    const userName = typeof body.userName === 'string' ? body.userName : undefined;
    const userUid = typeof body.userUid === 'string' ? body.userUid : undefined;
    const rawSubjects = Array.isArray(body.subjectIds)
      ? body.subjectIds.map(String)
      : body.subjectId
      ? [String(body.subjectId)]
      : [];
    const validSubjects = rawSubjects.filter((s) => VALID_SUBJECT_IDS.has(s)) as SubjectId[];

    if (!classId || validSubjects.length === 0 || !isValidEmail(userEmail)) {
      res.status(400).json({
        error: 'Valid class, at least one subject, and a valid checker email are required.',
      });
      return;
    }

    try {
      const assignments = otpStore.assignChecker(req.authUser, {
        classId,
        subjectIds: validSubjects,
        userEmail,
        userName,
        userUid,
      });
      res.status(201).json({ assignments });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to assign checker.' });
    }
  });

  app.delete('/api/workspace/assignments/:assignmentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can remove checker assignments.' });
      return;
    }
    const removed = otpStore.removeAssignment(req.authUser, String(req.params.assignmentId || ''));
    if (!removed) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/workspace/exams', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can create exams and answer keys.' });
      return;
    }
    const body = (req.body || {}) as Partial<Omit<Exam, 'examId' | 'createdByUid' | 'createdAt' | 'updatedAt'>>;
    if (!body.title || !body.subjectId || !VALID_SUBJECT_IDS.has(String(body.subjectId))) {
      res.status(400).json({ error: 'Exam title and valid subject are required.' });
      return;
    }
    try {
      const created = otpStore.createExam(req.authUser, {
        title: String(body.title),
        classId: String(body.classId || ''),
        className: String(body.className || ''),
        subjectId: body.subjectId as SubjectId,
        subjectName: String(body.subjectName || body.subjectId),
        term: String(body.term || 'Term'),
        totalMarks: Number(body.totalMarks || 75),
        sectionAMarks: Number(body.sectionAMarks || 15),
        sectionBMarks: Number(body.sectionBMarks || 36),
        sectionCMarks: Number(body.sectionCMarks || 24),
        keyId: String(body.keyId || ''),
        keyFileName: String(body.keyFileName || ''),
        keyNotes: String(body.keyNotes || ''),
        omrKey: Array.isArray(body.omrKey) ? body.omrKey.map(String) : [],
        criteriaVersionNumber: Number(body.criteriaVersionNumber || 1),
        criteriaVersionId: String(body.criteriaVersionId || 'v1'),
      });
      res.status(201).json({ exam: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create exam.' });
    }
  });

  app.post('/api/workspace/students', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const rollNumber = String(body.rollNumber || '').trim();
    const fullName = String(body.fullName || '').trim();
    const className = String(body.className || '').trim();
    if (!rollNumber || !fullName) {
      res.status(400).json({ error: 'Roll number and student full name are required.' });
      return;
    }
    try {
      const created = otpStore.createStudent(req.authUser, rollNumber, fullName, className);
      res.status(201).json({ student: created });
    } catch (error) {
      res.status(403).json({ error: error instanceof Error ? error.message : 'Forbidden' });
    }
  });

  app.delete('/api/workspace/students/:studentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const removed = otpStore.deleteStudent(req.authUser, String(req.params.studentId || ''));
      if (!removed) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Forbidden';
      res.status(403).json({ error: msg });
    }
  });

  app.post('/api/workspace/papers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as {
      paper?: Omit<GradedPaper, 'checkedByUid' | 'checkedByName' | 'createdAt' | 'updatedAt'>;
      isExisting?: boolean;
    };
    const paper = body.paper;
    if (!paper || !paper.examId || !paper.rollNumber) {
      res.status(400).json({ error: 'Paper examId and rollNumber are required.' });
      return;
    }
    try {
      const { paperId, ...rest } = paper;
      const saved = otpStore.saveGradedPaper(
        req.authUser,
        rest,
        body.isExisting ? paperId : undefined
      );
      res.json({ paper: saved });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Forbidden';
      res.status(403).json({ error: msg });
    }
  });

  // Upload PDF Answer Key (Admin only; saved securely on server disk outside client bundle)
  app.post(
    '/api/keys/upload',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      if (!req.authUser || req.authUser.role !== 'admin') {
        res.status(403).json({ error: 'Only administrators can upload answer key PDFs.' });
        return;
      }
      uploadPdf.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to process uploaded PDF file.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res: Response) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'PDF answer key file is required.' });
        return;
      }
      const isPdfMagic =
        file.buffer.length >= 5 && file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
      if (file.mimetype !== 'application/pdf' && !isPdfMagic) {
        res.status(400).json({ error: 'Only valid PDF files are accepted for answer keys.' });
        return;
      }

      const keyId = `key_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
      const targetPath = resolveConfinedKeyPath(keyId);
      if (!targetPath) {
        res.status(400).json({ error: 'Could not allocate safe key identifier.' });
        return;
      }

      fs.mkdirSync(KEYS_DIR, { recursive: true });
      fs.writeFileSync(targetPath, file.buffer);
      res.json({
        keyId,
        fileName: path.basename(file.originalname || 'answer-key.pdf').slice(0, 200),
        sizeBytes: file.size,
      });
    }
  );

  // Download/Preview PDF Answer Key (strictly Admin OR assigned Class+Subject checker)
  app.get('/api/keys/:keyId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const keyId = String(req.params.keyId || '');
    if (!otpStore.canActorAccessKey(req.authUser, keyId)) {
      res.status(403).json({
        error: 'Access denied. Ask an administrator to assign you to this class and subject before accessing its answer key.',
      });
      return;
    }
    const targetPath = resolveConfinedKeyPath(keyId);
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Answer key PDF not found on server.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${keyId}.pdf"`);
    res.sendFile(targetPath);
  });

  // Grade a scanned answer sheet page for Sections B & C (NO student name ever accepted or forwarded)
  app.post('/api/grade-page', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      const examId = String(body.examId || '').trim();
      const rollNumber = String(body.rollNumber || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      const subjectId = String(body.subjectId || '').trim().toLowerCase();
      const subjectName = String(body.subjectName || subjectId).trim().slice(0, 80);
      const criteriaText = String(body.criteriaText || '').trim().slice(0, 15000);
      const criteriaVersionNumber = Number(body.criteriaVersionNumber || 1);
      const keyId = String(body.keyId || '').trim();
      const keyNotes = String(body.keyNotes || '').trim().slice(0, 8000);
      const imageBase64 = String(body.imageBase64 || '').trim();
      const imageMimeType = String(body.imageMimeType || 'image/jpeg').trim();
      const useHighThinking = Boolean(body.useHighThinking);

      if (
        !otpStore.canActorAccessExamOrSubject(req.authUser, {
          examId: examId || undefined,
          keyId: keyId || undefined,
          subjectId: VALID_SUBJECT_IDS.has(subjectId) ? (subjectId as SubjectId) : undefined,
        })
      ) {
        res.status(403).json({
          error: 'Access denied. You are not assigned by Admin to check papers for this class and subject.',
        });
        return;
      }

      if (!rollNumber) {
        res.status(400).json({ error: 'Roll number is required.' });
        return;
      }
      if (!criteriaText || criteriaText.length < 10) {
        res.status(400).json({ error: 'Active subject marking criteria text is required.' });
        return;
      }
      if (!imageBase64 || !ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
        res.status(400).json({ error: 'A valid scanned answer page image (JPEG, PNG, or WebP) is required.' });
        return;
      }

      const ai = getGeminiClient();
      const enableSearch = SEARCH_VERIFICATION_SUBJECTS.has(subjectId);

      // Build multimodal input: optional PDF answer key + scanned student page image + strict instructions
      const inputBlocks: Array<Record<string, unknown>> = [];

      if (keyId) {
        const keyPath = resolveConfinedKeyPath(keyId);
        if (keyPath && fs.existsSync(keyPath)) {
          const pdfBytes = fs.readFileSync(keyPath);
          inputBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: pdfBytes.toString('base64'),
          });
        }
      }

      inputBlocks.push({
        type: 'image',
        mime_type: imageMimeType,
        data: imageBase64,
      });

      const promptLines = [
        `Subject: ${subjectName} (${subjectId})`,
        `Student Roll Number: ${rollNumber}`,
        `Criteria Version Applied: v${criteriaVersionNumber}`,
        '',
        '--- OFFICIAL MARKING CRITERIA (FOLLOW STRICTLY) ---',
        criteriaText,
        '',
        keyNotes ? `--- ANSWER KEY NOTES / SUMMARY ---\n${keyNotes}\n` : '',
        '--- TASK ---',
        'Carefully read and extract every handwritten answer on the scanned student page image above, then evaluate it against the attached PDF answer key (if provided) and the official marking criteria.',
        'Evaluate ONLY Section B (short questions) and Section C (long questions) visible on this page. Ignore Section A MCQs (those are checked by OMR).',
        'Rules:',
        '1. Award marks in steps of 0.5 ONLY (e.g., if working yields 2.25, award 2.5).',
        '2. Do NOT compute or return a grand total — return individual question marks so code performs all arithmetic.',
        '3. If handwriting is unclear, overwritten, cut off, or you are unsure, DO NOT GUESS: set needs_review = true and explain why in review_reason.',
        enableSearch
          ? '4. For Physics/Chemistry: ONLY use Google Search if the student wrote a scientific fact or alternative derivation NOT present in the key; if verified true, set verified_outside_key = true and note it briefly, otherwise set needs_review = true. Do not search for standard answers already matching the key.'
          : '4. Stick strictly to the subject criteria and answer key.',
        '5. Keep each remark concise (1 short sentence). Return ONLY a JSON object with a "questions" array matching the schema: { "questions": [{ "question_number": string, "section": "B"|"C", "marks_given": number, "total_marks": number, "remark": string, "needs_review": boolean, "review_reason": string, "verified_outside_key": boolean }] }.',
      ];

      inputBlocks.push({
        type: 'text',
        text: promptLines.join('\n'),
      });

      const systemInstruction =
        'You are a fast, accurate Sindh Board (Karachi) Matric examiner for Teach Matric. Accurately read handwritten student answers from the page image, follow the provided subject marking criteria strictly, never guess on unreadable handwriting, award marks in 0.5 increments only, keep remarks brief, and output clean structured JSON.';

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const requestParams: any = {
        model: DEFAULT_MODEL,
        input: inputBlocks,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: useHighThinking ? 'medium' : 'low',
        },
        store: false,
      };

      if (enableSearch) {
        requestParams.tools = [{ type: 'google_search' }];
      } else {
        requestParams.response_format = {
          type: 'text',
          mime_type: 'application/json',
          schema: GRADE_JSON_SCHEMA,
        };
      }

      const interaction = await ai.interactions.create(requestParams);
      const rawOutput = interaction.output_text || '';
      const parsed = extractJsonObject(rawOutput);
      const sources = enableSearch ? extractGroundingSources(interaction.steps) : [];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const usageObj = (interaction as any).usage || {};
      const inputTokens = Number(usageObj.total_input_tokens ?? usageObj.input_tokens ?? 2400);
      const outputTokens = Number(usageObj.total_output_tokens ?? usageObj.output_tokens ?? 450);

      res.json({
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        sources,
        usage: {
          inputTokens: Number.isFinite(inputTokens) ? inputTokens : 0,
          outputTokens: Number.isFinite(outputTokens) ? outputTokens : 0,
        },
        criteriaVersionNumber,
        modelUsed: DEFAULT_MODEL,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to grade page with AI.';
      res.status(502).json({ error: msg });
    }
  });

  // Multi-turn Gemini Marking Assistant Chatbot
  app.post('/api/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        messages?: Array<{ role?: string; content?: string }>;
        subjectContext?: string;
        criteriaContext?: string;
        useHighThinking?: boolean;
      };
      const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-16) : [];
      if (rawMessages.length === 0) {
        res.status(400).json({ error: 'At least one chat message is required.' });
        return;
      }

      const ai = getGeminiClient();
      const subjectContext = String(body.subjectContext || 'All Sindh Board Matric Subjects').slice(0, 120);
      const criteriaContext = String(body.criteriaContext || '').slice(0, 6000);
      const useHighThinking = Boolean(body.useHighThinking);

      const systemInstruction = [
        'You are the Teach Matric Sindh Board Marking Assistant for teachers in Karachi, Pakistan.',
        'Help teachers apply Sindh Board matric marking criteria fairly, resolve edge cases on partial credit, verify 0.5-step rounding (e.g., 2.25 -> 2.5), and interpret student mistakes across Maths, English, Physics, Chemistry, Computer, Biology, and Pakistan Studies.',
        'Keep responses crisp, structured, practical, and directly usable by a teacher marking papers.',
        `Active Subject Context: ${subjectContext}`,
        criteriaContext ? `Active Subject Criteria:\n${criteriaContext}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const transcript = rawMessages
        .map((m) => {
          const roleLabel = m.role === 'assistant' ? 'Assistant' : 'Teacher';
          const text = String(m.content || '').trim().slice(0, 2000);
          return `${roleLabel}: ${text}`;
        })
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model: DEFAULT_MODEL,
        input: `${transcript}\n\nRespond to the Teacher's latest message concisely and accurately.`,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: useHighThinking ? 'high' : 'low',
        },
        store: false,
      });

      res.json({
        reply: interaction.output_text?.trim() || 'I could not generate a response. Please try again.',
        thinkingUsed: useHighThinking,
        modelUsed: DEFAULT_MODEL,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Chat assistant request failed.';
      res.status(502).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Teach Matric server listening on http://localhost:${PORT}`);
  });
}

startServer();
