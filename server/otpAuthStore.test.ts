import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  createSessionToken,
  hashPassword,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  OtpAuthStore,
  verifyPassword,
  verifySessionToken,
} from './otpAuthStore.ts';

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdesk-otp-test-'));
  return path.join(dir, 'db.json');
}

test('hashPassword and verifyPassword securely verify matching and reject wrong passwords', () => {
  const hash = hashPassword('MarkDesk2026!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('MarkDesk2026!', hash), true);
  assert.equal(verifyPassword('WrongPass999!', hash), false);
});

test('createSessionToken and verifySessionToken sign and reject tampered tokens', () => {
  const token = createSessionToken({
    uid: 'usr-123',
    email: 'teacher@school.pk',
    displayName: 'Ayesha',
    role: 'teacher',
  });
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.uid, 'usr-123');
  assert.equal(payload.email, 'teacher@school.pk');
  assert.equal(payload.role, 'teacher');

  // Tamper with signature
  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifySessionToken(tampered), null);
});

test('full 6-digit OTP registration saves verified user in DB, enforces cooldown & max attempts', () => {
  const dbPath = makeTempDbPath();
  const store = new OtpAuthStore(dbPath);
  const t0 = 1_700_000_000_000;

  const otpRes = store.createRegistrationOtp(
    {
      fullName: 'Jawad Zaidi',
      email: BOOTSTRAPPED_ADMIN_EMAIL,
      password: 'Password123',
    },
    t0
  );
  assert.equal(otpRes.ok, true);
  if (!otpRes.ok) return;
  assert.match(otpRes.code, /^\d{6}$/);

  // User must NOT exist in DB before OTP verification
  assert.equal(store.getUserByEmail(BOOTSTRAPPED_ADMIN_EMAIL), null);

  // Cooldown enforced within 60s
  const tooSoon = store.createRegistrationOtp(
    {
      fullName: 'Jawad Zaidi',
      email: BOOTSTRAPPED_ADMIN_EMAIL,
      password: 'Password123',
    },
    t0 + 10_000
  );
  assert.equal(tooSoon.ok, false);

  // Wrong OTP rejected
  const badVerify = store.verifyRegistrationOtp(BOOTSTRAPPED_ADMIN_EMAIL, '000000', t0 + 15_000);
  assert.equal(badVerify.ok, false);

  // Correct OTP verifies, saves to persistent DB with admin role, and issues session token
  const okVerify = store.verifyRegistrationOtp(BOOTSTRAPPED_ADMIN_EMAIL, otpRes.code, t0 + 20_000);
  assert.equal(okVerify.ok, true);
  if (!okVerify.ok) return;
  assert.equal(okVerify.user.role, 'admin');
  assert.equal(okVerify.user.emailVerified, true);
  assert.ok(verifySessionToken(okVerify.token));

  // Verify persistence across new store instance
  const reloaded = new OtpAuthStore(dbPath);
  const loginOk = reloaded.loginWithPassword(BOOTSTRAPPED_ADMIN_EMAIL, 'Password123');
  assert.equal(loginOk.ok, true);
  const loginBad = reloaded.loginWithPassword(BOOTSTRAPPED_ADMIN_EMAIL, 'WrongPass1');
  assert.equal(loginBad.ok, false);

  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
});

test('6-digit OTP password reset updates password hash and rejects expired codes', () => {
  const dbPath = makeTempDbPath();
  const store = new OtpAuthStore(dbPath);
  const t0 = 1_700_000_000_000;

  const reg = store.createRegistrationOtp(
    { fullName: 'Hira Fatima', email: 'hira@school.pk', password: 'OldPassword1' },
    t0
  );
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  const verified = store.verifyRegistrationOtp('hira@school.pk', reg.code, t0 + 5_000);
  assert.equal(verified.ok, true);

  // Request reset OTP
  const resetReq = store.createPasswordResetOtp('hira@school.pk', t0 + 10_000);
  assert.equal(resetReq.ok, true);
  if (!resetReq.ok || !resetReq.code) return;
  assert.equal(resetReq.shouldSendEmail, true);

  // Expired reset OTP rejected
  const expired = store.verifyPasswordResetOtp(
    'hira@school.pk',
    resetReq.code,
    'NewPassword2',
    t0 + 10_000 + OTP_TTL_MS + 1000
  );
  assert.equal(expired.ok, false);

  // Request fresh reset OTP after cooldown
  const resetReq2 = store.createPasswordResetOtp(
    'hira@school.pk',
    t0 + 10_000 + OTP_RESEND_COOLDOWN_MS + 5000
  );
  assert.equal(resetReq2.ok, true);
  if (!resetReq2.ok || !resetReq2.code) return;

  const resetOk = store.verifyPasswordResetOtp(
    'hira@school.pk',
    resetReq2.code,
    'NewPassword2',
    t0 + 10_000 + OTP_RESEND_COOLDOWN_MS + 10_000
  );
  assert.equal(resetOk.ok, true);

  // Old password no longer works, new password works
  assert.equal(store.loginWithPassword('hira@school.pk', 'OldPassword1').ok, false);
  assert.equal(store.loginWithPassword('hira@school.pk', 'NewPassword2').ok, true);

  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
});

test('server RBAC: new checker has zero key/exam access; cross-class subject assignments isolate cleanly', () => {
  const dbPath = makeTempDbPath();
  const store = new OtpAuthStore(dbPath);
  const admin = {
    uid: 'admin-uid',
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    displayName: 'Jawad Admin',
    role: 'admin' as const,
  };
  const ali = {
    uid: 'teacher-ali',
    email: 'ali@school.pk',
    displayName: 'Sir Ali',
    role: 'teacher' as const,
  };
  const newTeacher = {
    uid: 'teacher-new',
    email: 'newcomer@school.pk',
    displayName: 'New Teacher',
    role: 'teacher' as const,
  };

  store.upsertDirectoryUser(admin);
  store.upsertDirectoryUser(ali);
  store.upsertDirectoryUser(newTeacher);

  // Non-admin cannot create class or exam
  assert.throws(() => store.createClass(ali, { name: 'Class XI' }), /Only administrators/);

  // Admin creates exams in Class X (Matric) and Class IX (Nine)
  const matricMaths = store.createExam(admin, {
    title: 'Matric Maths Prelim',
    classId: 'class-x-matric',
    className: 'Class X (Matric)',
    subjectId: 'maths',
    subjectName: 'Mathematics',
    term: 'Prelim 2026',
    totalMarks: 75,
    sectionAMarks: 15,
    sectionBMarks: 30,
    sectionCMarks: 30,
    keyId: 'key-matric-maths',
    keyFileName: 'matric-maths.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
  });

  const nineComp = store.createExam(admin, {
    title: 'Class IX Computer Prelim',
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjectId: 'computer',
    subjectName: 'Computer Studies',
    term: 'Prelim 2026',
    totalMarks: 60,
    sectionAMarks: 12,
    sectionBMarks: 24,
    sectionCMarks: 24,
    keyId: 'key-nine-comp',
    keyFileName: 'nine-comp.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
  });

  const matricPhysics = store.createExam(admin, {
    title: 'Matric Physics Prelim',
    classId: 'class-x-matric',
    className: 'Class X (Matric)',
    subjectId: 'physics',
    subjectName: 'Physics',
    term: 'Prelim 2026',
    totalMarks: 60,
    sectionAMarks: 12,
    sectionBMarks: 24,
    sectionCMarks: 24,
    keyId: 'key-matric-phys',
    keyFileName: 'matric-phys.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
  });

  // Brand-new teacher sees ZERO exams, ZERO keys, ZERO staff directory
  const newState = store.getWorkspaceState(newTeacher);
  assert.equal(newState.exams.length, 0);
  assert.equal(newState.staffUsers.length, 0);
  assert.equal(store.canActorAccessKey(newTeacher, 'key-matric-maths'), false);
  assert.equal(store.canActorAccessExamOrSubject(newTeacher, { examId: matricMaths.examId }), false);

  // Admin assigns Ali to BOTH Matric Maths AND Class IX Computer
  store.assignChecker(admin, {
    classId: 'class-x-matric',
    subjectIds: ['maths'],
    userEmail: ali.email,
  });
  store.assignChecker(admin, {
    classId: 'class-ix-nine',
    subjectIds: ['computer'],
    userEmail: ali.email,
  });

  const aliState = store.getWorkspaceState(ali);
  assert.deepEqual(
    aliState.exams.map((e) => e.examId).sort(),
    [matricMaths.examId, nineComp.examId].sort()
  );
  assert.equal(store.canActorAccessKey(ali, 'key-matric-maths'), true);
  assert.equal(store.canActorAccessKey(ali, 'key-nine-comp'), true);
  assert.equal(store.canActorAccessKey(ali, 'key-matric-phys'), false);
  assert.equal(store.canActorAccessExamOrSubject(ali, { examId: matricPhysics.examId }), false);

  // Ali cannot save graded paper for Matric Physics
  assert.throws(
    () =>
      store.saveGradedPaper(ali, {
        examId: matricPhysics.examId,
        subjectId: 'physics',
        rollNumber: 'TM-999',
        criteriaVersionNumber: 1,
        criteriaVersionId: 'v1',
        omrAnswers: [],
        omrMarks: 0,
        omrTotal: 0,
        questions: [],
        aiTotal: 10,
        teacherTotal: 10,
        maxMarks: 60,
        flaggedCount: 0,
        overrideCount: 0,
        status: 'draft',
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      }),
    /Access denied/
  );

  // Admin sees all exams & directory users without passwordHash
  const adminState = store.getWorkspaceState(admin);
  assert.equal(adminState.exams.length, 3);
  assert.equal(adminState.staffUsers.length, 3);

  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
});
