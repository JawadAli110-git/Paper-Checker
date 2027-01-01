import test from 'node:test';
import assert from 'node:assert/strict';
import type { CheckerAssignment, Exam, GradedPaper } from '../types';
import {
  canAccessClassSubject,
  canAccessKeyId,
  filterAccessibleExams,
  filterAccessiblePapers,
  getUserAssignmentSummary,
  makeAssignmentId,
  type AccessActor,
} from './accessControl';

const ADMIN: AccessActor = {
  uid: 'admin-1',
  email: 'syed.jawad.zaidi72@gmail.com',
  role: 'admin',
};

const NEW_USER: AccessActor = {
  uid: 'teacher-new',
  email: 'new.checker@school.edu.pk',
  role: 'teacher',
};

const SHARED_CHECKER: AccessActor = {
  uid: 'teacher-ali',
  email: 'ali.khan@school.edu.pk',
  role: 'teacher',
};

const NINE_ONLY_CHECKER: AccessActor = {
  uid: 'teacher-sara',
  email: 'sara.ahmed@school.edu.pk',
  role: 'teacher',
};

const EXAMS: Exam[] = [
  {
    examId: 'exam-matric-maths',
    title: 'Matric Maths',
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
    createdByUid: 'admin-1',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
  {
    examId: 'exam-matric-physics',
    title: 'Matric Physics',
    classId: 'class-x-matric',
    className: 'Class X (Matric)',
    subjectId: 'physics',
    subjectName: 'Physics',
    term: 'Prelim 2026',
    totalMarks: 60,
    sectionAMarks: 12,
    sectionBMarks: 24,
    sectionCMarks: 24,
    keyId: 'key-matric-physics',
    keyFileName: 'matric-physics.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    createdByUid: 'admin-1',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
  {
    examId: 'exam-nine-computer',
    title: 'Class IX Computer',
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjectId: 'computer',
    subjectName: 'Computer Studies',
    term: 'Prelim 2026',
    totalMarks: 60,
    sectionAMarks: 12,
    sectionBMarks: 24,
    sectionCMarks: 24,
    keyId: 'key-nine-computer',
    keyFileName: 'nine-computer.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    createdByUid: 'admin-1',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
  {
    examId: 'exam-nine-maths',
    title: 'Class IX Maths',
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjectId: 'maths',
    subjectName: 'Mathematics',
    term: 'Prelim 2026',
    totalMarks: 75,
    sectionAMarks: 15,
    sectionBMarks: 30,
    sectionCMarks: 30,
    keyId: 'key-nine-maths',
    keyFileName: 'nine-maths.pdf',
    keyNotes: '',
    omrKey: [],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    createdByUid: 'admin-1',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
];

const PAPERS: GradedPaper[] = EXAMS.map((e, i) => ({
  paperId: `paper-${i}`,
  examId: e.examId,
  classId: e.classId,
  subjectId: e.subjectId,
  rollNumber: `R-${100 + i}`,
  criteriaVersionNumber: 1,
  criteriaVersionId: 'v1',
  omrAnswers: [],
  omrMarks: 0,
  omrTotal: 0,
  questions: [],
  aiTotal: 50,
  teacherTotal: 50,
  maxMarks: 75,
  flaggedCount: 0,
  overrideCount: 0,
  status: 'finalized',
  inputTokens: 100,
  outputTokens: 50,
  estimatedCostUsd: 0.001,
  checkedByUid: 'admin-1',
  checkedByName: 'Admin',
  createdAt: '2026-03-02T00:00:00.000Z',
  updatedAt: '2026-03-02T00:00:00.000Z',
}));

const ASSIGNMENTS: CheckerAssignment[] = [
  // Ali is a shared checker: Class X (Matric) Maths + Class IX (Nine) Computer
  {
    assignmentId: makeAssignmentId('class-x-matric', 'maths', SHARED_CHECKER.email),
    classId: 'class-x-matric',
    className: 'Class X (Matric)',
    subjectId: 'maths',
    userUid: SHARED_CHECKER.uid,
    userEmail: SHARED_CHECKER.email,
    userName: 'Ali Khan',
    assignedByUid: ADMIN.uid,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  {
    assignmentId: makeAssignmentId('class-ix-nine', 'computer', SHARED_CHECKER.email),
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjectId: 'computer',
    userUid: SHARED_CHECKER.uid,
    userEmail: SHARED_CHECKER.email,
    userName: 'Ali Khan',
    assignedByUid: ADMIN.uid,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  // Sara is ONLY assigned to Class IX Maths (cannot see Matric Maths!)
  {
    assignmentId: makeAssignmentId('class-ix-nine', 'maths', NINE_ONLY_CHECKER.email),
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjectId: 'maths',
    userUid: '', // pre-assigned by email before signup!
    userEmail: NINE_ONLY_CHECKER.email.toUpperCase(),
    userName: 'Sara Ahmed',
    assignedByUid: ADMIN.uid,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
];

test('newly registered non-admin user has default-deny (zero exams, keys, papers)', () => {
  assert.equal(canAccessClassSubject(NEW_USER, ASSIGNMENTS, 'class-x-matric', 'maths'), false);
  assert.equal(canAccessClassSubject(NEW_USER, ASSIGNMENTS, 'class-ix-nine', 'computer'), false);
  assert.equal(filterAccessibleExams(NEW_USER, EXAMS, ASSIGNMENTS).length, 0);
  assert.equal(filterAccessiblePapers(NEW_USER, PAPERS, EXAMS, ASSIGNMENTS).length, 0);
  assert.equal(canAccessKeyId(NEW_USER, 'key-matric-maths', EXAMS, ASSIGNMENTS), false);
});

test('cross-class shared checker accesses Matric Maths and Class IX Computer ONLY', () => {
  assert.equal(canAccessClassSubject(SHARED_CHECKER, ASSIGNMENTS, 'class-x-matric', 'maths'), true);
  assert.equal(canAccessClassSubject(SHARED_CHECKER, ASSIGNMENTS, 'class-ix-nine', 'computer'), true);
  // Blocked from Matric Physics and Class IX Maths!
  assert.equal(canAccessClassSubject(SHARED_CHECKER, ASSIGNMENTS, 'class-x-matric', 'physics'), false);
  assert.equal(canAccessClassSubject(SHARED_CHECKER, ASSIGNMENTS, 'class-ix-nine', 'maths'), false);

  const visibleExams = filterAccessibleExams(SHARED_CHECKER, EXAMS, ASSIGNMENTS);
  assert.deepEqual(
    visibleExams.map((e) => e.examId),
    ['exam-matric-maths', 'exam-nine-computer']
  );

  const visiblePapers = filterAccessiblePapers(SHARED_CHECKER, PAPERS, EXAMS, ASSIGNMENTS);
  assert.deepEqual(
    visiblePapers.map((p) => p.examId),
    ['exam-matric-maths', 'exam-nine-computer']
  );

  assert.equal(canAccessKeyId(SHARED_CHECKER, 'key-matric-maths', EXAMS, ASSIGNMENTS), true);
  assert.equal(canAccessKeyId(SHARED_CHECKER, 'key-nine-computer', EXAMS, ASSIGNMENTS), true);
  assert.equal(canAccessKeyId(SHARED_CHECKER, 'key-matric-physics', EXAMS, ASSIGNMENTS), false);
  assert.equal(canAccessKeyId(SHARED_CHECKER, 'key-nine-maths', EXAMS, ASSIGNMENTS), false);
});

test('Class IX Maths checker is strictly isolated from Class X Matric Maths (and email pre-assignment works)', () => {
  assert.equal(canAccessClassSubject(NINE_ONLY_CHECKER, ASSIGNMENTS, 'class-ix-nine', 'maths'), true);
  assert.equal(canAccessClassSubject(NINE_ONLY_CHECKER, ASSIGNMENTS, 'class-x-matric', 'maths'), false);
  assert.equal(canAccessKeyId(NINE_ONLY_CHECKER, 'key-nine-maths', EXAMS, ASSIGNMENTS), true);
  assert.equal(canAccessKeyId(NINE_ONLY_CHECKER, 'key-matric-maths', EXAMS, ASSIGNMENTS), false);
});

test('Admin always has full access to all classes, exams, papers, and keys', () => {
  assert.equal(filterAccessibleExams(ADMIN, EXAMS, []).length, EXAMS.length);
  assert.equal(filterAccessiblePapers(ADMIN, PAPERS, EXAMS, []).length, PAPERS.length);
  assert.equal(canAccessKeyId(ADMIN, 'key-matric-physics', EXAMS, []), true);
  assert.equal(canAccessClassSubject(ADMIN, [], 'any-class', 'biology'), true);
});

test('getUserAssignmentSummary groups cross-class assignments cleanly', () => {
  const summary = getUserAssignmentSummary(ASSIGNMENTS, SHARED_CHECKER);
  assert.equal(summary.length, 2);
  assert.deepEqual(summary[0], {
    classId: 'class-x-matric',
    className: 'Class X (Matric)',
    subjects: ['maths'],
  });
  assert.deepEqual(summary[1], {
    classId: 'class-ix-nine',
    className: 'Class IX (Nine)',
    subjects: ['computer'],
  });
});
