import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type {
  AuthUser,
  CheckerAssignment,
  CriteriaVersion,
  Exam,
  GradedPaper,
  SchoolClass,
  StaffUserSummary,
  Student,
  SubjectCriteria,
  SubjectId,
} from '../src/types';
import {
  assignmentMatchesUser,
  canAccessExam,
  canAccessKeyId,
  DEFAULT_CLASS_ID,
  DEFAULT_CLASS_NAME,
  filterAccessibleClasses,
  filterAccessibleExams,
  filterAccessiblePapers,
  makeAssignmentId,
  normalizeAccessEmail,
  slugifyClassId,
  type AccessActor,
} from '../src/utils/accessControl';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'syed.jawad.zaidi72@gmail.com';
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StoredUserRecord {
  uid: string;
  displayName: string;
  email: string;
  passwordHash: string;
  role: 'admin' | 'teacher';
  emailVerified: true;
  createdAt: string;
  updatedAt: string;
}

export interface PersistentDatabase {
  users: Record<string, StoredUserRecord>; // keyed by normalized lowercase email
  directory: Record<string, StaffUserSummary>; // all signed-in users (OTP + Google) keyed by normalized email
  classes: SchoolClass[];
  assignments: CheckerAssignment[];
  criteria: Partial<Record<SubjectId, SubjectCriteria>>;
  exams: Exam[];
  students: Student[];
  papers: GradedPaper[];
}

export interface PendingOtpRecord {
  email: string;
  purpose: 'register' | 'reset';
  codeHash: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
  // For pending registration only — user is NOT saved to DB until OTP is verified
  pendingFullName?: string;
  pendingPasswordHash?: string;
}

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'teacher';
  exp: number;
}

const DEFAULT_SEED_CLASSES: SchoolClass[] = [
  {
    classId: DEFAULT_CLASS_ID,
    name: DEFAULT_CLASS_NAME,
    description: 'Sindh Board Secondary School Certificate Part II',
    createdByUid: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    classId: 'class-ix-nine',
    name: 'Class IX (Nine)',
    description: 'Sindh Board Secondary School Certificate Part I',
    createdByUid: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const DEFAULT_DB: PersistentDatabase = {
  users: {},
  directory: {},
  classes: DEFAULT_SEED_CLASSES.map((c) => ({ ...c })),
  assignments: [],
  criteria: {},
  exams: [],
  students: [],
  papers: [],
};

// Runtime secret: read from process.env.SESSION_SECRET with cryptographic random fallback
const RUNTIME_SIGNING_SECRET =
  (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : null) || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexKey, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(email: string, purpose: 'register' | 'reset', code: string): string {
  return crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(`${purpose}:${email.toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function verifyOtpHash(
  email: string,
  purpose: 'register' | 'reset',
  code: string,
  expectedHash: string
): boolean {
  const candidate = hashOtpCode(email, purpose, code);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(user: {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'teacher';
}): string {
  const payload: SessionTokenPayload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `mdk.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith('mdk.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed?.uid || !parsed?.email || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    if (parsed.role !== 'admin' && parsed.role !== 'teacher') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function makeSafeServerId(prefix: string): string {
  const rand = crypto.randomBytes(5).toString('hex');
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export class OtpAuthStore {
  private readonly dbFilePath: string;
  private db: PersistentDatabase;
  private readonly otpMap = new Map<string, PendingOtpRecord>();

  constructor(dbFilePath?: string) {
    this.dbFilePath = dbFilePath || path.resolve(process.cwd(), 'data', 'markdesk-db.json');
    fs.mkdirSync(path.dirname(this.dbFilePath), { recursive: true });
    this.db = this.loadFromDisk();
  }

  private loadFromDisk(): PersistentDatabase {
    if (!fs.existsSync(this.dbFilePath)) {
      return {
        users: {},
        directory: {},
        classes: DEFAULT_SEED_CLASSES.map((c) => ({ ...c })),
        assignments: [],
        criteria: {},
        exams: [],
        students: [],
        papers: [],
      };
    }
    try {
      const raw = fs.readFileSync(this.dbFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistentDatabase>;
      const users = parsed.users && typeof parsed.users === 'object' ? parsed.users : {};
      const directory: Record<string, StaffUserSummary> =
        parsed.directory && typeof parsed.directory === 'object' ? { ...parsed.directory } : {};

      // Backfill directory from registered OTP users if missing
      for (const [emailKey, rec] of Object.entries(users)) {
        if (!directory[emailKey]) {
          directory[emailKey] = {
            uid: rec.uid,
            displayName: rec.displayName,
            email: rec.email,
            role: rec.role,
            createdAt: rec.createdAt,
          };
        }
      }

      const classes =
        Array.isArray(parsed.classes) && parsed.classes.length > 0
          ? parsed.classes
          : DEFAULT_SEED_CLASSES.map((c) => ({ ...c }));

      const classNameById = new Map(classes.map((c) => [c.classId, c.name]));

      // Backfill any legacy exams without classId into default Matric class
      const exams: Exam[] = Array.isArray(parsed.exams)
        ? parsed.exams.map((exam) => ({
            ...exam,
            classId: exam.classId || DEFAULT_CLASS_ID,
            className: exam.className || classNameById.get(exam.classId || DEFAULT_CLASS_ID) || DEFAULT_CLASS_NAME,
          }))
        : [];

      return {
        users,
        directory,
        classes,
        assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
        criteria: parsed.criteria && typeof parsed.criteria === 'object' ? parsed.criteria : {},
        exams,
        students: Array.isArray(parsed.students) ? parsed.students : [],
        papers: Array.isArray(parsed.papers) ? parsed.papers : [],
      };
    } catch {
      return {
        ...DEFAULT_DB,
        users: {},
        directory: {},
        classes: DEFAULT_SEED_CLASSES.map((c) => ({ ...c })),
        assignments: [],
        criteria: {},
        exams: [],
        students: [],
        papers: [],
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbFilePath);
  }

  private otpKey(purpose: 'register' | 'reset', email: string): string {
    return `${purpose}:${email.trim().toLowerCase()}`;
  }

  public getUserByEmail(email: string): StoredUserRecord | null {
    const norm = email.trim().toLowerCase();
    return this.db.users[norm] || null;
  }

  public getUserByUid(uid: string): StoredUserRecord | null {
    for (const user of Object.values(this.db.users)) {
      if (user.uid === uid) return user;
    }
    return null;
  }

  public toAuthUser(record: StoredUserRecord): AuthUser {
    return {
      uid: record.uid,
      displayName: record.displayName,
      email: record.email,
      role: record.role,
      emailVerified: true,
      isDemo: false,
      authProvider: 'otp',
    };
  }

  public createRegistrationOtp(
    input: { fullName: string; email: string; password: string },
    now = Date.now()
  ): { ok: true; code: string; email: string } | { ok: false; status: number; error: string; retryAfterSec?: number } {
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanName = input.fullName.trim().replace(/\s+/g, ' ').slice(0, 120);

    if (this.db.users[cleanEmail]) {
      return {
        ok: false,
        status: 409,
        error: 'An account with this email already exists. Please sign in or use Forgot Password.',
      };
    }

    const key = this.otpKey('register', cleanEmail);
    const existing = this.otpMap.get(key);
    if (existing && now - existing.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000);
      return {
        ok: false,
        status: 429,
        error: `Please wait ${retryAfterSec} seconds before requesting a new verification code.`,
        retryAfterSec,
      };
    }

    const code = generateSixDigitOtp();
    this.otpMap.set(key, {
      email: cleanEmail,
      purpose: 'register',
      codeHash: hashOtpCode(cleanEmail, 'register', code),
      expiresAt: now + OTP_TTL_MS,
      createdAt: now,
      attempts: 0,
      pendingFullName: cleanName,
      pendingPasswordHash: hashPassword(input.password),
    });

    return { ok: true, code, email: cleanEmail };
  }

  public clearOtp(purpose: 'register' | 'reset', email: string): void {
    this.otpMap.delete(this.otpKey(purpose, email));
  }

  public verifyRegistrationOtp(
    email: string,
    code: string,
    now = Date.now()
  ): { ok: true; user: AuthUser; token: string } | { ok: false; status: number; error: string } {
    const cleanEmail = email.trim().toLowerCase();
    const key = this.otpKey('register', cleanEmail);
    const pending = this.otpMap.get(key);

    if (!pending || !pending.pendingFullName || !pending.pendingPasswordHash) {
      return {
        ok: false,
        status: 400,
        error: 'No active verification code found for this email. Please request a new 6-digit code.',
      };
    }

    if (now > pending.expiresAt) {
      this.otpMap.delete(key);
      return {
        ok: false,
        status: 400,
        error: 'This verification code has expired. Please request a new 6-digit code.',
      };
    }

    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      this.otpMap.delete(key);
      return {
        ok: false,
        status: 429,
        error: 'Too many incorrect attempts. Please request a fresh 6-digit verification code.',
      };
    }

    if (!verifyOtpHash(cleanEmail, 'register', code, pending.codeHash)) {
      pending.attempts += 1;
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - pending.attempts);
      return {
        ok: false,
        status: 400,
        error:
          remaining > 0
            ? `Incorrect 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Please request a fresh 6-digit verification code.',
      };
    }

    if (this.db.users[cleanEmail]) {
      this.otpMap.delete(key);
      return {
        ok: false,
        status: 409,
        error: 'This email is already registered. Please sign in.',
      };
    }

    const isoNow = new Date(now).toISOString();
    const isAdmin = cleanEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const record: StoredUserRecord = {
      uid: makeSafeServerId('usr'),
      displayName: pending.pendingFullName,
      email: cleanEmail,
      passwordHash: pending.pendingPasswordHash,
      role: isAdmin ? 'admin' : 'teacher',
      emailVerified: true,
      createdAt: isoNow,
      updatedAt: isoNow,
    };

    this.db.users[cleanEmail] = record;
    this.db.directory[cleanEmail] = {
      uid: record.uid,
      displayName: record.displayName,
      email: record.email,
      role: record.role,
      createdAt: record.createdAt,
    };
    this.linkAssignmentsForUser(record);
    this.persist();
    this.otpMap.delete(key);

    const authUser = this.toAuthUser(record);
    const token = createSessionToken(authUser);
    return { ok: true, user: authUser, token };
  }

  public loginWithPassword(
    email: string,
    password: string
  ): { ok: true; user: AuthUser; token: string } | { ok: false; status: number; error: string } {
    const cleanEmail = email.trim().toLowerCase();
    const record = this.db.users[cleanEmail];
    if (!record || !verifyPassword(password, record.passwordHash)) {
      return {
        ok: false,
        status: 401,
        error: 'Invalid email or password. Please check your credentials or use Forgot Password.',
      };
    }
    const authUser = this.toAuthUser(record);
    const token = createSessionToken(authUser);
    return { ok: true, user: authUser, token };
  }

  public createPasswordResetOtp(
    email: string,
    now = Date.now()
  ):
    | { ok: true; shouldSendEmail: boolean; code?: string; email: string; displayName?: string }
    | { ok: false; status: number; error: string; retryAfterSec?: number } {
    const cleanEmail = email.trim().toLowerCase();
    const record = this.db.users[cleanEmail];

    const key = this.otpKey('reset', cleanEmail);
    const existing = this.otpMap.get(key);
    if (existing && now - existing.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000);
      return {
        ok: false,
        status: 429,
        error: `Please wait ${retryAfterSec} seconds before requesting another reset code.`,
        retryAfterSec,
      };
    }

    if (!record) {
      // Non-enumerating response: don't reveal whether account exists
      return { ok: true, shouldSendEmail: false, email: cleanEmail };
    }

    const code = generateSixDigitOtp();
    this.otpMap.set(key, {
      email: cleanEmail,
      purpose: 'reset',
      codeHash: hashOtpCode(cleanEmail, 'reset', code),
      expiresAt: now + OTP_TTL_MS,
      createdAt: now,
      attempts: 0,
    });

    return {
      ok: true,
      shouldSendEmail: true,
      code,
      email: cleanEmail,
      displayName: record.displayName,
    };
  }

  public verifyPasswordResetOtp(
    email: string,
    code: string,
    newPassword: string,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    const cleanEmail = email.trim().toLowerCase();
    const key = this.otpKey('reset', cleanEmail);
    const pending = this.otpMap.get(key);

    if (!pending) {
      return {
        ok: false,
        status: 400,
        error: 'No active reset code found for this email. Please request a new 6-digit code.',
      };
    }

    if (now > pending.expiresAt) {
      this.otpMap.delete(key);
      return {
        ok: false,
        status: 400,
        error: 'This reset code has expired. Please request a new 6-digit code.',
      };
    }

    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      this.otpMap.delete(key);
      return {
        ok: false,
        status: 429,
        error: 'Too many incorrect attempts. Please request a new 6-digit reset code.',
      };
    }

    if (!verifyOtpHash(cleanEmail, 'reset', code, pending.codeHash)) {
      pending.attempts += 1;
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - pending.attempts);
      return {
        ok: false,
        status: 400,
        error:
          remaining > 0
            ? `Incorrect 6-digit reset code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Please request a new 6-digit reset code.',
      };
    }

    const record = this.db.users[cleanEmail];
    if (!record) {
      this.otpMap.delete(key);
      return { ok: false, status: 400, error: 'Account no longer exists.' };
    }

    record.passwordHash = hashPassword(newPassword);
    record.updatedAt = new Date(now).toISOString();
    this.persist();
    this.otpMap.delete(key);
    return { ok: true };
  }

  // --- Unified Staff Directory, Classes & Checker Assignments (OTP + Google) ---

  private linkAssignmentsForUser(user: { uid: string; email: string; displayName: string }): boolean {
    const normEmail = normalizeAccessEmail(user.email);
    if (!normEmail) return false;
    let changed = false;
    for (const a of this.db.assignments) {
      if (normalizeAccessEmail(a.userEmail) === normEmail) {
        if (a.userUid !== user.uid || a.userName !== user.displayName) {
          a.userUid = user.uid;
          a.userName = user.displayName;
          changed = true;
        }
      }
    }
    return changed;
  }

  public upsertDirectoryUser(user: {
    uid: string;
    displayName: string;
    email: string;
    role: 'admin' | 'teacher';
  }): void {
    const normEmail = normalizeAccessEmail(user.email);
    if (!normEmail || !user.uid) return;
    const existing = this.db.directory[normEmail];
    const cleanName = (user.displayName || normEmail.split('@')[0] || 'Teacher').trim().slice(0, 120);
    const changedProfile =
      !existing ||
      existing.uid !== user.uid ||
      existing.displayName !== cleanName ||
      existing.role !== user.role;

    if (changedProfile) {
      this.db.directory[normEmail] = {
        uid: user.uid,
        displayName: cleanName,
        email: normEmail,
        role: user.role,
        createdAt: existing?.createdAt || new Date().toISOString(),
      };
    }

    const linkedAssignments = this.linkAssignmentsForUser({
      uid: user.uid,
      email: normEmail,
      displayName: cleanName,
    });

    if (changedProfile || linkedAssignments) {
      this.persist();
    }
  }

  public listDirectoryUsers(actor: { role: 'admin' | 'teacher' }): StaffUserSummary[] {
    if (actor.role !== 'admin') return [];
    return Object.values(this.db.directory).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );
  }

  public createClass(
    actor: { uid: string; role: 'admin' | 'teacher' },
    input: { name: string; description?: string }
  ): SchoolClass {
    if (actor.role !== 'admin') {
      throw new Error('Only administrators can create classes.');
    }
    const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (cleanName.length < 2) {
      throw new Error('Class name must be at least 2 characters.');
    }
    const duplicateName = this.db.classes.find(
      (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicateName) {
      throw new Error(`A class named "${duplicateName.name}" already exists.`);
    }

    let classId = slugifyClassId(cleanName);
    if (this.db.classes.some((c) => c.classId === classId)) {
      classId = `${classId}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const now = new Date().toISOString();
    const created: SchoolClass = {
      classId,
      name: cleanName,
      description: (input.description || '').trim().slice(0, 200),
      createdByUid: actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    this.db.classes = [...this.db.classes, created];
    this.persist();
    return created;
  }

  public deleteClass(actor: { role: 'admin' | 'teacher' }, classId: string): boolean {
    if (actor.role !== 'admin') {
      throw new Error('Only administrators can delete classes.');
    }
    const target = this.db.classes.find((c) => c.classId === classId);
    if (!target) return false;
    const examCount = this.db.exams.filter((e) => e.classId === classId).length;
    if (examCount > 0) {
      throw new Error(
        `Cannot delete "${target.name}" while ${examCount} exam${examCount === 1 ? '' : 's'} belong to it.`
      );
    }
    this.db.classes = this.db.classes.filter((c) => c.classId !== classId);
    this.db.assignments = this.db.assignments.filter((a) => a.classId !== classId);
    this.persist();
    return true;
  }

  public assignChecker(
    actor: { uid: string; role: 'admin' | 'teacher' },
    input: {
      classId: string;
      subjectIds: SubjectId[];
      userEmail: string;
      userName?: string;
      userUid?: string;
    }
  ): CheckerAssignment[] {
    if (actor.role !== 'admin') {
      throw new Error('Only administrators can assign checkers to classes.');
    }
    const schoolClass = this.db.classes.find((c) => c.classId === input.classId);
    if (!schoolClass) {
      throw new Error('Selected class does not exist.');
    }
    const cleanEmail = normalizeAccessEmail(input.userEmail);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid checker email address is required.');
    }
    if (!Array.isArray(input.subjectIds) || input.subjectIds.length === 0) {
      throw new Error('Select at least one subject to assign.');
    }

    const dirEntry = this.db.directory[cleanEmail];
    const resolvedUid = dirEntry?.uid || input.userUid || '';
    const resolvedName = (
      dirEntry?.displayName ||
      input.userName ||
      cleanEmail.split('@')[0] ||
      'Checker'
    )
      .trim()
      .slice(0, 120);

    const now = new Date().toISOString();
    const createdOrUpdated: CheckerAssignment[] = [];

    for (const subjectId of input.subjectIds) {
      const assignmentId = makeAssignmentId(schoolClass.classId, subjectId, cleanEmail);
      const existingIdx = this.db.assignments.findIndex((a) => a.assignmentId === assignmentId);
      const record: CheckerAssignment = {
        assignmentId,
        classId: schoolClass.classId,
        className: schoolClass.name,
        subjectId,
        userUid: resolvedUid,
        userEmail: cleanEmail,
        userName: resolvedName,
        assignedByUid: actor.uid,
        createdAt: existingIdx >= 0 ? this.db.assignments[existingIdx].createdAt : now,
      };
      if (existingIdx >= 0) {
        this.db.assignments[existingIdx] = record;
      } else {
        this.db.assignments.push(record);
      }
      createdOrUpdated.push(record);
    }

    this.persist();
    return createdOrUpdated;
  }

  public removeAssignment(actor: { role: 'admin' | 'teacher' }, assignmentId: string): boolean {
    if (actor.role !== 'admin') {
      throw new Error('Only administrators can remove checker assignments.');
    }
    const prevLen = this.db.assignments.length;
    this.db.assignments = this.db.assignments.filter((a) => a.assignmentId !== assignmentId);
    if (this.db.assignments.length === prevLen) return false;
    this.persist();
    return true;
  }

  public canActorAccessKey(actor: AccessActor, keyId: string): boolean {
    return canAccessKeyId(actor, keyId, this.db.exams, this.db.assignments);
  }

  public canActorAccessExamOrSubject(
    actor: AccessActor,
    params: { examId?: string; keyId?: string; subjectId?: SubjectId }
  ): boolean {
    if (actor.role === 'admin') return true;
    if (params.examId) {
      const exam = this.db.exams.find((e) => e.examId === params.examId);
      if (!exam) return false;
      if (params.keyId && exam.keyId && exam.keyId !== params.keyId) {
        // Prevent passing another exam's keyId
        return canAccessKeyId(actor, params.keyId, this.db.exams, this.db.assignments);
      }
      return canAccessExam(actor, exam, this.db.assignments);
    }
    if (params.keyId) {
      return canAccessKeyId(actor, params.keyId, this.db.exams, this.db.assignments);
    }
    return false;
  }

  // --- Workspace Data Operations (Unified for OTP & Google Staff Accounts) ---

  public getWorkspaceState(user: AccessActor): {
    classes: SchoolClass[];
    assignments: CheckerAssignment[];
    staffUsers: StaffUserSummary[];
    criteria: Partial<Record<SubjectId, SubjectCriteria>>;
    exams: Exam[];
    students: Student[];
    papers: GradedPaper[];
  } {
    const isAdmin = user.role === 'admin';
    const userAssignments = isAdmin
      ? this.db.assignments
      : this.db.assignments.filter((a) => assignmentMatchesUser(a, user));
    const hasAnyAssignment = isAdmin || userAssignments.length > 0;

    return {
      classes: filterAccessibleClasses(user, this.db.classes, this.db.assignments),
      assignments: userAssignments,
      staffUsers: isAdmin ? this.listDirectoryUsers(user) : [],
      criteria: this.db.criteria,
      exams: filterAccessibleExams(user, this.db.exams, this.db.assignments),
      students: hasAnyAssignment ? this.db.students : [],
      papers: filterAccessiblePapers(user, this.db.papers, this.db.exams, this.db.assignments),
    };
  }

  public saveCriteriaVersion(
    user: { uid: string; displayName: string; role: 'admin' | 'teacher' },
    subjectId: SubjectId,
    subjectName: string,
    newText: string,
    changeNote: string
  ): SubjectCriteria {
    if (user.role !== 'admin') {
      throw new Error('Only administrators can edit subject marking criteria.');
    }
    const existing = this.db.criteria[subjectId];
    const nextVersionNumber = (existing?.currentVersionNumber || 0) + 1;
    const versionId = `v${nextVersionNumber}`;
    const now = new Date().toISOString();
    const cleanText = newText.trim().slice(0, 15000);
    const cleanNote = changeNote.trim().slice(0, 400);

    const newVersion: CriteriaVersion = {
      versionId,
      subjectId,
      versionNumber: nextVersionNumber,
      text: cleanText,
      changeNote: cleanNote,
      authorUid: user.uid,
      authorName: user.displayName.slice(0, 120),
      createdAt: now,
    };

    const updated: SubjectCriteria = {
      subjectId,
      subjectName: subjectName.slice(0, 80),
      currentVersionNumber: nextVersionNumber,
      currentVersionId: versionId,
      currentText: cleanText,
      updatedByUid: user.uid,
      updatedByName: user.displayName.slice(0, 120),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      versions: [newVersion, ...(existing?.versions || [])],
    };

    this.db.criteria[subjectId] = updated;
    this.persist();
    return updated;
  }

  public initCriteriaDefaults(
    user: { uid: string; displayName: string; role: 'admin' | 'teacher' },
    templates: Array<{ subjectId: SubjectId; subjectName: string; text: string }>
  ): Partial<Record<SubjectId, SubjectCriteria>> {
    if (user.role !== 'admin') {
      throw new Error('Only administrators can initialize marking criteria.');
    }
    for (const item of templates) {
      if (!this.db.criteria[item.subjectId]) {
        this.saveCriteriaVersion(
          user,
          item.subjectId,
          item.subjectName,
          item.text,
          'Initial official Sindh Board matric marking criteria'
        );
      }
    }
    return this.db.criteria;
  }

  public createExam(
    user: { uid: string; role: 'admin' | 'teacher' },
    input: Omit<Exam, 'examId' | 'createdByUid' | 'createdAt' | 'updatedAt'>
  ): Exam {
    if (user.role !== 'admin') {
      throw new Error('Only administrators can create exams and upload answer keys.');
    }
    const targetClass =
      this.db.classes.find((c) => c.classId === input.classId) ||
      this.db.classes[0];
    if (!targetClass) {
      throw new Error('Create a class first before adding an exam.');
    }
    const now = new Date().toISOString();
    const created: Exam = {
      ...input,
      examId: makeSafeServerId(`exam-${input.subjectId}`),
      classId: targetClass.classId,
      className: targetClass.name,
      title: input.title.trim().slice(0, 160),
      term: input.term.trim().slice(0, 80),
      keyNotes: (input.keyNotes || '').slice(0, 8000),
      createdByUid: user.uid,
      createdAt: now,
      updatedAt: now,
    };
    this.db.exams = [created, ...this.db.exams];
    this.persist();
    return created;
  }

  public createStudent(
    user: AccessActor,
    rollNumber: string,
    fullName: string,
    className: string
  ): Student {
    if (
      user.role !== 'admin' &&
      !this.db.assignments.some((a) => assignmentMatchesUser(a, user))
    ) {
      throw new Error('You must be assigned to a class before adding students.');
    }
    const now = new Date().toISOString();
    const created: Student = {
      studentId: makeSafeServerId('stu'),
      rollNumber: rollNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40),
      fullName: fullName.trim().slice(0, 120),
      className: className.trim().slice(0, 60),
      createdByUid: user.uid,
      createdAt: now,
      updatedAt: now,
    };
    this.db.students = [...this.db.students, created].sort((a, b) =>
      a.rollNumber.localeCompare(b.rollNumber)
    );
    this.persist();
    return created;
  }

  public deleteStudent(user: { uid: string; role: 'admin' | 'teacher' }, studentId: string): boolean {
    const target = this.db.students.find((s) => s.studentId === studentId);
    if (!target) return false;
    if (user.role !== 'admin' && target.createdByUid !== user.uid) {
      throw new Error('You do not have permission to delete this student.');
    }
    this.db.students = this.db.students.filter((s) => s.studentId !== studentId);
    this.persist();
    return true;
  }

  public saveGradedPaper(
    user: AccessActor & { displayName: string },
    paperInput: Omit<GradedPaper, 'paperId' | 'checkedByUid' | 'checkedByName' | 'createdAt' | 'updatedAt'>,
    existingPaperId?: string
  ): GradedPaper {
    const targetExam = this.db.exams.find((e) => e.examId === paperInput.examId);
    if (!targetExam) {
      throw new Error('Exam not found.');
    }
    if (!canAccessExam(user, targetExam, this.db.assignments)) {
      throw new Error(
        `Access denied: you are not assigned to check ${targetExam.className} — ${targetExam.subjectName}.`
      );
    }

    const now = new Date().toISOString();
    const existing = existingPaperId
      ? this.db.papers.find((p) => p.paperId === existingPaperId)
      : undefined;

    if (existing) {
      if (user.role !== 'admin' && existing.checkedByUid !== user.uid) {
        throw new Error('You do not have permission to update this paper.');
      }
      const updated: GradedPaper = {
        ...existing,
        ...paperInput,
        classId: targetExam.classId,
        paperId: existing.paperId,
        checkedByUid: existing.checkedByUid,
        checkedByName: existing.checkedByName,
        createdAt: existing.createdAt,
        updatedAt: now,
      };
      this.db.papers = this.db.papers.map((p) => (p.paperId === existing.paperId ? updated : p));
      this.persist();
      return updated;
    }

    const created: GradedPaper = {
      ...paperInput,
      classId: targetExam.classId,
      paperId: makeSafeServerId('ppr'),
      checkedByUid: user.uid,
      checkedByName: user.displayName.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    };
    this.db.papers = [created, ...this.db.papers];
    this.persist();
    return created;
  }
}

export function isSmtpConfigured(): boolean {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  return Boolean(user && pass);
}

export async function sendOtpEmail(params: {
  to: string;
  code: string;
  purpose: 'register' | 'reset';
  recipientName?: string;
}): Promise<void> {
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);

  if (!smtpUser || !smtpPass) {
    throw new Error(
      'Email sending is not configured yet. Please set SMTP_USER and SMTP_PASS (16-letter Gmail App Password) in AI Studio Settings → Secrets.'
    );
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  const escapeHtml = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const isReset = params.purpose === 'reset';
  const subject = isReset
    ? `${params.code} is your MarkDesk password reset code`
    : `${params.code} is your MarkDesk verification code`;
  const greetingText = params.recipientName ? `Hi ${params.recipientName},` : 'Hello,';
  const greetingHtml = params.recipientName ? `Hi ${escapeHtml(params.recipientName)},` : 'Hello,';
  const actionLine = isReset
    ? 'Use the 6-digit code below to reset your MarkDesk password:'
    : 'Use the 6-digit code below to verify your email and finish creating your MarkDesk account:';

  const text = `${greetingText}\n\n${actionLine}\n\n${params.code}\n\nThis code expires in 10 minutes. If you did not request this, you can safely ignore this email.\n\n— MarkDesk Examination Desk`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #ffffff; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px;">
      <div style="font-size: 18px; font-weight: 800; letter-spacing: -0.02em; color: #020617; margin-bottom: 16px;">MarkDesk</div>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 12px 0;">${greetingHtml}</p>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 20px 0;">${actionLine}</p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-family: 'Courier New', Courier, monospace; font-size: 32px; font-weight: 800; letter-spacing: 0.25em; color: #020617;">${params.code}</span>
      </div>
      <p style="font-size: 12px; line-height: 1.5; color: #64748b; margin: 0;">This verification code expires in <strong>10 minutes</strong>. If you didn&apos;t request this email, you can safely ignore it.</p>
    </div>
  `;

  await transporter.sendMail({
    from: `"MarkDesk" <${smtpUser}>`,
    to: params.to,
    subject,
    text,
    html,
  });
}
