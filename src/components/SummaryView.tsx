import { AlertTriangle, ArrowUpRight, CheckCircle2, Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { Exam, GradedPaper, Student } from '../types';
import { computeClassSummary, PKR_PER_USD } from '../utils/grading';
import { buildExamResultsCsv, downloadCsvFile, exportExamResultsPdf } from '../utils/export';

interface SummaryViewProps {
  exams: Exam[];
  papers: GradedPaper[];
  studentsByRoll: Record<string, Student>;
  selectedExamId: string;
  onSelectExamId: (examId: string) => void;
  onOpenPaper: (paper: GradedPaper) => void;
  onStartNewCheck: (examId: string) => void;
}

export function SummaryView({
  exams,
  papers,
  studentsByRoll,
  selectedExamId,
  onSelectExamId,
  onOpenPaper,
  onStartNewCheck,
}: SummaryViewProps) {
  const activeExam = exams.find((e) => e.examId === selectedExamId) || null;
  const scopedPapers =
    selectedExamId === 'all'
      ? papers
      : papers.filter((p) => p.examId === selectedExamId);

  const summary = computeClassSummary(scopedPapers);
  const flaggedList = scopedPapers.filter((p) => p.flaggedCount > 0 || p.status === 'needs_review');

  const handleExportCsv = () => {
    if (!activeExam) return;
    const csv = buildExamResultsCsv(activeExam, scopedPapers, studentsByRoll);
    const slug = activeExam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCsvFile(`teach-matric-${slug}.csv`, csv);
  };

  const handleExportPdf = () => {
    if (!activeExam) return;
    exportExamResultsPdf(activeExam, scopedPapers, studentsByRoll, summary);
  };

  return (
    <div className="space-y-8">
      {/* Scope & Actions Row */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pb-6 border-b border-neutral-200">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Class Summary</h1>
          <p className="text-sm text-neutral-600 mt-1">
            Monitor exam scores, flagged papers, AI-vs-teacher alignment, and approximate token cost.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <label className="sr-only" htmlFor="summary-exam-select">
            Filter by exam
          </label>
          <select
            id="summary-exam-select"
            value={selectedExamId}
            onChange={(e) => onSelectExamId(e.target.value)}
            className="h-10 px-3 text-sm bg-white border border-neutral-300 text-neutral-950 focus:border-neutral-950 w-full sm:w-auto sm:max-w-[260px] min-w-0 truncate"
          >
            <option value="all">All Exams ({papers.length} papers)</option>
            {exams.map((exam) => (
              <option key={exam.examId} value={exam.examId}>
                {exam.title}
              </option>
            ))}
          </select>

          {activeExam && scopedPapers.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-10 px-3.5 text-sm font-medium border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="h-10 px-3.5 text-sm font-medium border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Export PDF</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onStartNewCheck(activeExam?.examId || exams[0]?.examId || '')}
            className="h-10 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
          >
            Check New Paper
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-neutral-200 border border-neutral-200">
        <div className="p-5 bg-white">
          <div className="text-xs font-medium text-neutral-500">Class Average</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-neutral-950">
            {summary.paperCount > 0 ? summary.average.toFixed(1) : '—'}
          </div>
          <div className="mt-1 text-xs text-neutral-500 font-mono tabular-nums">
            {summary.paperCount} checked · {summary.passRate}% pass
          </div>
        </div>

        <div className="p-5 bg-white">
          <div className="text-xs font-medium text-neutral-500">Highest / Lowest</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-neutral-950">
            {summary.paperCount > 0 ? `${summary.highest} / ${summary.lowest}` : '—'}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            Final teacher-verified totals
          </div>
        </div>

        <div className="p-5 bg-white">
          <div className="text-xs font-medium text-neutral-500">Flagged Papers</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-neutral-950 flex items-baseline gap-2">
            <span>{summary.flaggedPapers}</span>
            {summary.flaggedPapers > 0 && (
              <span className="text-xs font-sans font-medium text-amber-700">Needs review</span>
            )}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            Unclear handwriting or unverified facts
          </div>
        </div>

        <div className="p-5 bg-white">
          <div className="text-xs font-medium text-neutral-500">Est. AI Cost</div>
          <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-neutral-950">
            ${summary.totalCostUsd.toFixed(4)}
          </div>
          <div className="mt-1 text-xs text-neutral-500 font-mono tabular-nums">
            PKR {summary.totalCostPkr.toFixed(2)} · {(summary.totalInputTokens + summary.totalOutputTokens).toLocaleString()} tokens
          </div>
        </div>
      </div>

      {/* AI vs Teacher Agreement Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-4 px-5 border border-neutral-200 bg-neutral-50/50 text-sm">
        <div className="whitespace-nowrap">
          <span className="text-neutral-500">AI Agreement: </span>
          <span className="font-mono font-semibold tabular-nums text-neutral-950">
            {summary.aiAgreementRate}%
          </span>
          <span className="text-neutral-500 ml-1.5 font-mono text-xs tabular-nums">
            ({summary.totalQuestions - summary.totalOverrides}/{summary.totalQuestions} Qs)
          </span>
        </div>
        <div className="whitespace-nowrap">
          <span className="text-neutral-500">Teacher Overrides: </span>
          <span className="font-mono font-semibold tabular-nums text-neutral-950">
            {summary.totalOverrides}
          </span>
        </div>
        <div className="whitespace-nowrap">
          <span className="text-neutral-500">Avg. Mark Delta: </span>
          <span className="font-mono font-semibold tabular-nums text-neutral-950">
            ±{summary.meanAbsDelta} marks
          </span>
        </div>
      </div>

      {/* Flagged Queue Alert Section */}
      {flaggedList.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-neutral-950">
              Papers Flagged for Teacher Review ({flaggedList.length})
            </h2>
          </div>
          <div className="border border-amber-300 divide-y divide-neutral-200">
            {flaggedList.map((paper) => {
              const student = studentsByRoll[paper.rollNumber];
              const exam = exams.find((e) => e.examId === paper.examId);
              return (
                <div
                  key={paper.paperId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/30"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-neutral-950">
                      <span className="font-mono tabular-nums">{paper.rollNumber}</span>
                      <span className="mx-2 text-neutral-400">·</span>
                      <span>{student?.fullName || 'Unregistered Student'}</span>
                    </div>
                    <div className="text-xs text-neutral-600">
                      {exam?.subjectName || paper.subjectId} · {paper.flaggedCount} flagged question
                      {paper.flaggedCount === 1 ? '' : 's'} · Criteria v{paper.criteriaVersionNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper)}
                    className="h-9 px-3.5 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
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
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-neutral-950">Checked Papers Ledger</h2>
          <span className="text-xs text-neutral-500 font-mono tabular-nums">
            Showing {scopedPapers.length} record{scopedPapers.length === 1 ? '' : 's'}
          </span>
        </div>

        {scopedPapers.length === 0 ? (
          <div className="border border-neutral-200 p-10 text-center space-y-3">
            <FileText className="w-6 h-6 text-neutral-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-neutral-900">No checked papers for this selection yet</p>
            <p className="text-xs text-neutral-500">
              Select an exam and scan a student answer sheet to generate AI marks and remarks.
            </p>
            <button
              type="button"
              onClick={() => onStartNewCheck(activeExam?.examId || exams[0]?.examId || '')}
              className="mt-2 h-9 px-4 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 transition-colors"
            >
              Check First Paper
            </button>
          </div>
        ) : (
          <div className="border border-neutral-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600">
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
              <tbody className="divide-y divide-neutral-200">
                {scopedPapers.map((paper) => {
                  const student = studentsByRoll[paper.rollNumber];
                  const exam = exams.find((e) => e.examId === paper.examId);
                  const diff = Math.round((paper.teacherTotal - paper.aiTotal) * 10) / 10;
                  const pkr = (paper.estimatedCostUsd * PKR_PER_USD).toFixed(2);
                  return (
                    <tr key={paper.paperId} className="hover:bg-neutral-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums font-medium text-neutral-950 whitespace-nowrap">
                        {paper.rollNumber}
                      </td>
                      <td className="py-3 px-4 text-neutral-900">
                        <div>{student?.fullName || 'Unregistered'}</div>
                        <div className="text-xs text-neutral-500">{student?.className || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-neutral-700 whitespace-nowrap">
                        <span>{exam?.subjectName || paper.subjectId}</span>
                        <span className="mx-1.5 text-neutral-400">·</span>
                        <span className="font-mono text-xs text-neutral-500">
                          v{paper.criteriaVersionNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700 whitespace-nowrap">
                        {paper.omrMarks}/{paper.omrTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-600 whitespace-nowrap">
                        {paper.aiTotal}/{paper.maxMarks}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-neutral-950 whitespace-nowrap">
                        {paper.teacherTotal}/{paper.maxMarks}
                        {diff !== 0 && (
                          <span className="ml-1.5 text-xs font-normal text-neutral-500">
                            ({diff > 0 ? `+${diff}` : diff})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-neutral-600 whitespace-nowrap">
                        Rs {pkr}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {paper.flaggedCount > 0 || paper.status === 'needs_review' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Flagged ({paper.flaggedCount})</span>
                          </span>
                        ) : paper.status === 'finalized' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Finalized</span>
                          </span>
                        ) : (
                          <span className="text-xs text-neutral-600">Draft</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(paper)}
                          className="text-xs font-medium text-neutral-950 underline underline-offset-4 hover:text-neutral-600"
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
