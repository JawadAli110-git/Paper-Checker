import type { CheckerAssignment, Exam, GradedPaper, SchoolClass, SubjectId } from '../types';

export const DEFAULT_CLASS_ID = 'class-x-matric';
export const DEFAULT_CLASS_NAME = 'Class X (Matric)';

export interface AccessActor {
  uid: string;
  email: string;
  role: 'admin' | 'teacher';
}

export function normalizeAccessEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function slugifyClassId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `class-${slug}` : `class-${Date.now()}`;
}

export function makeAssignmentId(classId: string, subjectId: SubjectId, userEmailOrUid: string): string {
  const safeUserKey = userEmailOrUid.trim().toLowerCase().replace(/[^a-z0-9@._-]+/g, '_');
  return `${classId}__${subjectId}__${safeUserKey}`;
}

/**
 * Checks whether a CheckerAssignment matches a given user (by uid OR normalized email).
 * Matching by normalized email allows Admins to assign a teacher before or after signup,
 * and works seamlessly across both Google and Email/OTP accounts.
 */
export function assignmentMatchesUser(
  assignment: Pick<CheckerAssignment, 'userUid' | 'userEmail'>,
  actor: Pick<AccessActor, 'uid' | 'email'>
): boolean {
  if (assignment.userUid && actor.uid && assignment.userUid === actor.uid) {
    return true;
  }
  const aEmail = normalizeAccessEmail(assignment.userEmail || '');
  const uEmail = normalizeAccessEmail(actor.email || '');
  return Boolean(aEmail && uEmail && aEmail === uEmail);
}

/**
 * Default-deny RBAC check for a (classId, subjectId) pair.
 * - Admin always has full access.
 * - Non-admin teachers have access ONLY if explicitly assigned to that exact (classId, subjectId).
 */
export function canAccessClassSubject(
  actor: AccessActor | null | undefined,
  assignments: CheckerAssignment[],
  classId: string | undefined,
  subjectId: SubjectId
): boolean {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  const targetClassId = classId || DEFAULT_CLASS_ID;
  return assignments.some(
    (a) =>
      a.classId === targetClassId &&
      a.subjectId === subjectId &&
      assignmentMatchesUser(a, actor)
  );
}

export function canAccessExam(
  actor: AccessActor | null | undefined,
  exam: Pick<Exam, 'classId' | 'subjectId'>,
  assignments: CheckerAssignment[]
): boolean {
  return canAccessClassSubject(actor, assignments, exam.classId || DEFAULT_CLASS_ID, exam.subjectId);
}

export function filterAccessibleExams(
  actor: AccessActor | null | undefined,
  exams: Exam[],
  assignments: CheckerAssignment[]
): Exam[] {
  if (!actor) return [];
  if (actor.role === 'admin') return exams;
  return exams.filter((exam) => canAccessExam(actor, exam, assignments));
}

export function filterAccessiblePapers(
  actor: AccessActor | null | undefined,
  papers: GradedPaper[],
  exams: Exam[],
  assignments: CheckerAssignment[]
): GradedPaper[] {
  if (!actor) return [];
  if (actor.role === 'admin') return papers;

  const examById = new Map<string, Exam>();
  for (const exam of exams) {
    examById.set(exam.examId, exam);
  }

  return papers.filter((paper) => {
    const exam = examById.get(paper.examId);
    const classId = exam?.classId || paper.classId || DEFAULT_CLASS_ID;
    const subjectId = exam?.subjectId || paper.subjectId;
    return canAccessClassSubject(actor, assignments, classId, subjectId);
  });
}

export function filterAccessibleClasses(
  actor: AccessActor | null | undefined,
  classes: SchoolClass[],
  assignments: CheckerAssignment[]
): SchoolClass[] {
  if (!actor) return [];
  if (actor.role === 'admin') return classes;
  const allowedClassIds = new Set(
    assignments.filter((a) => assignmentMatchesUser(a, actor)).map((a) => a.classId)
  );
  return classes.filter((c) => allowedClassIds.has(c.classId));
}

/**
 * Checks whether an actor is allowed to download or inspect a stored PDF answer key by keyId.
 * - Admin always allowed.
 * - Non-admin allowed ONLY if at least one exam referencing this keyId belongs to a (classId, subjectId)
 *   explicitly assigned to the user.
 */
export function canAccessKeyId(
  actor: AccessActor | null | undefined,
  keyId: string,
  exams: Exam[],
  assignments: CheckerAssignment[]
): boolean {
  if (!actor || !keyId) return false;
  if (actor.role === 'admin') return true;
  const matchingExams = exams.filter((e) => e.keyId === keyId);
  if (matchingExams.length === 0) return false;
  return matchingExams.some((exam) => canAccessExam(actor, exam, assignments));
}

export interface UserClassAssignmentGroup {
  classId: string;
  className: string;
  subjects: SubjectId[];
}

/**
 * Groups all assignments for a user by Class so UI can render a concise summary like:
 * "Class X (Matric): Mathematics · Class IX (Nine): Computer Studies"
 */
export function getUserAssignmentSummary(
  assignments: CheckerAssignment[],
  actor: Pick<AccessActor, 'uid' | 'email'>,
  classes?: SchoolClass[]
): UserClassAssignmentGroup[] {
  const classNameMap = new Map<string, string>();
  if (classes) {
    for (const c of classes) classNameMap.set(c.classId, c.name);
  }

  const byClass = new Map<string, { classId: string; className: string; subjects: Set<SubjectId> }>();
  for (const a of assignments) {
    if (!assignmentMatchesUser(a, actor)) continue;
    const existing = byClass.get(a.classId);
    if (existing) {
      existing.subjects.add(a.subjectId);
    } else {
      byClass.set(a.classId, {
        classId: a.classId,
        className: classNameMap.get(a.classId) || a.className || a.classId,
        subjects: new Set<SubjectId>([a.subjectId]),
      });
    }
  }

  return Array.from(byClass.values()).map((entry) => ({
    classId: entry.classId,
    className: entry.className,
    subjects: Array.from(entry.subjects),
  }));
}

export function getOtherClassAssignmentsForUser(
  assignments: CheckerAssignment[],
  actor: Pick<AccessActor, 'uid' | 'email'>,
  excludeClassId: string,
  excludeSubjectId: SubjectId
): CheckerAssignment[] {
  return assignments.filter(
    (a) =>
      assignmentMatchesUser(a, actor) &&
      !(a.classId === excludeClassId && a.subjectId === excludeSubjectId)
  );
}
