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

  const activeExam = exams.find((e) => e.examId === selectedExamId) || null;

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
    downloadCsvFile(`teach-matric-${slug}.csv`, csv);
  };

  const handleExportPdf = () => {
    const targetExam = activeExam || exams[0];
    if (!targetExam) return;
    const summary = computeClassSummary(filteredPapers);
    exportExamResultsPdf(targetExam, filteredPapers, studentsByRoll, summary);
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-neutral-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
            Student Records &amp; Exports
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Match roll numbers to student names locally and export verified Sindh Board results to CSV or PDF.
          </p>
        </div>

        {filteredPapers.length > 0 && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-10 px-4 text-sm font-medium border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="h-10 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap"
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
          <div className="flex flex-wrap items-center gap-3">
            <label className="sr-only" htmlFor="records-exam-filter">
              Select Exam
            </label>
            <select
              id="records-exam-filter"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="h-9 px-3 text-sm border border-neutral-300 bg-white"
            >
              <option value="all">All Exams</option>
              {exams.map((ex) => (
                <option key={ex.examId} value={ex.examId}>
                  {ex.subjectName} — {ex.title}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search
                className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search roll number or student name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roll or name..."
                className="h-9 pl-9 pr-3 text-sm border border-neutral-300 bg-white w-56"
              />
            </div>
          </div>

          {/* Segmented Filter Control */}
          <div className="flex items-center gap-1 p-1 bg-neutral-100 border border-neutral-200">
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
                className={`px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-neutral-950 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="border border-neutral-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600">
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
            <tbody className="divide-y divide-neutral-200">
              {filteredPapers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-neutral-500">
                    No checked papers match the current filter.
                  </td>
                </tr>
              ) : (
                filteredPapers.map((paper) => {
                  const stu = studentsByRoll[paper.rollNumber];
                  const ex = exams.find((e) => e.examId === paper.examId);
                  return (
                    <tr key={paper.paperId} className="hover:bg-neutral-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums font-medium">
                        {paper.rollNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-neutral-950">{stu?.fullName || 'Unregistered'}</div>
                        <div className="text-xs text-neutral-500">{stu?.className || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-neutral-700">
                        {ex?.subjectName || paper.subjectId} ·{' '}
                        <span className="font-mono text-xs text-neutral-500">
                          v{paper.criteriaVersionNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {paper.omrMarks}/{paper.omrTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-600">
                        {paper.aiTotal}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {paper.teacherTotal}/{paper.maxMarks}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700">
                        {paper.overrideCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(paper)}
                          className="text-xs font-medium underline underline-offset-4 hover:text-neutral-600"
                        >
                          Open
                        </button>
                        {ex && (
                          <button
                            type="button"
                            onClick={() => exportStudentMarksheetPdf(ex, paper, stu)}
                            className="text-xs font-medium text-neutral-600 hover:text-neutral-950"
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
      <section className="space-y-4 pt-6 border-t border-neutral-200">
        <div>
          <h2 className="text-base font-bold text-neutral-950">
            School Student Roster ({students.length})
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Stored strictly in your private school database. Names are joined locally for reports and never sent to AI.
          </p>
        </div>

        <form onSubmit={handleAddStudentSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="stu-roll" className="block text-xs font-semibold text-neutral-700 mb-1">
              Roll Number
            </label>
            <input
              id="stu-roll"
              type="text"
              value={newRoll}
              onChange={(e) => setNewRoll(e.target.value)}
              placeholder="TM-1006"
              className="w-full h-10 px-3 text-sm font-mono border border-neutral-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="stu-name" className="block text-xs font-semibold text-neutral-700 mb-1">
              Student Full Name
            </label>
            <input
              id="stu-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Sanaullah Memon"
              className="w-full h-10 px-3 text-sm border border-neutral-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="stu-class" className="block text-xs font-semibold text-neutral-700 mb-1">
              Class / Section
            </label>
            <input
              id="stu-class"
              type="text"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
              placeholder="10-A Science"
              className="w-full h-10 px-3 text-sm border border-neutral-300 bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={adding}
            className="h-10 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{adding ? 'Adding...' : 'Add Student'}</span>
          </button>
        </form>

        {formError && (
          <div role="alert" className="border border-red-200 bg-red-50/60 px-4 py-2.5 text-xs text-red-800">
            {formError}
          </div>
        )}

        <div className="border border-neutral-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600">
                <th className="py-2.5 px-4">Roll Number</th>
                <th className="py-2.5 px-4">Full Name</th>
                <th className="py-2.5 px-4">Class / Section</th>
                <th className="py-2.5 px-4 text-right">Checked Papers</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {students.map((stu) => {
                const count = papers.filter((p) => p.rollNumber === stu.rollNumber).length;
                return (
                  <tr key={stu.studentId} className="hover:bg-neutral-50/60">
                    <td className="py-2.5 px-4 font-mono tabular-nums font-medium">
                      {stu.rollNumber}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-950">{stu.fullName}</td>
                    <td className="py-2.5 px-4 text-neutral-600">{stu.className}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{count}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete student ${stu.rollNumber}`}
                        onClick={() => onDeleteStudent(stu.studentId)}
                        className="p-1 text-neutral-400 hover:text-red-700"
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
