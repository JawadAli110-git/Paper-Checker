import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Search, Trash2 } from 'lucide-react';
import type { Exam, GradedPaper, Student } from '../types';
import { computeClassSummary } from '../utils/grading';
import {
  buildExamResultsCsv,
  downloadCsvFile,
  exportExamResultsPdf,
  exportStudentMarksheetPdf,
} from '../utils/export';

interface StudentsViewProps {
  exams: Exam[];
  papers: GradedPaper[];
  students: Student[];
  onAddStudent: (rollNumber: string, fullName: string, className: string) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  onOpenPaper: (paper: GradedPaper) => void;
}

export function StudentsView({
  exams,
  papers,
  students,
  onAddStudent,
  onDeleteStudent,
  onOpenPaper,
}: StudentsViewProps) {
  const [selectedExamId, setSelectedExamId] = useState(exams[0]?.examId || 'all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'flagged' | 'overrides' | 'finalized'>('all');

  const [newRoll, setNewRoll] = useState('');
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState('10-A Science');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const studentsByRoll = useMemo(() => {
    const map: Record<string, Student> = {};
    for (const s of students) map[s.rollNumber] = s;
    return map;
  }, [students]);

  const examsById = useMemo(() => {
    const map: Record<string, Exam> = {};
    for (const ex of exams) map[ex.examId] = ex;
    return map;
  }, [exams]);

  const paperCountByRoll = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of papers) {
      map[p.rollNumber] = (map[p.rollNumber] || 0) + 1;
    }
    return map;
  }, [papers]);

  const activeExam = selectedExamId !== 'all' ? examsById[selectedExamId] || null : null;

  const filteredPapers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return papers.filter((p) => {
      if (selectedExamId !== 'all' && p.examId !== selectedExamId) return false;
      if (statusFilter === 'flagged' && p.flaggedCount === 0 && p.status !== 'needs_review') return false;
      if (statusFilter === 'overrides' && p.overrideCount === 0) return false;
      if (statusFilter === 'finalized' && p.status !== 'finalized') return false;
      if (!q) return true;
      const stu = studentsByRoll[p.rollNumber];
      return (
        p.rollNumber.toLowerCase().includes(q) ||
        (stu?.fullName || '').toLowerCase().includes(q) ||
        (stu?.className || '').toLowerCase().includes(q)
      );
    });
  }, [papers, selectedExamId, statusFilter, search, studentsByRoll]);

  const handleAddStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanRoll = newRoll.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanRoll || !newName.trim() || !newClass.trim()) {
      setFormError('Roll Number, Student Name, and Class are all required.');
      return;
    }
    if (students.some((s) => s.rollNumber.toLowerCase() === cleanRoll.toLowerCase())) {
      setFormError(`Roll Number ${cleanRoll} already exists in the roster.`);
      return;
    }
    setAdding(true);
    try {
      await onAddStudent(cleanRoll, newName.trim(), newClass.trim());
      setNewRoll('');
      setNewName('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to add student.');
    } finally {
      setAdding(false);
    }
  };

  const handleExportCsv = () => {
    const targetExam = activeExam || exams[0];
    if (!targetExam) return;
    const csv = buildExamResultsCsv(targetExam, filteredPapers, studentsByRoll);
    const slug = targetExam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCsvFile(`markdesk-${slug}.csv`, csv);
  };

  const handleExportPdf = () => {
    const targetExam = activeExam || exams[0];
    if (!targetExam) return;
    const summary = computeClassSummary(filteredPapers);
    exportExamResultsPdf(targetExam, filteredPapers, studentsByRoll, summary);
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            Student Records &amp; Exports
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Match roll numbers to student names locally and export verified Sindh Board results to CSV or PDF.
          </p>
        </div>

        {filteredPapers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-10 px-4 rounded-lg text-sm font-medium border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="h-10 px-4 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export PDF</span>
            </button>
          </div>
        )}
      </div>

      {/* Results Ledger Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto min-w-0">
            <label className="sr-only" htmlFor="records-exam-filter">
              Select Exam
            </label>
            <select
              id="records-exam-filter"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-900 w-full sm:w-auto max-w-full min-w-0"
            >
              <option value="all">All Exams</option>
              {exams.map((ex) => (
                <option key={ex.examId} value={ex.examId}>
                  {ex.className ? `${ex.className} · ` : ''}{ex.subjectName} — {ex.title}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-56">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search roll number or student name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roll or name..."
                className="h-10 pl-9 pr-3 rounded-lg text-sm border border-slate-300 bg-white w-full text-slate-900"
              />
            </div>
          </div>

          {/* Segmented Filter Control */}
          <div className="max-w-full overflow-x-auto">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70">
            {(
              [
                ['all', 'All'],
                ['flagged', 'Flagged'],
                ['overrides', 'Edited'],
                ['finalized', 'Finalized'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === val
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {label}
              </button>
            ))}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Roll No</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4">Exam · Criteria</th>
                <th className="py-3 px-4 text-right">Sec A</th>
                <th className="py-3 px-4 text-right">AI Total</th>
                <th className="py-3 px-4 text-right">Final Total</th>
                <th className="py-3 px-4 text-right">Overrides</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredPapers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-500">
                    No checked papers match the current filter.
                  </td>
                </tr>
              ) : (
                filteredPapers.map((paper) => {
                  const stu = studentsByRoll[paper.rollNumber];
                  const ex = examsById[paper.examId];
                  return (
                    <tr key={paper.paperId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-950 whitespace-nowrap">
                        {paper.rollNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-950">{stu?.fullName || 'Unregistered'}</div>
                        <div className="text-xs text-slate-500">{stu?.className || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        <div>
                          {ex?.subjectName || paper.subjectId} ·{' '}
                          <span className="font-mono text-xs text-slate-500">
                            v{paper.criteriaVersionNumber}
                          </span>
                        </div>
                        {ex?.className && <div className="text-xs text-slate-500">{ex.className}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {paper.omrMarks}/{paper.omrTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {paper.aiTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-950">
                        {paper.teacherTotal}/{paper.maxMarks}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {paper.overrideCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(paper)}
                          className="h-8 px-2.5 rounded-md text-xs font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                        >
                          Open
                        </button>
                        {ex && (
                          <button
                            type="button"
                            onClick={() => exportStudentMarksheetPdf(ex, paper, stu)}
                            className="h-8 px-2.5 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
                          >
                            PDF
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Student Roster Management */}
      <section className="space-y-4 pt-6 border-t border-slate-200">
        <div>
          <h2 className="text-base font-bold text-slate-950">
            School Student Roster ({students.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Stored strictly in your private school database. Names are joined locally for reports and never sent to AI.
          </p>
        </div>

        <form
          onSubmit={handleAddStudentSubmit}
          className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label htmlFor="stu-roll" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Roll Number
            </label>
            <input
              id="stu-roll"
              type="text"
              value={newRoll}
              onChange={(e) => setNewRoll(e.target.value)}
              placeholder="TM-1006"
              className="w-full h-10 px-3 rounded-lg text-sm font-mono border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="stu-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Student Full Name
            </label>
            <input
              id="stu-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Sanaullah Memon"
              className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="stu-class" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Class / Section
            </label>
            <input
              id="stu-class"
              type="text"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
              placeholder="10-A Science"
              className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={adding}
            className="h-10 px-4 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{adding ? 'Adding...' : 'Add Student'}</span>
          </button>
        </form>

        {formError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
            {formError}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Roll Number</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Class / Section</th>
                <th className="py-3 px-4 text-right">Checked Papers</th>
                <th className="py-3 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {students.map((stu) => {
                const count = paperCountByRoll[stu.rollNumber] || 0;
                return (
                  <tr key={stu.studentId} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-950">
                      {stu.rollNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-950 font-medium">{stu.fullName}</td>
                    <td className="py-3 px-4 text-slate-600">{stu.className}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{count}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete student ${stu.rollNumber}`}
                        onClick={() => onDeleteStudent(stu.studentId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
