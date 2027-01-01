import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  BarChart3,
  BookOpenCheck,
  FileCheck2,
  FolderOpen,
  GraduationCap,
  LogOut,
  Menu,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  mapFirebaseAuthError,
  normalizeDisplayName,
  normalizeEmail,
} from './utils/authValidation';
import {
  assignmentMatchesUser,
  DEFAULT_CLASS_ID,
  DEFAULT_CLASS_NAME,
  filterAccessibleClasses,
  filterAccessibleExams,
  filterAccessiblePapers,
  makeAssignmentId,
  normalizeAccessEmail,
  slugifyClassId,
} from './utils/accessControl';
import { makeSafeId } from './services/firestoreService';
import {
  DEMO_ASSIGNMENTS,
  DEMO_CLASSES,
  DEMO_CRITERIA,
  DEMO_EXAMS,
  DEMO_PAPERS,
  DEMO_STAFF_USERS,
  DEMO_STUDENTS,
  INITIAL_CRITERIA_TEMPLATES,
  SUBJECTS,
} from './data/subjects';
import type {
  AuthUser,
  CheckerAssignment,
  Exam,
  GradedPaper,
  SchoolClass,
  StaffUserSummary,
  Student,
  SubjectCriteria,
  SubjectId,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { SignInView } from './components/SignInView';
import { SummaryView } from './components/SummaryView';
import { CheckPaperView } from './components/CheckPaperView';
import { ExamsView } from './components/ExamsView';
import { ClassesView } from './components/ClassesView';
import { CriteriaView } from './components/CriteriaView';
import { StudentsView } from './components/StudentsView';
import { AssistantView } from './components/AssistantView';

type NavView = 'summary' | 'classes' | 'check' | 'exams' | 'criteria' | 'students' | 'assistant';

const ALL_NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  icon: typeof BarChart3;
  adminOnly?: boolean;
}> = [
  { id: 'summary', label: 'Class Summary', icon: BarChart3 },
  { id: 'classes', label: 'Classes & Checkers', icon: GraduationCap, adminOnly: true },
  { id: 'check', label: 'Check Papers', icon: FileCheck2 },
  { id: 'exams', label: 'Exams & Keys', icon: FolderOpen },
  { id: 'criteria', label: 'Criteria', icon: BookOpenCheck },
  { id: 'students', label: 'Students & Export', icon: Users },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

const DEMO_ADMIN_USER: AuthUser = {
  uid: 'demo-admin',
  displayName: 'Jawad Zaidi (Admin)',
  email: 'syed.jawad.zaidi72@gmail.com',
  role: 'admin',
  emailVerified: true,
  isDemo: true,
  authProvider: 'demo',
};

const DEMO_PERSONAS: Array<{ id: string; label: string; user: AuthUser }> = [
  { id: 'admin', label: 'Admin (Full Access)', user: DEMO_ADMIN_USER },
  {
    id: 'ali',
    label: 'Sir Ali (Matric Maths + IX Comp)',
    user: {
      uid: 'demo-checker-ali',
      displayName: 'Sir Ali Raza',
      email: 'ali.raza@markdesk.edu.pk',
      role: 'teacher',
      emailVerified: true,
      isDemo: true,
      authProvider: 'demo',
    },
  },
  {
    id: 'usman',
    label: 'Mr. Usman (New Unassigned)',
    user: {
      uid: 'demo-checker-new',
      displayName: 'Mr. Usman (New Account)',
      email: 'usman.new@markdesk.edu.pk',
      role: 'teacher',
      emailVerified: true,
      isDemo: true,
      authProvider: 'demo',
    },
  },
];

async function postJson<T>(
  url: string,
  payload: unknown,
  token?: string | null
): Promise<{ ok: boolean; status: number; data: T & { error?: string; message?: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  let data = {} as T & { error?: string; message?: string };
  try {
    data = (await res.json()) as T & { error?: string; message?: string };
  } catch {
    // Non-JSON response fallback
  }
  return { ok: res.ok, status: res.status, data };
}

function TeachMatricApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return DEMO_ADMIN_USER;
    }
    return null;
  });
  const [demoPersonaId, setDemoPersonaId] = useState<string>('admin');
  // Keep OTP Bearer token strictly in React memory (never localStorage/sessionStorage)
  const [otpSessionToken, setOtpSessionToken] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<NavView>('summary');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [localPdfUrls, setLocalPdfUrls] = useState<Record<string, string>>({});

  const [classes, setClasses] = useState<SchoolClass[]>(() => (user?.isDemo ? DEMO_CLASSES : []));
  const [assignments, setAssignments] = useState<CheckerAssignment[]>(() =>
    user?.isDemo ? DEMO_ASSIGNMENTS : []
  );
  const [staffUsers, setStaffUsers] = useState<StaffUserSummary[]>(() =>
    user?.isDemo ? DEMO_STAFF_USERS : []
  );
  const [criteriaMap, setCriteriaMap] = useState<Partial<Record<SubjectId, SubjectCriteria>>>(
    () => (user?.isDemo ? DEMO_CRITERIA : {})
  );
  const [exams, setExams] = useState<Exam[]>(() => (user?.isDemo ? DEMO_EXAMS : []));
  const [students, setStudents] = useState<Student[]>(() => (user?.isDemo ? DEMO_STUDENTS : []));
  const [papers, setPapers] = useState<GradedPaper[]>(() => (user?.isDemo ? DEMO_PAPERS : []));

  const [selectedSummaryExamId, setSelectedSummaryExamId] = useState<string>(
    () => (user?.isDemo ? DEMO_EXAMS[0].examId : 'all')
  );
  const [checkInitialExamId, setCheckInitialExamId] = useState<string>(
    () => (user?.isDemo ? DEMO_EXAMS[0].examId : '')
  );
  const [checkInitialPaper, setCheckInitialPaper] = useState<GradedPaper | null>(null);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (user?.authProvider === 'otp') {
      return otpSessionToken;
    }
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, [otpSessionToken, user?.authProvider]);

  const loadWorkspaceData = useCallback(
    async (currentUser: AuthUser, explicitToken?: string | null) => {
      setWorkspaceError(null);
      if (currentUser.isDemo) {
        setClasses(DEMO_CLASSES);
        setAssignments(DEMO_ASSIGNMENTS);
        setStaffUsers(DEMO_STAFF_USERS);
        setCriteriaMap(DEMO_CRITERIA);
        setExams(DEMO_EXAMS);
        setStudents(DEMO_STUDENTS);
        setPapers(DEMO_PAPERS);
        setSelectedSummaryExamId(DEMO_EXAMS[0].examId);
        setCheckInitialExamId(DEMO_EXAMS[0].examId);
        return;
      }

      setDataLoading(true);
      try {
        let token = explicitToken ?? null;
        if (!token) {
          token =
            currentUser.authProvider === 'otp'
              ? otpSessionToken
              : auth.currentUser
              ? await auth.currentUser.getIdToken()
              : null;
        }
        if (!token) {
          setWorkspaceError('Session expired. Please sign in again.');
          return;
        }

        const res = await fetch('/api/workspace/state', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          setWorkspaceError('Could not load workspace data from the server. Please sign in again.');
          return;
        }
        const data = (await res.json()) as {
          classes?: SchoolClass[];
          assignments?: CheckerAssignment[];
          staffUsers?: StaffUserSummary[];
          criteria?: Partial<Record<SubjectId, SubjectCriteria>>;
          exams?: Exam[];
          students?: Student[];
          papers?: GradedPaper[];
        };
        const loadedExams = Array.isArray(data.exams) ? data.exams : [];
        setClasses(Array.isArray(data.classes) ? data.classes : []);
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
        setStaffUsers(Array.isArray(data.staffUsers) ? data.staffUsers : []);
        setCriteriaMap(data.criteria || {});
        setExams(loadedExams);
        setStudents(Array.isArray(data.students) ? data.students : []);
        setPapers(Array.isArray(data.papers) ? data.papers : []);
        setSelectedSummaryExamId(loadedExams[0]?.examId || 'all');
        setCheckInitialExamId(loadedExams[0]?.examId || '');
      } catch {
        setWorkspaceError('Network error while loading workspace data. Please refresh and try again.');
      } finally {
        setDataLoading(false);
      }
    },
    [otpSessionToken]
  );

  // Firebase Auth listener (used for Google Sign-In)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.email && fbUser.emailVerified) {
        try {
          const idToken = await fbUser.getIdToken(true);
          const isAdmin =
            fbUser.email.toLowerCase() === 'syed.jawad.zaidi72@gmail.com';
          const staff: AuthUser = {
            uid: fbUser.uid,
            displayName: fbUser.displayName || fbUser.email.split('@')[0] || 'Teacher',
            email: fbUser.email,
            role: isAdmin ? 'admin' : 'teacher',
            emailVerified: true,
            isDemo: false,
            authProvider: 'firebase',
          };
          setOtpSessionToken(null);
          setUser(staff);
          setAuthError(null);
          await loadWorkspaceData(staff, idToken);
        } catch (err) {
          setAuthError(mapFirebaseAuthError(err));
        }
      } else {
        setUser((prev) => (prev?.isDemo || prev?.authProvider === 'otp' ? prev : null));
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const { ok, data } = await postJson<{ user?: AuthUser; token?: string }>('/api/auth/login', {
        email: normalizeEmail(email),
        password,
      });
      if (!ok || !data.user || !data.token) {
        setAuthError(data.error || 'Invalid email or password. Please try again.');
        return;
      }
      setOtpSessionToken(data.token);
      setUser(data.user);
      await loadWorkspaceData(data.user, data.token);
    } catch {
      setAuthError('Network error while signing in. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendRegisterOtp = async (
    fullName: string,
    email: string,
    password: string,
    confirmPassword: string
  ): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const { ok, data } = await postJson<{ email?: string }>('/api/auth/register/send-otp', {
        fullName: normalizeDisplayName(fullName),
        email: normalizeEmail(email),
        password,
        confirmPassword,
      });
      if (!ok) {
        setAuthError(data.error || 'Could not send verification code. Please try again.');
        return false;
      }
      setAuthNotice(
        data.message || `A 6-digit verification code has been sent to ${normalizeEmail(email)}.`
      );
      return true;
    } catch {
      setAuthError('Network error while sending verification code. Please try again.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyRegisterOtp = async (email: string, code: string): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const { ok, data } = await postJson<{ user?: AuthUser; token?: string }>(
        '/api/auth/register/verify-otp',
        { email: normalizeEmail(email), code: code.trim() }
      );
      if (!ok || !data.user || !data.token) {
        setAuthError(data.error || 'Invalid or expired 6-digit code. Please try again.');
        return false;
      }
      setOtpSessionToken(data.token);
      setUser(data.user);
      await loadWorkspaceData(data.user, data.token);
      return true;
    } catch {
      setAuthError('Network error while verifying code. Please try again.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendResetOtp = async (email: string): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const { ok, data } = await postJson<{ email?: string }>('/api/auth/reset/send-otp', {
        email: normalizeEmail(email),
      });
      if (!ok) {
        setAuthError(data.error || 'Could not send reset code. Please try again.');
        return false;
      }
      setAuthNotice(
        data.message ||
          `If an account exists for ${normalizeEmail(email)}, a 6-digit reset code has been sent.`
      );
      return true;
    } catch {
      setAuthError('Network error while sending reset code. Please try again.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyResetOtp = async (
    email: string,
    code: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const { ok, data } = await postJson<Record<string, never>>('/api/auth/reset/verify-otp', {
        email: normalizeEmail(email),
        code: code.trim(),
        newPassword,
        confirmPassword,
      });
      if (!ok) {
        setAuthError(data.error || 'Could not verify reset code. Please try again.');
        return false;
      }
      setAuthNotice(
        data.message || 'Password updated successfully! You can now sign in with your new password.'
      );
      return true;
    } catch {
      setAuthError('Network error while updating password. Please try again.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnterDemo = () => {
    setAuthError(null);
    setAuthNotice(null);
    setOtpSessionToken(null);
    setDemoPersonaId('admin');
    setUser(DEMO_ADMIN_USER);
    setClasses(DEMO_CLASSES);
    setAssignments(DEMO_ASSIGNMENTS);
    setStaffUsers(DEMO_STAFF_USERS);
    setCriteriaMap(DEMO_CRITERIA);
    setExams(DEMO_EXAMS);
    setStudents(DEMO_STUDENTS);
    setPapers(DEMO_PAPERS);
    setSelectedSummaryExamId(DEMO_EXAMS[0].examId);
    setCheckInitialExamId(DEMO_EXAMS[0].examId);
    setCheckInitialPaper(null);
    setActiveView('summary');
  };

  const handleSwitchDemoPersona = (personaId: string) => {
    const found = DEMO_PERSONAS.find((p) => p.id === personaId);
    if (!found) return;
    setDemoPersonaId(found.id);
    setUser(found.user);
    setCheckInitialPaper(null);
    if (found.user.role !== 'admin' && activeView === 'classes') {
      setActiveView('exams');
    }
    const nextExams = filterAccessibleExams(found.user, exams, assignments);
    setSelectedSummaryExamId(nextExams[0]?.examId || 'all');
    setCheckInitialExamId(nextExams[0]?.examId || '');
  };

  const handleSignOut = async () => {
    if (user?.authProvider === 'firebase' || auth.currentUser) {
      await signOut(auth);
    }
    setOtpSessionToken(null);
    setAuthError(null);
    setAuthNotice(null);
    setUser(null);
    setActiveView('summary');
  };

  // Scope visible data strictly by RBAC (in Live mode server already filters; in Demo mode filter dynamically so role switching works live)
  const visibleClasses = useMemo(
    () => (user ? filterAccessibleClasses(user, classes, assignments) : []),
    [user, classes, assignments]
  );

  const visibleAssignments = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin') return assignments;
    return assignments.filter((a) => assignmentMatchesUser(a, user));
  }, [user, assignments]);

  const visibleExams = useMemo(
    () => (user ? filterAccessibleExams(user, exams, assignments) : []),
    [user, exams, assignments]
  );

  const visiblePapers = useMemo(
    () => (user ? filterAccessiblePapers(user, papers, exams, assignments) : []),
    [user, papers, exams, assignments]
  );

  const visibleStudents = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin' || visibleAssignments.length > 0) return students;
    return [];
  }, [user, students, visibleAssignments.length]);

  const studentsByRoll = useMemo(() => {
    const map: Record<string, Student> = {};
    for (const s of visibleStudents) map[s.rollNumber] = s;
    return map;
  }, [visibleStudents]);

  // --- Data Handlers ---

  const handleCreateClass = async (input: { name: string; description?: string }) => {
    if (!user || user.role !== 'admin') throw new Error('Only administrators can create classes.');
    if (user.isDemo) {
      const cleanName = input.name.trim().replace(/\s+/g, ' ');
      if (classes.some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
        throw new Error(`Class "${cleanName}" already exists.`);
      }
      const now = new Date().toISOString();
      const created: SchoolClass = {
        classId: `${slugifyClassId(cleanName)}-${Date.now().toString(36).slice(-3)}`,
        name: cleanName,
        description: input.description?.trim() || '',
        createdByUid: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      setClasses((prev) => [...prev, created]);
      return created;
    }
    const token = await getAuthToken();
    const { ok, data } = await postJson<{ schoolClass?: SchoolClass }>(
      '/api/workspace/classes',
      input,
      token
    );
    if (!ok || !data.schoolClass) throw new Error(data.error || 'Failed to create class.');
    setClasses((prev) => [...prev, data.schoolClass!]);
    return data.schoolClass;
  };

  const handleDeleteClass = async (classId: string) => {
    if (!user || user.role !== 'admin') throw new Error('Only administrators can delete classes.');
    if (user.isDemo) {
      const examCount = exams.filter((e) => e.classId === classId).length;
      if (examCount > 0) {
        throw new Error(`Cannot delete this class while ${examCount} exam(s) belong to it.`);
      }
      setClasses((prev) => prev.filter((c) => c.classId !== classId));
      setAssignments((prev) => prev.filter((a) => a.classId !== classId));
      return;
    }
    const token = await getAuthToken();
    const res = await fetch(`/api/workspace/classes/${encodeURIComponent(classId)}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = 'Failed to delete class.';
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    setClasses((prev) => prev.filter((c) => c.classId !== classId));
    setAssignments((prev) => prev.filter((a) => a.classId !== classId));
  };

  const handleAssignChecker = async (input: {
    classId: string;
    subjectIds: SubjectId[];
    userEmail: string;
    userName?: string;
    userUid?: string;
  }) => {
    if (!user || user.role !== 'admin') throw new Error('Only administrators can assign checkers.');
    if (user.isDemo) {
      const cls = classes.find((c) => c.classId === input.classId);
      if (!cls) throw new Error('Class not found.');
      const cleanEmail = normalizeAccessEmail(input.userEmail);
      const staff = staffUsers.find((s) => s.email.toLowerCase() === cleanEmail);
      const now = new Date().toISOString();
      const nextRecords: CheckerAssignment[] = input.subjectIds.map((subjectId) => ({
        assignmentId: makeAssignmentId(cls.classId, subjectId, cleanEmail),
        classId: cls.classId,
        className: cls.name,
        subjectId,
        userUid: staff?.uid || input.userUid || '',
        userEmail: cleanEmail,
        userName: staff?.displayName || input.userName || cleanEmail.split('@')[0],
        assignedByUid: user.uid,
        createdAt: now,
      }));
      setAssignments((prev) => {
        const map = new Map(prev.map((a) => [a.assignmentId, a]));
        for (const rec of nextRecords) map.set(rec.assignmentId, rec);
        return Array.from(map.values());
      });
      return;
    }

    const token = await getAuthToken();
    const { ok, data } = await postJson<{ assignments?: CheckerAssignment[] }>(
      '/api/workspace/assignments',
      input,
      token
    );
    if (!ok || !data.assignments) throw new Error(data.error || 'Failed to assign checker.');
    setAssignments((prev) => {
      const map = new Map(prev.map((a) => [a.assignmentId, a]));
      for (const rec of data.assignments!) map.set(rec.assignmentId, rec);
      return Array.from(map.values());
    });
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!user || user.role !== 'admin') {
      throw new Error('Only administrators can remove checker assignments.');
    }
    if (user.isDemo) {
      setAssignments((prev) => prev.filter((a) => a.assignmentId !== assignmentId));
      return;
    }
    const token = await getAuthToken();
    const res = await fetch(`/api/workspace/assignments/${encodeURIComponent(assignmentId)}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = 'Failed to remove assignment.';
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    setAssignments((prev) => prev.filter((a) => a.assignmentId !== assignmentId));
  };

  const handleSaveCriteria = async (
    subjectId: SubjectId,
    subjectName: string,
    newText: string,
    changeNote: string
  ) => {
    if (!user) return;
    const existing = criteriaMap[subjectId];
    if (user.isDemo) {
      const nextNum = (existing?.currentVersionNumber || 0) + 1;
      const versionId = `v${nextNum}`;
      const now = new Date().toISOString();
      const newVersion = {
        versionId,
        subjectId,
        versionNumber: nextNum,
        text: newText,
        changeNote,
        authorUid: user.uid,
        authorName: user.displayName,
        createdAt: now,
      };
      setCriteriaMap((prev) => ({
        ...prev,
        [subjectId]: {
          subjectId,
          subjectName,
          currentVersionNumber: nextNum,
          currentVersionId: versionId,
          currentText: newText,
          updatedByUid: user.uid,
          updatedByName: user.displayName,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
          versions: [newVersion, ...(existing?.versions || [])],
        },
      }));
      return;
    }

    const token = await getAuthToken();
    const { ok, data } = await postJson<{
      allCriteria?: Partial<Record<SubjectId, SubjectCriteria>>;
    }>(
      '/api/workspace/criteria/save',
      { subjectId, subjectName, newText, changeNote },
      token
    );
    if (!ok) throw new Error(data.error || 'Failed to save criteria.');
    if (data.allCriteria) setCriteriaMap(data.allCriteria);
  };

  const handleInitializeDefaultCriteria = async () => {
    if (!user) return;
    if (user.isDemo) {
      const next = { ...criteriaMap };
      for (const s of SUBJECTS) {
        if (!next[s.id]) {
          const now = new Date().toISOString();
          next[s.id] = {
            subjectId: s.id,
            subjectName: s.name,
            currentVersionNumber: 1,
            currentVersionId: 'v1',
            currentText: INITIAL_CRITERIA_TEMPLATES[s.id],
            updatedByUid: user.uid,
            updatedByName: user.displayName,
            createdAt: now,
            updatedAt: now,
            versions: [
              {
                versionId: 'v1',
                subjectId: s.id,
                versionNumber: 1,
                text: INITIAL_CRITERIA_TEMPLATES[s.id],
                changeNote: `Initial Sindh Board ${s.name} criteria.`,
                authorUid: user.uid,
                authorName: user.displayName,
                createdAt: now,
              },
            ],
          };
        }
      }
      setCriteriaMap(next);
      return;
    }

    const token = await getAuthToken();
    const { ok, data } = await postJson<{
      allCriteria?: Partial<Record<SubjectId, SubjectCriteria>>;
    }>('/api/workspace/criteria/init', {}, token);
    if (!ok) throw new Error(data.error || 'Failed to initialize criteria.');
    if (data.allCriteria) setCriteriaMap(data.allCriteria);
  };

  const handleUploadPdfKey = async (file: File) => {
    if (user?.role !== 'admin') {
      throw new Error('Only administrators can upload PDF answer keys.');
    }
    if (user?.isDemo) {
      const keyId = `demo-key-${Date.now().toString(36)}`;
      const blobUrl = URL.createObjectURL(file);
      setLocalPdfUrls((prev) => ({ ...prev, [keyId]: blobUrl }));
      return { keyId, fileName: file.name };
    }
    const token = await getAuthToken();
    if (!token) throw new Error('Sign in with your verified account to upload answer key PDFs.');
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/keys/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const text = await res.text();
    let data: { keyId?: string; fileName?: string; error?: string } = {};
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Server returned an invalid response while uploading PDF.');
    }
    if (!res.ok || !data.keyId) throw new Error(data.error || 'PDF upload failed.');
    return { keyId: data.keyId, fileName: data.fileName || file.name };
  };

  const handleFetchPdfKey = async (keyId: string): Promise<string> => {
    if (localPdfUrls[keyId]) return localPdfUrls[keyId];
    if (user?.isDemo) {
      throw new Error('Sample demo keys are metadata-only. Upload a PDF file to preview it here.');
    }
    const token = await getAuthToken();
    if (!token) throw new Error('Sign in with your verified account to fetch the uploaded answer key.');
    const res = await fetch(`/api/keys/${encodeURIComponent(keyId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      let msg = 'Could not fetch uploaded answer key PDF from server.';
      try {
        const errData = await res.json();
        if (errData?.error) msg = errData.error;
      } catch {
        // non-JSON error
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  };

  const handleCreateExam = async (
    examInput: Omit<Exam, 'examId' | 'createdByUid' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!user) throw new Error('Sign in required.');
    if (user.role !== 'admin') throw new Error('Only administrators can create exams and answer keys.');
    if (user.isDemo) {
      const now = new Date().toISOString();
      const targetClass = classes.find((c) => c.classId === examInput.classId) || classes[0];
      const created: Exam = {
        ...examInput,
        classId: targetClass?.classId || DEFAULT_CLASS_ID,
        className: targetClass?.name || DEFAULT_CLASS_NAME,
        examId: makeSafeId(`exam-${examInput.subjectId}`),
        createdByUid: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      setExams((prev) => [created, ...prev]);
      setCheckInitialExamId((prev) => prev || created.examId);
      return created;
    }
    const token = await getAuthToken();
    const { ok, data } = await postJson<{ exam?: Exam }>('/api/workspace/exams', examInput, token);
    if (!ok || !data.exam) throw new Error(data.error || 'Failed to create exam.');
    const created = data.exam;
    setExams((prev) => [created, ...prev]);
    setSelectedSummaryExamId((prev) => (prev === 'all' ? created.examId : prev));
    setCheckInitialExamId((prev) => prev || created.examId);
    return created;
  };

  const handleAddStudent = async (rollNumber: string, fullName: string, className: string) => {
    if (!user) return;
    if (user.isDemo) {
      const now = new Date().toISOString();
      const created: Student = {
        studentId: makeSafeId('stu'),
        rollNumber,
        fullName,
        className,
        createdByUid: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      setStudents((prev) =>
        [...prev, created].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber))
      );
      return;
    }
    const token = await getAuthToken();
    const { ok, data } = await postJson<{ student?: Student }>(
      '/api/workspace/students',
      { rollNumber, fullName, className },
      token
    );
    if (!ok || !data.student) throw new Error(data.error || 'Failed to add student.');
    const created = data.student;
    setStudents((prev) =>
      [...prev, created].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber))
    );
  };

  const handleDeleteStudent = async (studentId: string) => {
    if (!user) return;
    if (user.isDemo) {
      setStudents((prev) => prev.filter((s) => s.studentId !== studentId));
      return;
    }
    const token = await getAuthToken();
    const res = await fetch(`/api/workspace/students/${encodeURIComponent(studentId)}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = 'Failed to delete student.';
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    setStudents((prev) => prev.filter((s) => s.studentId !== studentId));
  };

  const handleSavePaper = async (
    paperInput: Omit<GradedPaper, 'checkedByUid' | 'checkedByName' | 'createdAt' | 'updatedAt'>,
    isExisting: boolean
  ) => {
    if (!user) throw new Error('Sign in required.');
    if (user.isDemo) {
      const now = new Date().toISOString();
      const saved: GradedPaper = {
        ...paperInput,
        checkedByUid: user.uid,
        checkedByName: user.displayName,
        createdAt: now,
        updatedAt: now,
      };
      setPapers((prev) => {
        const exists = prev.some((p) => p.paperId === saved.paperId);
        return exists
          ? prev.map((p) => (p.paperId === saved.paperId ? saved : p))
          : [saved, ...prev];
      });
      return saved;
    }

    const token = await getAuthToken();
    const { ok, data } = await postJson<{ paper?: GradedPaper }>(
      '/api/workspace/papers',
      { paper: paperInput, isExisting },
      token
    );
    if (!ok || !data.paper) throw new Error(data.error || 'Failed to save graded paper.');
    const saved = data.paper;
    setPapers((prev) => {
      const exists = prev.some((p) => p.paperId === saved.paperId);
      return exists
        ? prev.map((p) => (p.paperId === saved.paperId ? saved : p))
        : [saved, ...prev];
    });
    return saved;
  };

  const navItems = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin'),
    [user?.role]
  );

  const flaggedPaperCount = useMemo(
    () => visiblePapers.filter((p) => p.flaggedCount > 0 || p.status === 'needs_review').length,
    [visiblePapers]
  );

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  if (!authReady && !user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
        <BrandLogo size="lg" />
        <span>Loading workspace...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <SignInView
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onSendRegisterOtp={handleSendRegisterOtp}
        onVerifyRegisterOtp={handleVerifyRegisterOtp}
        onSendResetOtp={handleSendResetOtp}
        onVerifyResetOtp={handleVerifyResetOtp}
        onEnterDemo={handleEnterDemo}
        onClearMessages={() => {
          setAuthError(null);
          setAuthNotice(null);
        }}
        authLoading={authLoading}
        authError={authError}
        authNotice={authNotice}
      />
    );
  }

  const currentNavLabel = navItems.find((n) => n.id === activeView)?.label || 'Workspace';

  const getNavMetaCount = (id: NavView): string | null => {
    if (id === 'summary' && flaggedPaperCount > 0) return `${flaggedPaperCount}`;
    if (id === 'classes' && visibleClasses.length > 0) return `${visibleClasses.length}`;
    if (id === 'exams' && visibleExams.length > 0) return `${visibleExams.length}`;
    if (id === 'students' && visibleStudents.length > 0) return `${visibleStudents.length}`;
    return null;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="h-16 px-5 flex items-center border-b border-slate-200">
          <BrandLogo size="md" />
        </div>

        <nav aria-label="Main navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            const metaCount = getNavMetaCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'check' && !checkInitialPaper) {
                    setCheckInitialExamId(visibleExams[0]?.examId || '');
                  }
                  setActiveView(item.id);
                }}
                className={`w-full h-10 px-3 rounded-lg text-sm font-medium flex items-center justify-between gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-950 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {metaCount && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active
                        ? 'text-slate-300'
                        : item.id === 'summary' && flaggedPaperCount > 0
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {metaCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/50">
          <div>
            <div className="text-xs font-semibold text-slate-950 truncate">{user.displayName}</div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5">
              {user.role === 'admin' ? 'Academics Admin' : 'Assigned Checker'} ·{' '}
              {user.isDemo ? 'Demo Mode' : 'Cloud Synced'}
            </div>
          </div>

          {user.isDemo && (
            <div className="space-y-1.5">
              <label
                htmlFor="demo-role-switch"
                className="block text-[11px] font-semibold text-slate-600"
              >
                Test Access Role
              </label>
              <select
                id="demo-role-switch"
                value={demoPersonaId}
                onChange={(e) => handleSwitchDemoPersona(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg text-xs border border-slate-300 bg-white text-slate-900"
              >
                {DEMO_PERSONAS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {user.isDemo ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full h-9 px-3 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign In / Register
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-950 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{user.isDemo ? 'Exit Demo' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Header (56px <= 15% of 844px viewport) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={() => setMobileMenuOpen(true)}
            className="w-10 h-10 -ml-2 rounded-lg inline-flex items-center justify-center text-slate-900 hover:bg-slate-100 shrink-0"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <BrandLogo size="sm" />
        </div>

        <button
          type="button"
          onClick={() => {
            setCheckInitialExamId(visibleExams[0]?.examId || '');
            setCheckInitialPaper(null);
            setActiveView('check');
          }}
          className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
        >
          Check Paper
        </button>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-slate-950/45"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-lg">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <BrandLogo size="sm" />
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                const metaCount = getNavMetaCount(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full h-11 px-3 rounded-lg text-sm font-medium flex items-center justify-between gap-3 ${
                      active ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {metaCount && (
                      <span className={`text-xs font-mono ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                        {metaCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
              <div className="text-xs font-semibold text-slate-950 truncate">{user.displayName}</div>
              {user.isDemo && (
                <select
                  aria-label="Test access role"
                  value={demoPersonaId}
                  onChange={(e) => {
                    handleSwitchDemoPersona(e.target.value);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg text-xs border border-slate-300 bg-white text-slate-900"
                >
                  {DEMO_PERSONAS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleSignOut();
                }}
                className="text-xs font-medium text-slate-600 underline"
              >
                {user.isDemo ? 'Exit Demo' : 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Desktop Contextual Top Bar (Breadcrumb + Account/Action) */}
        <div className="hidden lg:flex h-16 px-8 bg-white border-b border-slate-200 items-center justify-between gap-8 sticky top-0 z-20">
          <div className="text-sm text-slate-500 whitespace-nowrap flex items-center gap-2">
            <span>MarkDesk</span>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <span className="text-slate-950 font-semibold">{currentNavLabel}</span>
          </div>
          <div className="flex items-center gap-6 shrink-0">
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {user.isDemo
                ? `Demo Workspace · ${user.displayName}`
                : `Signed in as ${user.email}`}
            </span>
            {activeView !== 'check' && (
              <button
                type="button"
                onClick={() => {
                  setCheckInitialExamId(visibleExams[0]?.examId || '');
                  setCheckInitialPaper(null);
                  setActiveView('check');
                }}
                className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Check Paper
              </button>
            )}
          </div>
        </div>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 lg:py-8 max-w-[1280px] w-full mx-auto min-w-0">
          {workspaceError && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {workspaceError}
            </div>
          )}
          {dataLoading ? (
            <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading workspace">
              <div className="h-8 w-56 bg-slate-200 rounded-md" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="h-3 w-24 bg-slate-200 rounded" />
                    <div className="h-7 w-16 bg-slate-200 rounded" />
                  </div>
                ))}
              </div>
              <div className="h-64 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeView === 'summary' && (
                <SummaryView
                  user={user}
                  exams={visibleExams}
                  papers={visiblePapers}
                  assignments={visibleAssignments}
                  studentsByRoll={studentsByRoll}
                  selectedExamId={selectedSummaryExamId}
                  onSelectExamId={setSelectedSummaryExamId}
                  onOpenPaper={(paper) => {
                    setCheckInitialExamId(paper.examId);
                    setCheckInitialPaper(paper);
                    setActiveView('check');
                  }}
                  onStartNewCheck={(examId) => {
                    setCheckInitialExamId(examId);
                    setCheckInitialPaper(null);
                    setActiveView('check');
                  }}
                />
              )}

              {activeView === 'classes' && user.role === 'admin' && (
                <ClassesView
                  user={user}
                  classes={visibleClasses}
                  assignments={visibleAssignments}
                  staffUsers={staffUsers}
                  exams={visibleExams}
                  onCreateClass={handleCreateClass}
                  onDeleteClass={handleDeleteClass}
                  onAssignChecker={handleAssignChecker}
                  onRemoveAssignment={handleRemoveAssignment}
                />
              )}

              {activeView === 'check' && (
                <CheckPaperView
                  user={user}
                  exams={visibleExams}
                  papers={visiblePapers}
                  students={visibleStudents}
                  criteriaMap={criteriaMap}
                  initialExamId={checkInitialExamId}
                  initialPaper={checkInitialPaper}
                  onSavePaper={handleSavePaper}
                  onGetAuthToken={getAuthToken}
                />
              )}

              {activeView === 'exams' && (
                <ExamsView
                  user={user}
                  classes={visibleClasses}
                  assignments={visibleAssignments}
                  exams={visibleExams}
                  papers={visiblePapers}
                  criteriaMap={criteriaMap}
                  onUploadPdfKey={handleUploadPdfKey}
                  onFetchPdfKey={handleFetchPdfKey}
                  onCreateExam={handleCreateExam}
                  onOpenExamForChecking={(examId) => {
                    setCheckInitialExamId(examId);
                    setCheckInitialPaper(null);
                    setActiveView('check');
                  }}
                />
              )}

              {activeView === 'criteria' && (
                <CriteriaView
                  user={user}
                  criteriaMap={criteriaMap}
                  onSaveCriteria={handleSaveCriteria}
                  onInitializeDefaults={handleInitializeDefaultCriteria}
                />
              )}

              {activeView === 'students' && (
                <StudentsView
                  exams={visibleExams}
                  papers={visiblePapers}
                  students={visibleStudents}
                  onAddStudent={handleAddStudent}
                  onDeleteStudent={handleDeleteStudent}
                  onOpenPaper={(paper) => {
                    setCheckInitialExamId(paper.examId);
                    setCheckInitialPaper(paper);
                    setActiveView('check');
                  }}
                />
              )}

              {activeView === 'assistant' && (
                <AssistantView
                  user={user}
                  criteriaMap={criteriaMap}
                  onGetAuthToken={getAuthToken}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TeachMatricApp />
    </ErrorBoundary>
  );
}
