import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  BarChart3,
  BookOpenCheck,
  FileCheck2,
  FolderOpen,
  LogOut,
  Menu,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  createExamDoc,
  createStudentDoc,
  deleteStudentDoc,
  ensureStaffProfile,
  fetchAllCriteria,
  fetchExams,
  fetchPapers,
  fetchStudents,
  initializeAllDefaultCriteria,
  makeSafeId,
  saveGradedPaperDoc,
  saveNewCriteriaVersion,
} from './services/firestoreService';
import {
  DEMO_CRITERIA,
  DEMO_EXAMS,
  DEMO_PAPERS,
  DEMO_STUDENTS,
  INITIAL_CRITERIA_TEMPLATES,
  SUBJECTS,
} from './data/subjects';
import type {
  AuthUser,
  Exam,
  GradedPaper,
  Student,
  SubjectCriteria,
  SubjectId,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { SummaryView } from './components/SummaryView';
import { CheckPaperView } from './components/CheckPaperView';
import { ExamsView } from './components/ExamsView';
import { CriteriaView } from './components/CriteriaView';
import { StudentsView } from './components/StudentsView';
import { AssistantView } from './components/AssistantView';

type NavView = 'summary' | 'check' | 'exams' | 'criteria' | 'students' | 'assistant';

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: typeof BarChart3 }> = [
  { id: 'summary', label: 'Class Summary', icon: BarChart3 },
  { id: 'check', label: 'Check Papers', icon: FileCheck2 },
  { id: 'exams', label: 'Exams & Keys', icon: FolderOpen },
  { id: 'criteria', label: 'Criteria', icon: BookOpenCheck },
  { id: 'students', label: 'Students & Export', icon: Users },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

const DEMO_USER: AuthUser = {
  uid: 'demo-admin',
  displayName: 'Jawad Zaidi (Academics)',
  email: 'academics@teachmatric.edu.pk',
  role: 'admin',
  emailVerified: true,
  isDemo: true,
};

function TeachMatricApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return DEMO_USER;
    }
    return null;
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<NavView>('summary');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [localPdfUrls, setLocalPdfUrls] = useState<Record<string, string>>({});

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

  const loadWorkspaceData = useCallback(async (currentUser: AuthUser) => {
    setWorkspaceError(null);
    if (currentUser.isDemo) {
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
      const [critRes, exsRes, stusRes, pprsRes] = await Promise.allSettled([
        fetchAllCriteria(),
        fetchExams(currentUser),
        fetchStudents(currentUser),
        fetchPapers(currentUser),
      ]);

      const errors: string[] = [];
      if (critRes.status === 'fulfilled') setCriteriaMap(critRes.value);
      else errors.push('criteria');

      if (exsRes.status === 'fulfilled') {
        setExams(exsRes.value);
        setSelectedSummaryExamId(exsRes.value[0]?.examId || 'all');
        setCheckInitialExamId(exsRes.value[0]?.examId || '');
      } else {
        errors.push('exams');
      }

      if (stusRes.status === 'fulfilled') setStudents(stusRes.value);
      else errors.push('students');

      if (pprsRes.status === 'fulfilled') setPapers(pprsRes.value);
      else errors.push('papers');

      if (errors.length > 0) {
        setWorkspaceError(`Could not load ${errors.join(', ')} from Firestore. Please refresh or sign in again.`);
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.email) {
        try {
          const staff = await ensureStaffProfile(
            fbUser.uid,
            fbUser.displayName || fbUser.email.split('@')[0],
            fbUser.email,
            fbUser.emailVerified
          );
          setUser(staff);
          await loadWorkspaceData(staff);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to load staff profile.');
        }
      } else {
        setUser((prev) => (prev?.isDemo ? prev : null));
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnterDemo = () => {
    setUser(DEMO_USER);
    setCriteriaMap(DEMO_CRITERIA);
    setExams(DEMO_EXAMS);
    setStudents(DEMO_STUDENTS);
    setPapers(DEMO_PAPERS);
    setSelectedSummaryExamId(DEMO_EXAMS[0].examId);
    setCheckInitialExamId(DEMO_EXAMS[0].examId);
    setCheckInitialPaper(null);
    setActiveView('summary');
  };

  const handleSignOut = async () => {
    if (!user?.isDemo) {
      await signOut(auth);
    }
    setUser(null);
    setActiveView('summary');
  };

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const studentsByRoll = useMemo(() => {
    const map: Record<string, Student> = {};
    for (const s of students) map[s.rollNumber] = s;
    return map;
  }, [students]);

  // --- Data Handlers ---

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

    await saveNewCriteriaVersion(user, subjectId, subjectName, newText, changeNote, existing);
    const refreshed = await fetchAllCriteria();
    setCriteriaMap(refreshed);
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

    await initializeAllDefaultCriteria(user);
    const refreshed = await fetchAllCriteria();
    setCriteriaMap(refreshed);
  };

  const handleUploadPdfKey = async (file: File) => {
    if (user?.isDemo) {
      const keyId = `demo-key-${Date.now().toString(36)}`;
      const blobUrl = URL.createObjectURL(file);
      setLocalPdfUrls((prev) => ({ ...prev, [keyId]: blobUrl }));
      return { keyId, fileName: file.name };
    }
    const token = await getAuthToken();
    if (!token) throw new Error('Sign in with Google to upload answer key PDFs.');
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
    if (!token) throw new Error('Sign in with Google to fetch the uploaded answer key.');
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
    if (user.isDemo) {
      const now = new Date().toISOString();
      const created: Exam = {
        ...examInput,
        examId: makeSafeId(`exam-${examInput.subjectId}`),
        createdByUid: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      setExams((prev) => [created, ...prev]);
      setCheckInitialExamId((prev) => prev || created.examId);
      return created;
    }
    const created = await createExamDoc(user, examInput);
    const refreshedExams = await fetchExams(user);
    setExams(refreshedExams.length > 0 ? refreshedExams : [created]);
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
      setStudents((prev) => [...prev, created].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber)));
      return;
    }
    const created = await createStudentDoc(user, rollNumber, fullName, className);
    setStudents((prev) => [...prev, created].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber)));
  };

  const handleDeleteStudent = async (studentId: string) => {
    if (!user) return;
    if (!user.isDemo) {
      await deleteStudentDoc(studentId);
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

    const saved = await saveGradedPaperDoc(user, paperInput, isExisting);
    setPapers((prev) => {
      const exists = prev.some((p) => p.paperId === saved.paperId);
      return exists
        ? prev.map((p) => (p.paperId === saved.paperId ? saved : p))
        : [saved, ...prev];
    });
    return saved;
  };

  if (!authReady && !user) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-sm text-neutral-500">
        Loading Teach Matric workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <SignInView
        onGoogleSignIn={handleGoogleSignIn}
        onEnterDemo={handleEnterDemo}
        authLoading={authLoading}
        authError={authError}
      />
    );
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label || 'Workspace';

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 border-r border-neutral-200 bg-white">
        <div className="h-16 px-6 flex items-center border-b border-neutral-200">
          <span className="text-lg font-bold tracking-tight whitespace-nowrap">Teach Matric</span>
        </div>

        <nav aria-label="Main navigation" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'check' && !checkInitialPaper) {
                    setCheckInitialExamId(exams[0]?.examId || '');
                  }
                  setActiveView(item.id);
                }}
                className={`w-full px-3 py-2.5 text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-neutral-950 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-neutral-200 space-y-3">
          <div>
            <div className="text-xs font-semibold text-neutral-950 truncate">{user.displayName}</div>
            <div className="text-[11px] text-neutral-500 truncate">
              {user.role === 'admin' ? 'Academics Admin' : 'Teacher'} ·{' '}
              {user.isDemo ? 'Demo Mode' : 'Cloud Synced'}
            </div>
          </div>

          {user.isDemo ? (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full h-9 px-3 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 transition-colors whitespace-nowrap"
            >
              Sign in with Google
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-8 px-2 text-xs text-neutral-600 hover:text-neutral-950 flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{user.isDemo ? 'Exit Demo' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Header (56px <= 15% of 844px viewport) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white border-b border-neutral-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 -ml-2 text-neutral-900"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <span className="text-base font-bold tracking-tight whitespace-nowrap">Teach Matric</span>
        </div>

        <button
          type="button"
          onClick={() => {
            setCheckInitialPaper(null);
            setActiveView('check');
          }}
          className="h-9 px-3 text-xs font-medium bg-neutral-950 text-white whitespace-nowrap shrink-0"
        >
          Check Paper
        </button>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-neutral-200">
            <div className="h-14 px-4 border-b border-neutral-200 flex items-center justify-between">
              <span className="text-base font-bold">Teach Matric</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-neutral-700"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 text-sm font-medium flex items-center gap-3 ${
                      active ? 'bg-neutral-950 text-white' : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-neutral-200 space-y-2">
              <div className="text-xs font-semibold truncate">{user.displayName}</div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleSignOut();
                }}
                className="text-xs text-neutral-600 underline"
              >
                {user.isDemo ? 'Exit Demo' : 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Desktop Contextual Breadcrumb Bar */}
        <div className="hidden lg:flex h-16 px-8 border-b border-neutral-200 items-center justify-between gap-8">
          <div className="text-sm text-neutral-500 whitespace-nowrap">
            <span>Teach Matric</span>
            <span className="mx-2 text-neutral-300">/</span>
            <span className="text-neutral-950 font-medium">{currentNavLabel}</span>
          </div>
          <div className="text-xs text-neutral-500 whitespace-nowrap">
            {user.isDemo
              ? 'Demo Workspace · Local Karachi sample data'
              : `Signed in as ${user.email}`}
          </div>
        </div>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1280px] w-full mx-auto">
          {workspaceError && (
            <div
              role="alert"
              className="mb-6 border border-red-200 bg-red-50/60 px-4 py-3 text-sm text-red-800"
            >
              {workspaceError}
            </div>
          )}
          {dataLoading ? (
            <div className="py-16 text-center text-sm text-neutral-500">
              Loading school exams and marking criteria...
            </div>
          ) : (
            <>
              {activeView === 'summary' && (
                <SummaryView
                  exams={exams}
                  papers={papers}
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

              {activeView === 'check' && (
                <CheckPaperView
                  user={user}
                  exams={exams}
                  papers={papers}
                  students={students}
                  criteriaMap={criteriaMap}
                  initialExamId={checkInitialExamId}
                  initialPaper={checkInitialPaper}
                  onSavePaper={handleSavePaper}
                  onGetAuthToken={getAuthToken}
                />
              )}

              {activeView === 'exams' && (
                <ExamsView
                  exams={exams}
                  papers={papers}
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
                  exams={exams}
                  papers={papers}
                  students={students}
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
