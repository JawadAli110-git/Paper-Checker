import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AuthUser,
  Exam,
  GradedPaper,
  OmrOption,
  QuestionGrade,
  Student,
  SubjectCriteria,
  SubjectId,
} from '../types';
import {
  buildSafeAiGradePayload,
  computePaperTotals,
  estimateTokenCost,
  normalizeAiQuestions,
  PKR_PER_USD,
  roundToHalf,
  sanitizeRollNumber,
} from '../utils/grading';
import { scoreOmrResponses } from '../utils/omr';
import { exportStudentMarksheetPdf } from '../utils/export';
import { makeSafeId } from '../services/firestoreService';
import { OmrScannerPanel } from './OmrScannerPanel';

interface ScannedPage {
  id: string;
  name: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
  checked: boolean;
}

interface CheckPaperViewProps {
  user: AuthUser;
  exams: Exam[];
  papers: GradedPaper[];
  students: Student[];
  criteriaMap: Partial<Record<SubjectId, SubjectCriteria>>;
  initialExamId: string;
  initialPaper: GradedPaper | null;
  onSavePaper: (
    paper: Omit<GradedPaper, 'checkedByUid' | 'checkedByName' | 'createdAt' | 'updatedAt'>,
    isExisting: boolean
  ) => Promise<GradedPaper>;
  onGetAuthToken: () => Promise<string | null>;
}

function generateSampleMathsSheetDataUrl(rollNo: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 980;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#fdfdf9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 1;
  for (let y = 120; y < 940; y += 34) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(720, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#fca5a5';
  ctx.beginPath();
  ctx.moveTo(96, 0);
  ctx.lineTo(96, 980);
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`MARKDESK ANSWER SHEET — ROLL NO: ${rollNo}`, 110, 56);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#374151';
  ctx.fillText('Subject: Mathematics (Class X)   |   Section B & C', 110, 84);

  ctx.fillStyle = '#1d3557';
  ctx.font = 'italic 19px Georgia, serif';
  const lines = [
    'Q. B-1 (5 Marks): Solve 2x^2 - 7x + 3 = 0 by quadratic formula.',
    '   a = 2, b = -7, c = 3',
    '   x = [ -(-7) +- sqrt((-7)^2 - 4(2)(3)) ] / (2*2)',
    '   x = [ 7 +- sqrt(49 - 24) ] / 4  =  (7 +- 5) / 4',
    '   x = 12/4 = 3   or   x = 2/4 = 1/2   (Ans)',
    '',
    'Q. B-2 (5 Marks): Find inverse of A = [[3, 2], [1, 4]]',
    '   |A| = (3)(4) - (2)(1) = 12 - 2 = 10',
    '   Adj(A) = [[4, -2], [-1, 3]]',
    '   A^-1 = (1/10) [[4, -2], [-1, 3]]  -> wrote 1/12 in final line [slip]',
    '',
    'Q. B-3 (5 Marks): Find remainder when P(x)=x^3-4x^2+5x-2 / (x-2)',
    '   Put x = 2: P(2) = (2)^3 - 4(2)^2 + 5(2) - 2',
    '   [smudged / overwritten ink on expansion line...]',
    '   Remainder = 0 ?',
  ];
  lines.forEach((line, i) => {
    ctx.fillText(line, 112, 148 + i * 34);
  });

  return canvas.toDataURL('image/jpeg', 0.9);
}

export function CheckPaperView({
  user,
  exams,
  papers,
  students,
  criteriaMap,
  initialExamId,
  initialPaper,
  onSavePaper,
  onGetAuthToken,
}: CheckPaperViewProps) {
  const [selectedExamId, setSelectedExamId] = useState(
    initialPaper?.examId || initialExamId || exams[0]?.examId || ''
  );
  const exam = exams.find((e) => e.examId === selectedExamId) || exams[0] || null;
  const activeCriteria = exam ? criteriaMap[exam.subjectId] : undefined;

  const [activeTab, setActiveTab] = useState<'bc' | 'omr'>('bc');
  const [paperId, setPaperId] = useState(initialPaper?.paperId || makeSafeId('paper'));
  const [isExistingPaper, setIsExistingPaper] = useState(Boolean(initialPaper));
  const [rollNumber, setRollNumber] = useState(initialPaper?.rollNumber || '');
  const [omrAnswers, setOmrAnswers] = useState<OmrOption[]>(
    initialPaper?.omrAnswers || (exam ? Array(exam.omrKey.length).fill('') : [])
  );
  const [questions, setQuestions] = useState<QuestionGrade[]>(initialPaper?.questions || []);
  const [inputTokens, setInputTokens] = useState(initialPaper?.inputTokens || 0);
  const [outputTokens, setOutputTokens] = useState(initialPaper?.outputTokens || 0);
  const [paperStatus, setPaperStatus] = useState<GradedPaper['status']>(
    initialPaper?.status || 'draft'
  );
  const [lockedCriteriaVersion, setLockedCriteriaVersion] = useState(
    initialPaper?.criteriaVersionNumber || activeCriteria?.currentVersionNumber || 1
  );
  const [lockedCriteriaVersionId, setLockedCriteriaVersionId] = useState(
    initialPaper?.criteriaVersionId || activeCriteria?.currentVersionId || 'v1'
  );

  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [useHighThinking, setUseHighThinking] = useState(false);
  const [grading, setGrading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // HCI Direct Manipulation states for inspecting scanned answer sheets
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  useEffect(() => {
    if (initialPaper) {
      setSelectedExamId(initialPaper.examId);
      setPaperId(initialPaper.paperId);
      setIsExistingPaper(true);
      setRollNumber(initialPaper.rollNumber);
      setOmrAnswers(initialPaper.omrAnswers);
      setQuestions(initialPaper.questions);
      setInputTokens(initialPaper.inputTokens);
      setOutputTokens(initialPaper.outputTokens);
      setPaperStatus(initialPaper.status);
      setLockedCriteriaVersion(initialPaper.criteriaVersionNumber);
      setLockedCriteriaVersionId(initialPaper.criteriaVersionId);
      setPages([]);
      setZoom(1);
      setRotation(0);
      setError(null);
      setToast(null);
    }
  }, [initialPaper]);

  const studentsByRoll = useMemo(() => {
    const map: Record<string, Student> = {};
    for (const s of students) map[s.rollNumber] = s;
    return map;
  }, [students]);

  const cleanRollNow = sanitizeRollNumber(rollNumber);
  const matchedStudent = studentsByRoll[cleanRollNow];
  const omrScored = useMemo(
    () => scoreOmrResponses(omrAnswers, exam?.omrKey || []),
    [omrAnswers, exam]
  );

  const totals = useMemo(
    () =>
      computePaperTotals(
        omrScored.correctCount,
        omrScored.totalQuestions,
        questions,
        questions.length > 0 ? undefined : exam?.totalMarks
      ),
    [omrScored, questions, exam]
  );

  const estCost = estimateTokenCost(inputTokens, outputTokens);
  const isLockedForTeacher =
    isExistingPaper && paperStatus === 'finalized' && user.role !== 'admin';

  // HCI Guided 3-Step Workflow Status
  const step1Done = Boolean(exam && cleanRollNow);
  const step2Done = questions.length > 0 || pages.some((p) => p.checked);
  const step3Done = isExistingPaper && paperStatus === 'finalized' && totals.flaggedCount === 0;

  const startFreshPaper = (nextExamId?: string) => {
    const targetExam = exams.find((e) => e.examId === (nextExamId || selectedExamId)) || exam;
    const crit = targetExam ? criteriaMap[targetExam.subjectId] : undefined;
    if (nextExamId) setSelectedExamId(nextExamId);
    setPaperId(makeSafeId('paper'));
    setIsExistingPaper(false);
    setRollNumber('');
    setOmrAnswers(targetExam ? Array(targetExam.omrKey.length).fill('') : []);
    setQuestions([]);
    setInputTokens(0);
    setOutputTokens(0);
    setPaperStatus('draft');
    setLockedCriteriaVersion(crit?.currentVersionNumber || 1);
    setLockedCriteriaVersionId(crit?.currentVersionId || 'v1');
    setPages([]);
    setActivePageIndex(0);
    setZoom(1);
    setRotation(0);
    setError(null);
    setToast(null);
  };

  const handleLoadExistingPaper = (existingId: string) => {
    const found = papers.find((p) => p.paperId === existingId);
    if (!found) return;
    setSelectedExamId(found.examId);
    setPaperId(found.paperId);
    setIsExistingPaper(true);
    setRollNumber(found.rollNumber);
    setOmrAnswers(found.omrAnswers);
    setQuestions(found.questions);
    setInputTokens(found.inputTokens);
    setOutputTokens(found.outputTokens);
    setPaperStatus(found.status);
    setLockedCriteriaVersion(found.criteriaVersionNumber);
    setLockedCriteriaVersionId(found.criteriaVersionId);
    setPages([]);
    setZoom(1);
    setRotation(0);
    setError(null);
    setToast(`Loaded Roll No ${found.rollNumber}.`);
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    Array.from(fileList).forEach((file) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        setError('Please upload JPEG, PNG, or WebP answer sheet images.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const rawDataUrl = String(reader.result || '');
        const appendPage = (dataUrl: string, mimeType: string) => {
          const comma = dataUrl.indexOf(',');
          const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
          setPages((prev) => {
            const next = [
              ...prev,
              {
                id: makeSafeId('page'),
                name: file.name,
                dataUrl,
                base64,
                mimeType,
                checked: false,
              },
            ];
            setActivePageIndex(next.length - 1);
            setZoom(1);
            setRotation(0);
            return next;
          });
        };

        const img = new Image();
        img.onload = () => {
          const MAX_DIM = 1600;
          const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
          if (scale >= 1 && file.size <= 600 * 1024) {
            appendPage(rawDataUrl, file.type);
            return;
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            appendPage(rawDataUrl, file.type);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const optimizedUrl = canvas.toDataURL('image/jpeg', 0.85);
          appendPage(optimizedUrl, 'image/jpeg');
        };
        img.onerror = () => appendPage(rawDataUrl, file.type);
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleLoadSampleMathsScan = () => {
    const sampleRoll = sanitizeRollNumber(rollNumber) || 'TM-1005';
    if (!rollNumber.trim()) setRollNumber(sampleRoll);
    const dataUrl = generateSampleMathsSheetDataUrl(sampleRoll);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const page: ScannedPage = {
      id: makeSafeId('sample-page'),
      name: `Sample_Maths_${sampleRoll}_Page1.jpg`,
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      checked: true,
    };
    setPages([page]);
    setActivePageIndex(0);
    setZoom(1);
    setRotation(0);

    const sampleQuestions = normalizeAiQuestions([
      {
        question_number: 'B-1',
        section: 'B',
        marks_given: 5,
        total_marks: 5,
        remark: 'Quadratic formula and discriminant correct; both roots (3 and 1/2) match key.',
        needs_review: false,
      },
      {
        question_number: 'B-2',
        section: 'B',
        marks_given: 4,
        total_marks: 5,
        remark: 'Determinant (10) and adjoint method correct; wrote 1/12 instead of 1/10 on final line (-1 mark per Maths criteria).',
        needs_review: false,
      },
      {
        question_number: 'B-3',
        section: 'B',
        marks_given: 2.25,
        total_marks: 5,
        remark: 'Substitution x=2 started correctly, but expansion line is smudged/overwritten. Flagged for teacher verification.',
        needs_review: true,
        review_reason: 'Smudged ink on polynomial expansion line; AI will not guess.',
      },
    ]);
    setQuestions(sampleQuestions);
    setInputTokens(3840);
    setOutputTokens(520);
    setToast(
      'Loaded sample Maths scan and structured AI output (2.25 rounded automatically to 2.5; Q B-3 flagged for review).'
    );
  };

  const handleGradeActivePage = async () => {
    setError(null);
    setToast(null);
    if (!exam) {
      setError('Select an exam first.');
      return;
    }
    const cleanRoll = sanitizeRollNumber(rollNumber);
    if (!cleanRoll) {
      setError('Enter the student Roll Number before running AI checking.');
      return;
    }
    const page = pages[activePageIndex];
    if (!page) {
      setError('Upload or capture a scanned answer sheet page image first.');
      return;
    }
    if (!activeCriteria?.currentText) {
      setError('No marking criteria saved for this subject yet. Ask Admin to set criteria first.');
      return;
    }

    if (user.isDemo) {
      setError(
        'Live Gemini AI checking requires Google Sign-In. In Demo Workspace, click "Load Sample Scan" to test the full review, 0.5-rounding, and edit workflow.'
      );
      return;
    }

    setGrading(true);
    try {
      const token = await onGetAuthToken();
      if (!token) {
        throw new Error('Could not obtain Google authentication token. Please sign in again.');
      }

      const payload = buildSafeAiGradePayload({
        rollNumber: cleanRoll,
        subjectId: exam.subjectId,
        subjectName: exam.subjectName,
        criteriaText: activeCriteria.currentText,
        criteriaVersionNumber: activeCriteria.currentVersionNumber,
        keyId: exam.keyId,
        keyNotes: exam.keyNotes,
        imageBase64: page.base64,
        imageMimeType: page.mimeType,
        useHighThinking,
      });

      const res = await fetch('/api/grade-page', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...payload, examId: exam.examId }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI grading failed.');
      }

      const normalized = normalizeAiQuestions(data.questions || [], activePageIndex, data.sources || []);
      if (normalized.length === 0) {
        setToast('AI checked the page but found no Section B or C questions. You can add questions manually.');
      } else {
        setQuestions((prev) => [...prev, ...normalized]);
        setLockedCriteriaVersion(activeCriteria.currentVersionNumber);
        setLockedCriteriaVersionId(activeCriteria.currentVersionId);
        setInputTokens((prev) => prev + Number(data.usage?.inputTokens || 0));
        setOutputTokens((prev) => prev + Number(data.usage?.outputTokens || 0));
        setPages((prev) =>
          prev.map((p, idx) => (idx === activePageIndex ? { ...p, checked: true } : p))
        );
        const flagged = normalized.filter((q) => q.needsReview).length;
        setToast(
          `Checked ${normalized.length} question${normalized.length === 1 ? '' : 's'} using Criteria v${activeCriteria.currentVersionNumber}${
            flagged > 0 ? ` · ${flagged} flagged for your review` : ''
          }.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grade page.');
    } finally {
      setGrading(false);
    }
  };

  const updateQuestion = (index: number, patch: Partial<QuestionGrade>) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== index) return q;
        const nextTotal = patch.totalMarks !== undefined ? roundToHalf(patch.totalMarks) : q.totalMarks;
        const nextTeacher =
          patch.teacherMarks !== undefined
            ? roundToHalf(patch.teacherMarks, nextTotal)
            : q.teacherMarks;
        return {
          ...q,
          ...patch,
          totalMarks: nextTotal,
          teacherMarks: nextTeacher,
        };
      })
    );
  };

  const handleAddManualQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        questionNumber: `B-${prev.length + 1}`,
        section: 'B',
        totalMarks: 5,
        aiMarks: 0,
        teacherMarks: 0,
        aiRemark: 'Manually added by teacher.',
        teacherRemark: '',
        needsReview: false,
      },
    ]);
  };

  const handleSave = async (targetStatus: GradedPaper['status']) => {
    setError(null);
    setToast(null);
    if (!exam) return;
    const cleanRoll = sanitizeRollNumber(rollNumber);
    if (!cleanRoll) {
      setError('Roll Number is required before saving.');
      return;
    }

    const finalStatus: GradedPaper['status'] =
      targetStatus === 'finalized' && totals.flaggedCount > 0 ? 'needs_review' : targetStatus;

    setSaving(true);
    try {
      const saved = await onSavePaper(
        {
          paperId,
          examId: exam.examId,
          subjectId: exam.subjectId,
          rollNumber: cleanRoll,
          criteriaVersionNumber: lockedCriteriaVersion,
          criteriaVersionId: lockedCriteriaVersionId,
          omrAnswers,
          omrMarks: totals.omrMarks,
          omrTotal: totals.omrTotal,
          questions,
          aiTotal: totals.aiTotal,
          teacherTotal: totals.teacherTotal,
          maxMarks: totals.maxMarks,
          flaggedCount: totals.flaggedCount,
          overrideCount: totals.overrideCount,
          status: finalStatus,
          inputTokens,
          outputTokens,
          estimatedCostUsd: estCost.usd,
        },
        isExistingPaper
      );
      setIsExistingPaper(true);
      setPaperStatus(saved.status);
      setToast(
        finalStatus === 'needs_review' && targetStatus === 'finalized'
          ? `Saved Roll No ${cleanRoll} as Needs Review (${totals.flaggedCount} flagged question still unresolved).`
          : `Saved Roll No ${cleanRoll} (${saved.teacherTotal}/${saved.maxMarks}) as ${saved.status}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save paper.');
    } finally {
      setSaving(false);
    }
  };

  // Keep latest save callback in a ref so Ctrl/Cmd+S listener is bound ONCE (prevents re-binding lag on every keystroke)
  const quickSaveRef = useRef<() => void>(() => {});
  quickSaveRef.current = () => {
    if (!saving && !isLockedForTeacher && exam && cleanRollNow) {
      void handleSave('draft');
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        quickSaveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const examPapers = useMemo(
    () => (exam ? papers.filter((p) => p.examId === exam.examId) : []),
    [papers, exam]
  );

  if (!exam) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center space-y-2 max-w-xl mx-auto">
        <h2 className="text-base font-bold text-slate-950">
          {user.role === 'admin'
            ? 'No exams available yet'
            : 'Access Pending — No Classes Assigned Yet'}
        </h2>
        <p className="text-sm text-slate-600">
          {user.role === 'admin'
            ? 'Create an exam and upload its PDF answer key in Exams & Keys first.'
            : `Newly registered accounts do not have direct access to answer keys or paper checking. Ask your Administrator to assign ${user.email} to a Class and Subject in Classes & Checkers.`}
        </p>
      </div>
    );
  }

  const activePage = pages[activePageIndex] || null;
  const verifiedQuestionsCount = questions.filter((q) => !q.needsReview).length;
  const gradeDisabledHint = !activePage
    ? 'Upload or scan a page image to check with AI.'
    : !cleanRollNow
    ? 'Enter student Roll Number to check with AI.'
    : null;

  return (
    <div className="space-y-6">
      {/* Top Workbench Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Check Papers</h1>
          <p className="text-sm text-slate-600 mt-1 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
            <span>
              Privacy active: only Roll Number and page images go to AI — student names stay local.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => startFreshPaper()}
            className="h-10 px-3.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
          >
            New Student Paper
          </button>

          {questions.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportStudentMarksheetPdf(
                  exam,
                  {
                    paperId,
                    examId: exam.examId,
                    subjectId: exam.subjectId,
                    rollNumber: sanitizeRollNumber(rollNumber) || 'UNASSIGNED',
                    criteriaVersionNumber: lockedCriteriaVersion,
                    criteriaVersionId: lockedCriteriaVersionId,
                    omrAnswers,
                    omrMarks: totals.omrMarks,
                    omrTotal: totals.omrTotal,
                    questions,
                    aiTotal: totals.aiTotal,
                    teacherTotal: totals.teacherTotal,
                    maxMarks: totals.maxMarks,
                    flaggedCount: totals.flaggedCount,
                    overrideCount: totals.overrideCount,
                    status: paperStatus,
                    inputTokens,
                    outputTokens,
                    estimatedCostUsd: estCost.usd,
                    checkedByUid: user.uid,
                    checkedByName: user.displayName,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                  matchedStudent
                )
              }
              className="h-10 px-3.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mark Sheet PDF</span>
            </button>
          )}
        </div>
      </div>

      {/* HCI Heuristic #1: Live 3-Step Checking Progress Stepper */}
      <ol
        aria-label="Paper checking progress"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        {[
          {
            num: '1',
            title: 'Select Exam & Roll No',
            desc: step1Done ? `${exam.subjectName} · Roll ${cleanRollNow}` : 'Enter roll number below',
            done: step1Done,
            active: !step1Done,
          },
          {
            num: '2',
            title: 'Scan & Check Sheet',
            desc: step2Done
              ? `${questions.length} question${questions.length === 1 ? '' : 's'} extracted`
              : 'Upload or snap student page',
            done: step2Done,
            active: step1Done && !step2Done,
          },
          {
            num: '3',
            title: 'Verify & Finalize',
            desc: step3Done
              ? `Finalized · ${totals.teacherTotal}/${totals.maxMarks}`
              : totals.flaggedCount > 0
              ? `${totals.flaggedCount} flagged to verify`
              : 'Review marks & press Ctrl+S',
            done: step3Done,
            active: step2Done && !step3Done,
          },
        ].map((step) => (
          <li
            key={step.num}
            className={`px-4 py-3 rounded-xl border bg-white flex items-center gap-3 transition-colors ${
              step.active
                ? 'border-indigo-400 bg-indigo-50/30'
                : step.done
                ? 'border-emerald-200'
                : 'border-slate-200'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full text-xs font-mono font-bold inline-flex items-center justify-center shrink-0 ${
                step.done
                  ? 'bg-emerald-700 text-white'
                  : step.active
                  ? 'bg-indigo-700 text-white'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {step.done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : step.num}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-950 truncate">{step.title}</div>
              <div className="text-[11px] text-slate-500 truncate">{step.desc}</div>
            </div>
          </li>
        ))}
      </ol>

      {/* Exam + Roll Number + Resume Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-4 min-w-0">
          <label htmlFor="check-exam-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Exam &amp; Key
          </label>
          <select
            id="check-exam-select"
            value={exam.examId}
            onChange={(e) => startFreshPaper(e.target.value)}
            className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-900 truncate"
          >
            {exams.map((ex) => (
              <option key={ex.examId} value={ex.examId}>
                {ex.className ? `${ex.className} · ` : ''}{ex.title}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 min-w-0">
          <label htmlFor="check-roll-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Roll Number
          </label>
          <input
            id="check-roll-input"
            list="student-roll-options"
            type="text"
            value={rollNumber}
            onChange={(e) => setRollNumber(e.target.value)}
            placeholder="e.g., TM-1005"
            className="w-full h-10 px-3 rounded-lg text-sm font-mono border border-slate-300 bg-white text-slate-950"
          />
          <datalist id="student-roll-options">
            {students.map((s) => (
              <option key={s.studentId} value={s.rollNumber}>
                {s.rollNumber} ({s.className})
              </option>
            ))}
          </datalist>
        </div>

        <div className="md:col-span-3 min-w-0">
          <label htmlFor="check-resume-paper" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Or Load Checked Paper ({examPapers.length})
          </label>
          <select
            id="check-resume-paper"
            value={isExistingPaper ? paperId : ''}
            onChange={(e) => {
              if (e.target.value) handleLoadExistingPaper(e.target.value);
            }}
            className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-900 truncate"
          >
            <option value="">— Current / New Paper —</option>
            {examPapers.map((p) => (
              <option key={p.paperId} value={p.paperId}>
                {p.rollNumber} · {p.teacherTotal}/{p.maxMarks} ({p.status})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3 min-w-0">
          <div className="text-xs font-semibold text-slate-700 mb-1.5">Roster Lookup (Local)</div>
          <div
            title={matchedStudent ? `${matchedStudent.fullName} (${matchedStudent.className})` : 'Roll not in roster'}
            className={`h-10 px-3 rounded-lg flex items-center text-xs border truncate ${
              matchedStudent
                ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900 font-medium'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            {matchedStudent ? `${matchedStudent.fullName} · ${matchedStudent.className}` : 'Roll not in roster'}
          </div>
        </div>
      </div>

      {/* Section Tabs (Sections B & C vs Section A OMR) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 border-b border-slate-200">
        <div
          role="tablist"
          aria-label="Paper sections"
          className="flex items-center gap-5 overflow-x-auto max-w-full -mb-px"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bc'}
            onClick={() => setActiveTab('bc')}
            className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'bc'
                ? 'border-indigo-700 text-slate-950'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Sections B &amp; C — AI Checking ({totals.teacherSectionBCTotal} marks)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'omr'}
            onClick={() => setActiveTab('omr')}
            className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'omr'
                ? 'border-indigo-700 text-slate-950'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Section A — OMR ({totals.omrMarks}/{totals.omrTotal})
          </button>
        </div>

        <div className="pb-2.5 sm:pb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums min-w-0">
          <span>{exam.className}</span>
          <span aria-hidden="true">·</span>
          <span>v{lockedCriteriaVersion}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[200px]">Key: {exam.keyFileName}</span>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}

      {activeTab === 'omr' ? (
        <OmrScannerPanel
          exam={exam}
          rollNumber={rollNumber}
          omrAnswers={omrAnswers}
          onChangeOmrAnswers={setOmrAnswers}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Pane: Scanned Page Capture & Interactive Zoom/Rotate Viewer */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-bold text-slate-950">Scanned Answer Page</h2>
                <p className="text-xs text-slate-500">
                  Drag &amp; drop, capture with phone camera, or upload scans.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useHighThinking}
                  onChange={(e) => setUseHighThinking(e.target.checked)}
                  className="accent-indigo-700"
                />
                <span>Deep reasoning</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="h-10 px-3.5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Scan / Upload Page</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  multiple
                  onChange={(e) => handleFilesSelected(e.target.files)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={handleGradeActivePage}
                disabled={grading || !activePage}
                className="h-10 px-3.5 rounded-lg text-xs font-semibold border border-indigo-700 bg-indigo-50/60 text-indigo-900 hover:bg-indigo-100 disabled:opacity-45 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{grading ? 'Checking with AI...' : 'Check Page with AI'}</span>
              </button>

              {user.isDemo && (
                <button
                  type="button"
                  onClick={handleLoadSampleMathsScan}
                  className="h-10 px-3 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Load Sample Scan
                </button>
              )}
            </div>

            {gradeDisabledHint && !grading && (
              <p className="text-[11px] text-slate-500">{gradeDisabledHint}</p>
            )}

            {/* Page Thumbnails + Interactive Zoom/Rotate Controls */}
            {activePage && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {pages.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActivePageIndex(idx);
                        setZoom(1);
                        setRotation(0);
                      }}
                      className={`h-8 px-2.5 rounded-md text-xs font-mono border shrink-0 transition-colors cursor-pointer ${
                        idx === activePageIndex
                          ? 'border-slate-950 bg-slate-950 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Page {idx + 1} {p.checked ? '✓' : ''}
                    </button>
                  ))}
                </div>

                {/* Direct Manipulation Zoom & Rotate Toolbar */}
                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    aria-label="Zoom out page"
                    onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-700 hover:bg-white cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <span className="px-1.5 text-[11px] font-mono tabular-nums text-slate-700">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in page"
                    onClick={() => setZoom((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-700 hover:bg-white cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Rotate page 90 degrees"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-700 hover:bg-white cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {(zoom !== 1 || rotation !== 0) && (
                    <button
                      type="button"
                      aria-label="Reset page view"
                      onClick={() => {
                        setZoom(1);
                        setRotation(0);
                      }}
                      className="px-1.5 h-7 rounded-md text-[11px] font-medium text-indigo-700 hover:bg-white cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Drag-and-Drop Preview Frame */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingPage(true);
              }}
              onDragLeave={() => setIsDraggingPage(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingPage(false);
                handleFilesSelected(e.dataTransfer.files);
              }}
              className={`rounded-xl border transition-colors min-h-[360px] max-h-[560px] overflow-auto flex items-center justify-center p-3 ${
                isDraggingPage
                  ? 'border-indigo-500 bg-indigo-50/40 border-dashed'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              {activePage ? (
                <img
                  src={activePage.dataUrl}
                  alt={`Scanned answer page ${activePageIndex + 1} for roll ${rollNumber || 'student'}`}
                  referrerPolicy="no-referrer"
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                    transformOrigin: 'center center',
                  }}
                  className="max-h-[520px] w-auto object-contain rounded border border-slate-200 bg-white transition-transform duration-150"
                />
              ) : (
                <div className="text-center max-w-xs space-y-2 py-12">
                  <Camera className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-800">
                    Drop a scanned page here or click Scan
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Images are automatically optimized to crisp 1600px JPEG for fast, accurate handwriting extraction.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Pane: Question-by-Question Review, Quick Presets & 0.5-Step Edit */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">
                    Question Marks &amp; Remarks (0.5 Steps)
                  </h2>
                  <p className="text-xs text-slate-500">
                    AI original marks stay preserved beside your final marks. Totals are summed in code.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddManualQuestion}
                  disabled={isLockedForTeacher}
                  className="h-9 px-3 rounded-lg text-xs font-medium border border-slate-300 text-slate-800 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Question</span>
                </button>
              </div>

              {questions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                    <span>
                      Review Progress: {verifiedQuestionsCount}/{questions.length} verified
                    </span>
                    <span>
                      {totals.flaggedCount > 0 ? `${totals.flaggedCount} flagged` : 'Ready to finalize'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        totals.flaggedCount > 0 ? 'bg-amber-500' : 'bg-emerald-600'
                      }`}
                      style={{ width: `${(verifiedQuestionsCount / questions.length) * 100}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {isLockedForTeacher && (
              <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 text-xs text-slate-700">
                This paper is finalized and locked. Only Academics Admin can reopen finalized papers.
              </div>
            )}

            {/* Questions List */}
            <div className="divide-y divide-slate-200">
              {questions.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  {grading
                    ? 'Extracting handwritten answers and checking against your key...'
                    : 'Scan a page and click “Check Page with AI” — or load a checked paper — to inspect question marks here.'}
                </div>
              ) : (
                questions.map((q, idx) => {
                  const isOverridden = q.teacherMarks !== q.aiMarks;
                  const halfMark = roundToHalf(q.totalMarks / 2, q.totalMarks);
                  return (
                    <div
                      key={`${q.questionNumber}-${idx}`}
                      className={`p-5 space-y-3.5 transition-colors ${
                        q.needsReview ? 'bg-amber-50/45' : 'bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            aria-label={`Question ${idx + 1} number`}
                            value={q.questionNumber}
                            disabled={isLockedForTeacher}
                            onChange={(e) =>
                              updateQuestion(idx, { questionNumber: e.target.value })
                            }
                            className="w-20 h-9 px-2.5 rounded-lg text-xs font-mono font-bold border border-slate-300 bg-white"
                          />
                          <select
                            aria-label={`Question ${idx + 1} section`}
                            value={q.section}
                            disabled={isLockedForTeacher}
                            onChange={(e) =>
                              updateQuestion(idx, { section: e.target.value as 'B' | 'C' })
                            }
                            className="h-9 px-2 rounded-lg text-xs border border-slate-300 bg-white"
                          >
                            <option value="B">Sec B</option>
                            <option value="C">Sec C</option>
                          </select>
                          <span className="text-xs text-slate-500 font-mono tabular-nums">
                            Max:
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            max="50"
                            aria-label={`Question ${q.questionNumber} max marks`}
                            value={q.totalMarks}
                            disabled={isLockedForTeacher}
                            onChange={(e) =>
                              updateQuestion(idx, { totalMarks: Number(e.target.value) })
                            }
                            className="w-16 h-9 px-2 rounded-lg text-xs font-mono tabular-nums border border-slate-300 bg-white"
                          />
                        </div>

                        <div className="flex items-start gap-4">
                          {/* AI Original Mark */}
                          <div className="text-right">
                            <div className="text-[11px] text-slate-500">AI Original</div>
                            <div className="text-sm font-mono tabular-nums text-slate-600 mt-1">
                              {q.aiMarks} / {q.totalMarks}
                            </div>
                          </div>

                          {/* Teacher Final Mark with Fitts's Law Steppers & Quick Presets */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-slate-900">
                                Teacher Final {isOverridden ? '(Edited)' : ''}
                              </span>
                              {isOverridden && !isLockedForTeacher && (
                                <button
                                  type="button"
                                  onClick={() => updateQuestion(idx, { teacherMarks: q.aiMarks })}
                                  className="inline-flex items-center gap-0.5 text-indigo-700 hover:text-indigo-900 font-medium cursor-pointer"
                                  title="Revert to AI mark"
                                >
                                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                  <span>Undo</span>
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Decrease ${q.questionNumber} mark by 0.5`}
                                disabled={isLockedForTeacher}
                                onClick={() =>
                                  updateQuestion(idx, { teacherMarks: q.teacherMarks - 0.5 })
                                }
                                className="w-9 h-9 rounded-lg text-sm font-mono font-semibold border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max={q.totalMarks}
                                aria-label={`Teacher final mark for ${q.questionNumber}`}
                                value={q.teacherMarks}
                                disabled={isLockedForTeacher}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    teacherMarks: Number(e.target.value),
                                  })
                                }
                                className="w-16 h-9 px-2 rounded-lg text-center text-sm font-mono font-bold tabular-nums border-2 border-slate-950 bg-white"
                              />
                              <button
                                type="button"
                                aria-label={`Increase ${q.questionNumber} mark by 0.5`}
                                disabled={isLockedForTeacher}
                                onClick={() =>
                                  updateQuestion(idx, { teacherMarks: q.teacherMarks + 0.5 })
                                }
                                className="w-9 h-9 rounded-lg text-sm font-mono font-semibold border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                              >
                                +
                              </button>
                            </div>

                            {!isLockedForTeacher && (
                              <div className="flex items-center gap-1 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => updateQuestion(idx, { teacherMarks: 0 })}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono cursor-pointer"
                                >
                                  0
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateQuestion(idx, { teacherMarks: halfMark })}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono cursor-pointer"
                                >
                                  Half ({halfMark})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateQuestion(idx, { teacherMarks: q.totalMarks })}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono cursor-pointer"
                                >
                                  Full ({q.totalMarks})
                                </button>
                              </div>
                            )}
                          </div>

                          {!isLockedForTeacher && (
                            <button
                              type="button"
                              aria-label={`Remove question ${q.questionNumber}`}
                              onClick={() =>
                                setQuestions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-2 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {q.needsReview && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-amber-100/75 border border-amber-300 text-xs text-amber-950">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                            <span>
                              Flagged for teacher check: {q.reviewReason || 'AI was unsure or handwriting was unclear.'}
                            </span>
                          </div>
                          {!isLockedForTeacher && (
                            <button
                              type="button"
                              onClick={() => updateQuestion(idx, { needsReview: false })}
                              className="h-7 px-2.5 rounded-md bg-amber-900 text-white font-semibold hover:bg-amber-950 whitespace-nowrap cursor-pointer"
                            >
                              Mark Verified
                            </button>
                          )}
                        </div>
                      )}

                      {q.verifiedOutsideKey && (
                        <div className="text-xs text-emerald-800 flex flex-wrap items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Verified alternative scientific answer via web search</span>
                          {q.sources?.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 underline text-slate-700 hover:text-slate-950"
                            >
                              <span>{src.title || 'Source'}</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor={`remark-${idx}`}
                          className="block text-[11px] font-medium text-slate-500 mb-1"
                        >
                          Remark (Editable before saving)
                        </label>
                        <textarea
                          id={`remark-${idx}`}
                          rows={2}
                          value={q.teacherRemark}
                          disabled={isLockedForTeacher}
                          onChange={(e) =>
                            updateQuestion(idx, { teacherRemark: e.target.value })
                          }
                          className="w-full p-2.5 rounded-lg text-xs text-slate-900 border border-slate-300 bg-white leading-relaxed"
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Code-Computed Total Footer & Save Bar */}
            <div className="p-5 bg-slate-50 border-t border-slate-200 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Section A (OMR)</div>
                  <div className="font-mono font-semibold tabular-nums text-sm text-slate-950 mt-0.5">
                    {totals.omrMarks} / {totals.omrTotal}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">AI Original Total</div>
                  <div className="font-mono font-semibold tabular-nums text-sm text-slate-700 mt-0.5">
                    {totals.aiTotal} / {totals.maxMarks}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Teacher Final Total</div>
                  <div
                    data-testid="teacher-final-total"
                    className="font-mono font-bold tabular-nums text-base text-slate-950 mt-0.5"
                  >
                    {totals.teacherTotal} / {totals.maxMarks} ({totals.percentage}%)
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Overrides · Est. Cost</div>
                  <div className="font-mono tabular-nums text-xs text-slate-700 mt-1">
                    {totals.overrideCount} edit{totals.overrideCount === 1 ? '' : 's'} · Rs{' '}
                    {(estCost.usd * PKR_PER_USD).toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <span className="text-xs text-slate-500">
                  {totals.flaggedCount > 0
                    ? `${totals.flaggedCount} flagged question(s) remaining before finalization.`
                    : 'All questions reviewed. Write the final marks onto the physical sheet and save.'}
                </span>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={saving || isLockedForTeacher}
                    onClick={() => handleSave('draft')}
                    className="h-10 px-4 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving || isLockedForTeacher}
                    onClick={() => handleSave('finalized')}
                    className="h-10 px-5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Save & Finalize Paper'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
