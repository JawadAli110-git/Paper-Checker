import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Lock,
  RotateCcw,
} from 'lucide-react';
import type { AuthUser, CheckerAssignment, Exam, GradedPaper, Student } from '../types';
import { computeClassSummary, PKR_PER_USD } from '../utils/grading';
import { buildExamResultsCsv, downloadCsvFile, exportExamResultsPdf } from '../utils/export';

interface SummaryViewProps {
  user: AuthUser;
  assignments: CheckerAssignment[];
  exams: Exam[];
  papers: GradedPaper[];
  studentsByRoll: Record<string, Student>;
  selectedExamId: string;
  onSelectExamId: (examId: string) => void;
  onOpenPaper: (paper: GradedPaper) => void;
  onStartNewCheck: (examId: string) => void;
}

export function SummaryView({
  user,
  assignments,
  exams,
  papers,
  studentsByRoll,
  selectedExamId,
  onSelectExamId,
  onOpenPaper,
  onStartNewCheck,
}: SummaryViewProps) {
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'flagged' | 'finalized'>('all');
  const isAdmin = user.role === 'admin';
  const hasNoAssignedAccess = !isAdmin && exams.length === 0 && assignments.length === 0;

  const examsById = useMemo(() => {
    const map: Record<string, Exam> = {};
    for (const ex of exams) map[ex.examId] = ex;
    return map;
  }, [exams]);

  const activeExam = selectedExamId !== 'all' ? examsById[selectedExamId] || null : null;
  const scopedPapers = useMemo(
    () => (selectedExamId === 'all' ? papers : papers.filter((p) => p.examId === selectedExamId)),
    [papers, selectedExamId]
  );

  const summary = useMemo(() => computeClassSummary(scopedPapers), [scopedPapers]);
  const flaggedList = useMemo(
    () => scopedPapers.filter((p) => p.flaggedCount > 0 || p.status === 'needs_review'),
    [scopedPapers]
  );
  const finalizedCount = useMemo(
    () => scopedPapers.filter((p) => p.status === 'finalized' && p.flaggedCount === 0).length,
    [scopedPapers]
  );
  const draftCount = Math.max(0, scopedPapers.length - finalizedCount - flaggedList.length);

  const visiblePapers = useMemo(
    () =>
      scopedPapers.filter((p) => {
        if (ledgerFilter === 'flagged') return p.flaggedCount > 0 || p.status === 'needs_review';
        if (ledgerFilter === 'finalized') return p.status === 'finalized' && p.flaggedCount === 0;
        return true;
      }),
    [scopedPapers, ledgerFilter]
  );

  const handleExportCsv = () => {
    if (!activeExam) return;
    const csv = buildExamResultsCsv(activeExam, scopedPapers, studentsByRoll);
    const slug = activeExam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCsvFile(`markdesk-${slug}.csv`, csv);
  };

  const handleExportPdf = () => {
    if (!activeExam) return;
    exportExamResultsPdf(activeExam, scopedPapers, studentsByRoll, summary);
  };

  return (
    <div className="space-y-8">
      {/* Scope & Actions Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Class Summary</h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitor exam scores, review flagged sheets, compare AI-vs-teacher edits, and track checking cost.
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0 min-w-0">
          <label className="sr-only" htmlFor="summary-exam-select">
            Filter by exam
          </label>
          <select
            id="summary-exam-select"
            value={selectedExamId}
            onChange={(e) => {
              onSelectExamId(e.target.value);
              setLedgerFilter('all');
            }}
            className="h-10 px-3 rounded-lg text-sm bg-white border border-slate-300 text-slate-900 focus:border-indigo-600 w-full sm:w-auto sm:max-w-[225px] min-w-0 truncate"
          >
            <option value="all">All Exams ({papers.length} papers)</option>
            {exams.map((exam) => (
              <option key={exam.examId} value={exam.examId}>
                {exam.className ? `${exam.className} — ` : ''}{exam.title}
              </option>
            ))}
          </select>

          {activeExam && scopedPapers.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-10 px-3.5 rounded-lg text-sm font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="h-10 px-3.5 rounded-lg text-sm font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <span>Export PDF</span>
              </button>
            </>
          )}

          {exams.length > 0 && (
            <button
              type="button"
              onClick={() => onStartNewCheck(activeExam?.examId || exams[0]?.examId || '')}
              className="h-10 px-4 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Check New Paper
            </button>
          )}
        </div>
      </div>

      {hasNoAssignedAccess && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-5 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 min-w-0">
            <h2 className="text-sm font-bold text-amber-950">
              Access Pending — No Classes Assigned Yet
            </h2>
            <p className="text-xs text-amber-900 leading-relaxed">
              Your account ({user.email}) is active, but newly registered users do not get direct access to answer keys or paper checking. Ask your Administrator to assign you to a Class and Subject in <strong>Classes &amp; Checkers</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Primary KPI Grid — Clickable Flagged Card for Direct Manipulation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Class Average</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950">
            {summary.paperCount > 0 ? summary.average.toFixed(1) : '—'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {summary.paperCount} checked · {summary.passRate}% pass
          </div>
        </div>

        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Highest / Lowest</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950">
            {summary.paperCount > 0 ? `${summary.highest} / ${summary.lowest}` : '—'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Final teacher-verified totals
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setLedgerFilter((prev) => (prev === 'flagged' ? 'all' : 'flagged'))
          }
          className={`p-5 text-left rounded-xl border transition-colors cursor-pointer ${
            ledgerFilter === 'flagged'
              ? 'bg-amber-50/70 border-amber-400'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Flagged Papers</span>
            <span className="text-[11px] font-medium text-indigo-700">
              {ledgerFilter === 'flagged' ? 'Filtered' : 'Click to filter'}
            </span>
          </div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 flex items-baseline gap-2">
            <span>{summary.flaggedPapers}</span>
            {summary.flaggedPapers > 0 && (
              <span className="text-xs font-sans font-medium text-amber-700">Needs review</span>
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Unclear handwriting or unverified facts
          </div>
        </button>

        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Est. AI Cost</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950">
            ${summary.totalCostUsd.toFixed(4)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            PKR {summary.totalCostPkr.toFixed(2)} · {(summary.totalInputTokens + summary.totalOutputTokens).toLocaleString()} tokens
          </div>
        </div>
      </div>

      {/* HCI Visibility of System Status: Review Progress & AI Alignment Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="whitespace-nowrap">
            <span className="text-slate-500">AI Agreement: </span>
            <span className="font-mono font-semibold tabular-nums text-slate-950">
              {summary.aiAgreementRate}%
            </span>
            <span className="text-slate-500 ml-1.5 font-mono text-xs tabular-nums">
              ({summary.totalQuestions - summary.totalOverrides}/{summary.totalQuestions} Qs)
            </span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-slate-500">Teacher Overrides: </span>
            <span className="font-mono font-semibold tabular-nums text-slate-950">
              {summary.totalOverrides}
            </span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-slate-500">Avg. Mark Delta: </span>
            <span className="font-mono font-semibold tabular-nums text-slate-950">
              ±{summary.meanAbsDelta} marks
            </span>
          </div>
        </div>

        {scopedPapers.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Batch Completion Progress</span>
              <span className="font-mono tabular-nums">
                {finalizedCount} finalized · {flaggedList.length} flagged · {draftCount} draft
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
              {finalizedCount > 0 && (
                <div
                  className="h-full bg-emerald-600 transition-[width]"
                  style={{ width: `${(finalizedCount / scopedPapers.length) * 100}%` }}
                />
              )}
              {flaggedList.length > 0 && (
                <div
                  className="h-full bg-amber-500 transition-[width]"
                  style={{ width: `${(flaggedList.length / scopedPapers.length) * 100}%` }}
                />
              )}
              {draftCount > 0 && (
                <div
                  className="h-full bg-slate-400 transition-[width]"
                  style={{ width: `${(draftCount / scopedPapers.length) * 100}%` }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Flagged Queue Alert Section */}
      {flaggedList.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-950">
              Papers Flagged for Teacher Review ({flaggedList.length})
            </h2>
          </div>
          <div className="bg-white border border-amber-300 rounded-xl overflow-hidden divide-y divide-slate-200">
            {flaggedList.map((paper) => {
              const student = studentsByRoll[paper.rollNumber];
              const exam = examsById[paper.examId];
              return (
                <div
                  key={paper.paperId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/40 hover:bg-amber-50/70 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-950">
                      <span className="font-mono tabular-nums">{paper.rollNumber}</span>
                      <span className="mx-2 text-slate-400">·</span>
                      <span>{student?.fullName || 'Unregistered Student'}</span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {exam?.className ? `${exam.className} · ` : ''}{exam?.subjectName || paper.subjectId} · {paper.flaggedCount} flagged question
                      {paper.flaggedCount === 1 ? '' : 's'} · Criteria v{paper.criteriaVersionNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper)}
                    className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap cursor-pointer"
                  >
                    <span>Review Paper</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Checked Papers Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-slate-950">Checked Papers Ledger</h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {visiblePapers.length} of {scopedPapers.length}
            </span>
          </div>

          {/* Interactive Segmented Filter (HCI Recognition & Control) */}
          <div className="flex items-center gap-2 max-w-full overflow-x-auto">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 shrink-0">
              {(
                [
                  ['all', 'All'],
                  ['flagged', `Flagged (${flaggedList.length})`],
                  ['finalized', `Finalized (${finalizedCount})`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLedgerFilter(val)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    ledgerFilter === val
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {ledgerFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setLedgerFilter('all')}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {visiblePapers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            {scopedPapers.length === 0 ? (
              <>
                <FileText className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">No checked papers for this selection yet</p>
                <p className="text-xs text-slate-500">
                  {exams.length > 0
                    ? 'Select an exam and scan a student answer sheet to generate AI marks and remarks.'
                    : 'Once Admin assigns your classes and subjects, their exams and checked papers will appear here.'}
                </p>
                {exams.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onStartNewCheck(activeExam?.examId || exams[0]?.examId || '')}
                    className="mt-2 h-9 px-4 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors cursor-pointer"
                  >
                    Check First Paper
                  </button>
                )}
              </>
            ) : (
              <>
                <Filter className="w-5 h-5 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-900">No papers match this filter</p>
                <button
                  type="button"
                  onClick={() => setLedgerFilter('all')}
                  className="h-9 px-4 rounded-lg text-xs font-medium border border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  Show All Papers
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Roll No</th>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Subject · Criteria</th>
                  <th className="py-3 px-4 text-right">Sec A (OMR)</th>
                  <th className="py-3 px-4 text-right">AI Original</th>
                  <th className="py-3 px-4 text-right">Teacher Final</th>
                  <th className="py-3 px-4 text-right">Cost (PKR)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visiblePapers.map((paper) => {
                  const student = studentsByRoll[paper.rollNumber];
                  const exam = examsById[paper.examId];
                  const diff = Math.round((paper.teacherTotal - paper.aiTotal) * 10) / 10;
                  const pkr = (paper.estimatedCostUsd * PKR_PER_USD).toFixed(2);
                  const pct =
                    paper.maxMarks > 0
                      ? Math.min(100, Math.round((paper.teacherTotal / paper.maxMarks) * 100))
                      : 0;
                  return (
                    <tr
                      key={paper.paperId}
                      className="hover:bg-slate-50/90 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-950 whitespace-nowrap">
                        {paper.rollNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-900">
                        <div className="font-medium">{student?.fullName || 'Unregistered'}</div>
                        <div className="text-xs text-slate-500">{student?.className || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        <div className="font-medium text-slate-900">
                          {exam?.subjectName || paper.subjectId}
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="font-mono text-xs text-slate-500">
                            v{paper.criteriaVersionNumber}
                          </span>
                        </div>
                        {exam?.className && (
                          <div className="text-xs text-slate-500">{exam.className}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {paper.omrMarks}/{paper.omrTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {paper.aiTotal}/{paper.maxMarks}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-mono tabular-nums font-semibold text-slate-950">
                          {paper.teacherTotal}/{paper.maxMarks}
                          {diff !== 0 && (
                            <span className="ml-1.5 text-xs font-normal text-indigo-700">
                              ({diff > 0 ? `+${diff}` : diff})
                            </span>
                          )}
                        </div>
                        <div className="mt-1 ml-auto w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 60 ? 'bg-slate-900' : pct >= 40 ? 'bg-amber-500' : 'bg-red-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        Rs {pkr}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {paper.flaggedCount > 0 || paper.status === 'needs_review' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Flagged ({paper.flaggedCount})</span>
                          </span>
                        ) : paper.status === 'finalized' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Finalized</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-600">Draft</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(paper)}
                          className="h-8 px-3 rounded-md text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
