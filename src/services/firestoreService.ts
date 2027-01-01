import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { INITIAL_CRITERIA_TEMPLATES, SUBJECTS } from '../data/subjects';
import type {
  AuthUser,
  CriteriaVersion,
  Exam,
  GradedPaper,
  Student,
  SubjectCriteria,
  SubjectId,
} from '../types';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function ensureStaffProfile(
  uid: string,
  displayName: string,
  email: string,
  emailVerified: boolean
): Promise<AuthUser> {
  let isAdmin = emailVerified && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  if (!isAdmin && emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) isAdmin = true;
    } catch {
      // Non-admin read denial is expected if not admin
    }
  }

  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists() && emailVerified) {
      await setDoc(userRef, {
        uid,
        displayName: (displayName || email.split('@')[0] || 'Teacher').slice(0, 120),
        email: email.slice(0, 254),
        role: isAdmin ? 'admin' : 'teacher',
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  return {
    uid,
    displayName: displayName || email.split('@')[0] || 'Teacher',
    email,
    role: isAdmin ? 'admin' : 'teacher',
    emailVerified,
    isDemo: false,
    authProvider: 'firebase',
  };
}

export async function fetchAllCriteria(): Promise<Partial<Record<SubjectId, SubjectCriteria>>> {
  const result: Partial<Record<SubjectId, SubjectCriteria>> = {};
  for (const subject of SUBJECTS) {
    const path = `criteria/${subject.id}`;
    try {
      const snap = await getDoc(doc(db, 'criteria', subject.id));
      if (!snap.exists()) continue;
      const data = snap.data();

      const versionsPath = `criteria/${subject.id}/versions`;
      const vQuery = query(
        collection(db, versionsPath),
        where('subjectId', '==', subject.id),
        limit(30)
      );
      const vSnap = await getDocs(vQuery);
      const versions: CriteriaVersion[] = vSnap.docs
        .map((d) => {
          const vd = d.data();
          return {
            versionId: vd.versionId,
            subjectId: vd.subjectId,
            versionNumber: vd.versionNumber,
            text: vd.text,
            changeNote: vd.changeNote,
            authorUid: vd.authorUid,
            authorName: vd.authorName,
            createdAt: toIsoString(vd.createdAt),
          };
        })
        .sort((a, b) => b.versionNumber - a.versionNumber);

      result[subject.id] = {
        subjectId: data.subjectId,
        subjectName: data.subjectName,
        currentVersionNumber: data.currentVersionNumber,
        currentVersionId: data.currentVersionId,
        currentText: data.currentText,
        updatedByUid: data.updatedByUid,
        updatedByName: data.updatedByName,
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
        versions,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }
  return result;
}

export async function initializeAllDefaultCriteria(user: AuthUser): Promise<void> {
  for (const subject of SUBJECTS) {
    const criteriaRef = doc(db, 'criteria', subject.id);
    try {
      const existing = await getDoc(criteriaRef);
      if (existing.exists()) continue;

      const versionId = 'v1';
      const versionRef = doc(db, `criteria/${subject.id}/versions`, versionId);
      const batch = writeBatch(db);
      const text = INITIAL_CRITERIA_TEMPLATES[subject.id].slice(0, 15000);
      const authorName = user.displayName.slice(0, 120);

      batch.set(criteriaRef, {
        subjectId: subject.id,
        subjectName: subject.name,
        currentVersionNumber: 1,
        currentVersionId: versionId,
        currentText: text,
        updatedByUid: user.uid,
        updatedByName: authorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(versionRef, {
        versionId,
        subjectId: subject.id,
        versionNumber: 1,
        text,
        changeNote: `Initial Sindh Board ${subject.name} marking criteria.`,
        authorUid: user.uid,
        authorName,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `criteria/${subject.id}`);
    }
  }
}

export async function saveNewCriteriaVersion(
  user: AuthUser,
  subjectId: SubjectId,
  subjectName: string,
  newText: string,
  changeNote: string,
  existing?: SubjectCriteria
): Promise<void> {
  const nextVersionNumber = existing ? existing.currentVersionNumber + 1 : 1;
  const versionId = `v${nextVersionNumber}`;
  const criteriaRef = doc(db, 'criteria', subjectId);
  const versionRef = doc(db, `criteria/${subjectId}/versions`, versionId);
  const safeText = newText.trim().slice(0, 15000);
  const safeNote = (changeNote.trim() || `Updated to version ${nextVersionNumber}`).slice(0, 400);
  const authorName = user.displayName.slice(0, 120);

  const batch = writeBatch(db);
  if (!existing) {
    batch.set(criteriaRef, {
      subjectId,
      subjectName,
      currentVersionNumber: 1,
      currentVersionId: versionId,
      currentText: safeText,
      updatedByUid: user.uid,
      updatedByName: authorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(criteriaRef, {
      currentVersionNumber: nextVersionNumber,
      currentVersionId: versionId,
      currentText: safeText,
      updatedByUid: user.uid,
      updatedByName: authorName,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(versionRef, {
    versionId,
    subjectId,
    versionNumber: nextVersionNumber,
    text: safeText,
    changeNote: safeNote,
    authorUid: user.uid,
    authorName,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `criteria/${subjectId}`);
  }
}

export async function fetchExams(user: AuthUser): Promise<Exam[]> {
  const path = 'exams';
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, path), limit(100))
        : query(collection(db, path), where('createdByUid', '==', user.uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          examId: data.examId,
          title: data.title,
          subjectId: data.subjectId,
          subjectName: data.subjectName,
          term: data.term,
          totalMarks: data.totalMarks,
          sectionAMarks: data.sectionAMarks,
          sectionBMarks: data.sectionBMarks,
          sectionCMarks: data.sectionCMarks,
          keyId: data.keyId,
          keyFileName: data.keyFileName,
          keyNotes: data.keyNotes,
          omrKey: Array.isArray(data.omrKey) ? data.omrKey : [],
          criteriaVersionNumber: data.criteriaVersionNumber,
          criteriaVersionId: data.criteriaVersionId,
          createdByUid: data.createdByUid,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } as Exam;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createExamDoc(
  user: AuthUser,
  examInput: Omit<Exam, 'examId' | 'createdByUid' | 'createdAt' | 'updatedAt'>
): Promise<Exam> {
  const examId = makeSafeId(`exam-${examInput.subjectId}`);
  const payload = {
    examId,
    title: examInput.title.trim().slice(0, 160),
    subjectId: examInput.subjectId,
    subjectName: examInput.subjectName.slice(0, 80),
    term: examInput.term.trim().slice(0, 80),
    totalMarks: Number(examInput.totalMarks),
    sectionAMarks: Number(examInput.sectionAMarks),
    sectionBMarks: Number(examInput.sectionBMarks),
    sectionCMarks: Number(examInput.sectionCMarks),
    keyId: examInput.keyId.slice(0, 128),
    keyFileName: examInput.keyFileName.slice(0, 200),
    keyNotes: examInput.keyNotes.slice(0, 8000),
    omrKey: examInput.omrKey.slice(0, 50),
    criteriaVersionNumber: Math.max(1, Math.round(examInput.criteriaVersionNumber)),
    criteriaVersionId: examInput.criteriaVersionId.slice(0, 128),
    createdByUid: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'exams', examId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `exams/${examId}`);
  }

  const now = new Date().toISOString();
  return {
    ...examInput,
    examId,
    createdByUid: user.uid,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateExamDoc(
  examId: string,
  updates: Partial<
    Pick<
      Exam,
      | 'title'
      | 'term'
      | 'totalMarks'
      | 'sectionAMarks'
      | 'sectionBMarks'
      | 'sectionCMarks'
      | 'keyId'
      | 'keyFileName'
      | 'keyNotes'
      | 'omrKey'
      | 'criteriaVersionNumber'
      | 'criteriaVersionId'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'exams', examId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `exams/${examId}`);
  }
}

export async function fetchStudents(user: AuthUser): Promise<Student[]> {
  const path = 'students';
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, path), limit(250))
        : query(collection(db, path), where('createdByUid', '==', user.uid), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          studentId: data.studentId,
          rollNumber: data.rollNumber,
          fullName: data.fullName,
          className: data.className,
          createdByUid: data.createdByUid,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } as Student;
      })
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createStudentDoc(
  user: AuthUser,
  rollNumber: string,
  fullName: string,
  className: string
): Promise<Student> {
  const studentId = makeSafeId('stu');
  const safeRoll = rollNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  const safeName = fullName.trim().slice(0, 120);
  const safeClass = className.trim().slice(0, 60);

  try {
    await setDoc(doc(db, 'students', studentId), {
      studentId,
      rollNumber: safeRoll,
      fullName: safeName,
      className: safeClass,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${studentId}`);
  }

  const now = new Date().toISOString();
  return {
    studentId,
    rollNumber: safeRoll,
    fullName: safeName,
    className: safeClass,
    createdByUid: user.uid,
    createdAt: now,
    updatedAt: now,
  };
}

export async function deleteStudentDoc(studentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${studentId}`);
  }
}

export async function fetchPapers(user: AuthUser): Promise<GradedPaper[]> {
  const path = 'papers';
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, path), limit(250))
        : query(collection(db, path), where('checkedByUid', '==', user.uid), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          paperId: data.paperId,
          examId: data.examId,
          subjectId: data.subjectId,
          rollNumber: data.rollNumber,
          criteriaVersionNumber: data.criteriaVersionNumber,
          criteriaVersionId: data.criteriaVersionId,
          omrAnswers: Array.isArray(data.omrAnswers) ? data.omrAnswers : [],
          omrMarks: data.omrMarks,
          omrTotal: data.omrTotal,
          questions: Array.isArray(data.questions) ? data.questions : [],
          aiTotal: data.aiTotal,
          teacherTotal: data.teacherTotal,
          maxMarks: data.maxMarks,
          flaggedCount: data.flaggedCount,
          overrideCount: data.overrideCount,
          status: data.status,
          inputTokens: data.inputTokens,
          outputTokens: data.outputTokens,
          estimatedCostUsd: data.estimatedCostUsd,
          checkedByUid: data.checkedByUid,
          checkedByName: data.checkedByName,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } as GradedPaper;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveGradedPaperDoc(
  user: AuthUser,
  paper: Omit<GradedPaper, 'checkedByUid' | 'checkedByName' | 'createdAt' | 'updatedAt'>,
  isExisting: boolean
): Promise<GradedPaper> {
  const paperRef = doc(db, 'papers', paper.paperId);
  const safeRoll = paper.rollNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  const cleanQuestions = paper.questions.slice(0, 60).map((q) => ({
    questionNumber: q.questionNumber.slice(0, 24),
    section: q.section,
    totalMarks: q.totalMarks,
    aiMarks: q.aiMarks,
    teacherMarks: q.teacherMarks,
    aiRemark: q.aiRemark.slice(0, 600),
    teacherRemark: q.teacherRemark.slice(0, 600),
    needsReview: Boolean(q.needsReview),
    ...(q.reviewReason ? { reviewReason: q.reviewReason.slice(0, 240) } : {}),
    ...(q.verifiedOutsideKey ? { verifiedOutsideKey: true } : {}),
  }));

  try {
    if (!isExisting) {
      await setDoc(paperRef, {
        paperId: paper.paperId,
        examId: paper.examId,
        subjectId: paper.subjectId,
        rollNumber: safeRoll,
        criteriaVersionNumber: Math.max(1, Math.round(paper.criteriaVersionNumber)),
        criteriaVersionId: paper.criteriaVersionId.slice(0, 128),
        omrAnswers: paper.omrAnswers.slice(0, 50),
        omrMarks: paper.omrMarks,
        omrTotal: paper.omrTotal,
        questions: cleanQuestions,
        aiTotal: paper.aiTotal,
        teacherTotal: paper.teacherTotal,
        maxMarks: paper.maxMarks,
        flaggedCount: Math.round(paper.flaggedCount),
        overrideCount: Math.round(paper.overrideCount),
        status: paper.status,
        inputTokens: Math.round(paper.inputTokens),
        outputTokens: Math.round(paper.outputTokens),
        estimatedCostUsd: paper.estimatedCostUsd,
        checkedByUid: user.uid,
        checkedByName: user.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(paperRef, {
        rollNumber: safeRoll,
        omrAnswers: paper.omrAnswers.slice(0, 50),
        omrMarks: paper.omrMarks,
        omrTotal: paper.omrTotal,
        questions: cleanQuestions,
        aiTotal: paper.aiTotal,
        teacherTotal: paper.teacherTotal,
        maxMarks: paper.maxMarks,
        flaggedCount: Math.round(paper.flaggedCount),
        overrideCount: Math.round(paper.overrideCount),
        status: paper.status,
        inputTokens: Math.round(paper.inputTokens),
        outputTokens: Math.round(paper.outputTokens),
        estimatedCostUsd: paper.estimatedCostUsd,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isExisting ? OperationType.UPDATE : OperationType.CREATE,
      `papers/${paper.paperId}`
    );
  }

  const now = new Date().toISOString();
  return {
    ...paper,
    rollNumber: safeRoll,
    checkedByUid: user.uid,
    checkedByName: user.displayName,
    createdAt: now,
    updatedAt: now,
  };
}
