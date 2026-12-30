import { useRef, useState } from 'react';
import { ArrowRight, Check, Eye, FileText, Plus, Upload, X } from 'lucide-react';
import { SUBJECTS } from '../data/subjects';
import { OMR_CHOICES } from '../utils/omr';
import type { Exam, GradedPaper, SubjectCriteria, SubjectId } from '../types';

interface ExamsViewProps {
  exams: Exam[];
  papers: GradedPaper[];
  criteriaMap: Partial<Record<SubjectId, SubjectCriteria>>;
  onUploadPdfKey: (file: File) => Promise<{ keyId: string; fileName: string }>;
  onFetchPdfKey: (keyId: string) => Promise<string>;
  onCreateExam: (
    examInput: Omit<Exam, 'examId' | 'createdByUid' | 'createdAt' | 'updatedAt'>
  ) => Promise<Exam>;
  onOpenExamForChecking: (examId: string) => void;
}

export function ExamsView({
  exams,
  papers,
  criteriaMap,
  onUploadPdfKey,
  onFetchPdfKey,
  onCreateExam,
  onOpenExamForChecking,
}: ExamsViewProps) {
  const [subjectId, setSubjectId] = useState<SubjectId>('maths');
  const subjectDef = SUBJECTS.find((s) => s.id === subjectId)!;

  const [title, setTitle] = useState('');
  const [term, setTerm] = useState('Annual 2026');
  const [sectionAMarks, setSectionAMarks] = useState(subjectDef.defaultSectionAMarks);
  const [sectionBMarks, setSectionBMarks] = useState(subjectDef.defaultSectionBMarks);
  const [sectionCMarks, setSectionCMarks] = useState(subjectDef.defaultSectionCMarks);
  const [keyNotes, setKeyNotes] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [omrKey, setOmrKey] = useState<string[]>(
    Array.from({ length: subjectDef.defaultSectionAMarks }, (_, i) => OMR_CHOICES[i % 4])
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<{ title: string; url: string } | null>(null);
  const [loadingKeyId, setLoadingKeyId] = useState<string | null>(null);

  const handleSubjectChange = (nextId: SubjectId) => {
    setSubjectId(nextId);
    const def = SUBJECTS.find((s) => s.id === nextId)!;
    setSectionAMarks(def.defaultSectionAMarks);
    setSectionBMarks(def.defaultSectionBMarks);
    setSectionCMarks(def.defaultSectionCMarks);
    setOmrKey(Array.from({ length: def.defaultSectionAMarks }, (_, i) => OMR_CHOICES[i % 4]));
  };

  const handleSectionACountChange = (nextCount: number) => {
    const clamped = Math.max(0, Math.min(30, Math.round(nextCount || 0)));
    setSectionAMarks(clamped);
    setOmrKey((prev) => {
      const next = [...prev];
      while (next.length < clamped) next.push('A');
      return next.slice(0, clamped);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (title.trim().length < 2) {
      setError('Please enter an exam title (at least 2 characters).');
      return;
    }

    const totalMarks = sectionAMarks + sectionBMarks + sectionCMarks;
    if (totalMarks <= 0) {
      setError('Total marks must be greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      let keyId = '';
      let keyFileName = '';

      if (pdfFile) {
        const uploaded = await onUploadPdfKey(pdfFile);
        keyId = uploaded.keyId;
        keyFileName = uploaded.fileName;
      }

      const activeCrit = criteriaMap[subjectId];
      const created = await onCreateExam({
        title: title.trim(),
        subjectId,
        subjectName: subjectDef.name,
        term: term.trim() || '2026',
        totalMarks,
        sectionAMarks,
        sectionBMarks,
        sectionCMarks,
        keyId,
        keyFileName: keyFileName || 'Manual Notes Only',
        keyNotes: keyNotes.trim(),
        omrKey,
        criteriaVersionNumber: activeCrit?.currentVersionNumber || 1,
        criteriaVersionId: activeCrit?.currentVersionId || 'v1',
      });

      setTitle('');
      setKeyNotes('');
      setPdfFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccess(`Saved "${created.title}" with active criteria v${created.criteriaVersionNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exam.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewPdfKey = async (exam: Exam) => {
    if (!exam.keyId) return;
    setError(null);
    setLoadingKeyId(exam.examId);
    try {
      const url = await onFetchPdfKey(exam.keyId);
      setPreviewKey({ title: exam.keyFileName, url });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch PDF key.');
    } finally {
      setLoadingKeyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-neutral-200">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Exams & Answer Keys</h1>
        <p className="text-sm text-neutral-600 mt-1">
          Pick a subject, upload the official PDF answer key, and configure the Section A OMR MCQ key.
        </p>
      </div>

      {/* Create New Exam Form */}
      <form onSubmit={handleSubmit} className="border border-neutral-200 p-6 space-y-6">
        <div className="flex items-center gap-2 pb-3 border-b border-neutral-200">
          <Plus className="w-4 h-4 text-neutral-900" aria-hidden="true" />
          <h2 className="text-base font-bold text-neutral-950">Create Exam & Upload Key</h2>
        </div>

        {error && (
          <div role="alert" className="border border-red-200 bg-red-50/60 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}
        {success && (
          <div className="border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="exam-subject" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Subject
            </label>
            <select
              id="exam-subject"
              value={subjectId}
              onChange={(e) => handleSubjectChange(e.target.value as SubjectId)}
              className="w-full h-10 px-3 text-sm border border-neutral-300 bg-white text-neutral-950"
            >
              {SUBJECTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (Criteria v{criteriaMap[s.id]?.currentVersionNumber || 1})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="exam-title" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Exam Title
            </label>
            <input
              id="exam-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Matric Final Mock 2026 — Maths"
              className="w-full h-10 px-3 text-sm border border-neutral-300 bg-white text-neutral-950"
            />
          </div>

          <div>
            <label htmlFor="exam-term" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Term / Session
            </label>
            <input
              id="exam-term"
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="e.g., Prelim 2026"
              className="w-full h-10 px-3 text-sm border border-neutral-300 bg-white text-neutral-950"
            />
          </div>
        </div>

        {/* Marks Distribution */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <label htmlFor="exam-sec-a" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Section A (OMR MCQs)
            </label>
            <input
              id="exam-sec-a"
              type="number"
              min={0}
              max={30}
              value={sectionAMarks}
              onChange={(e) => handleSectionACountChange(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-neutral-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="exam-sec-b" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Section B (Short Qs)
            </label>
            <input
              id="exam-sec-b"
              type="number"
              min={0}
              max={100}
              value={sectionBMarks}
              onChange={(e) => setSectionBMarks(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-neutral-300 bg-white"
            />
          </div>
          <div>
            <label htmlFor="exam-sec-c" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Section C (Long Qs)
            </label>
            <input
              id="exam-sec-c"
              type="number"
              min={0}
              max={100}
              value={sectionCMarks}
              onChange={(e) => setSectionCMarks(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-neutral-300 bg-white"
            />
          </div>
          <div>
            <div className="block text-xs font-semibold text-neutral-700 mb-1.5">Total Marks</div>
            <div className="h-10 px-3 flex items-center text-sm font-mono font-bold tabular-nums bg-neutral-50 border border-neutral-200">
              {sectionAMarks + sectionBMarks + sectionCMarks}
            </div>
          </div>
        </div>

        {/* PDF Answer Key Upload + Key Notes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="exam-pdf-key" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Answer Key PDF (Sent to AI with Student Pages)
            </label>
            <label
              htmlFor="exam-pdf-key"
              className="flex items-center justify-between gap-3 h-24 px-4 border border-dashed border-neutral-400 bg-neutral-50/40 hover:bg-neutral-50 cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Upload className="w-4 h-4 text-neutral-700 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-neutral-900 truncate">
                    {pdfFile ? pdfFile.name : 'Choose PDF answer key'}
                  </div>
                  <div className="text-xs text-neutral-500">
                    {pdfFile
                      ? `${(pdfFile.size / 1024).toFixed(1)} KB · Ready to save`
                      : 'PDF up to 15 MB · Saved securely on server'}
                  </div>
                </div>
              </div>
              <span className="text-xs font-medium text-neutral-900 underline shrink-0">Browse</span>
            </label>
            <input
              ref={fileInputRef}
              id="exam-pdf-key"
              type="file"
              accept="application/pdf"
              onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
              className="sr-only"
            />
          </div>

          <div>
            <label htmlFor="exam-key-notes" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              Answer Key Notes / Question Marks Breakdown (Optional)
            </label>
            <textarea
              id="exam-key-notes"
              rows={3}
              value={keyNotes}
              onChange={(e) => setKeyNotes(e.target.value)}
              placeholder="e.g., Sec B: 6 Qs x 5 marks. Sec C: 3 Qs x 10 marks. Include any special marking instructions for this paper."
              className="w-full h-24 p-3 text-sm border border-neutral-300 bg-white text-neutral-950 resize-none"
            />
          </div>
        </div>

        {/* Section A OMR Answer Key Grid */}
        {sectionAMarks > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-700">
                Section A OMR Answer Key ({sectionAMarks} MCQs · Binary 1/0)
              </span>
              <span className="text-xs text-neutral-500">Click correct bubble per question</span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-2">
              {omrKey.map((ans, idx) => (
                <div
                  key={idx}
                  className="border border-neutral-200 px-2.5 py-2 flex items-center justify-between gap-1.5"
                >
                  <span className="text-xs font-mono tabular-nums text-neutral-500">
                    Q{idx + 1}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {OMR_CHOICES.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        aria-label={`MCQ ${idx + 1} answer ${opt}`}
                        onClick={() =>
                          setOmrKey((prev) => prev.map((v, i) => (i === idx ? opt : v)))
                        }
                        className={`w-5 h-5 text-[11px] font-mono font-semibold transition-colors ${
                          ans === opt
                            ? 'bg-neutral-950 text-white'
                            : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="h-10 px-5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {submitting ? 'Saving Exam...' : 'Save Exam & Answer Key'}
          </button>
        </div>
      </form>

      {/* Saved Exams Table */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-neutral-950">Saved Exams ({exams.length})</h2>
        {exams.length === 0 ? (
          <div className="border border-neutral-200 p-8 text-center text-sm text-neutral-500">
            No exams created yet. Use the form above to upload your first subject answer key.
          </div>
        ) : (
          <div className="border border-neutral-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold text-neutral-600">
                  <th className="py-3 px-4">Exam Title</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Answer Key PDF</th>
                  <th className="py-3 px-4 text-right">Marks (A/B/C)</th>
                  <th className="py-3 px-4 text-right">Checked</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {exams.map((exam) => {
                  const checkedCount = papers.filter((p) => p.examId === exam.examId).length;
                  return (
                    <tr key={exam.examId} className="hover:bg-neutral-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-neutral-950">{exam.title}</div>
                        <div className="text-xs text-neutral-500">
                          {exam.term} · Criteria v{exam.criteriaVersionNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-neutral-800 whitespace-nowrap">
                        {exam.subjectName}
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-600">
                        <div className="flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[180px]">{exam.keyFileName}</span>
                          {exam.keyId && (
                            <button
                              type="button"
                              disabled={loadingKeyId === exam.examId}
                              onClick={() => handleViewPdfKey(exam)}
                              className="inline-flex items-center gap-1 text-neutral-900 underline underline-offset-2 hover:text-neutral-600 whitespace-nowrap shrink-0"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              <span>{loadingKeyId === exam.examId ? 'Loading...' : 'View'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-neutral-700 whitespace-nowrap">
                        {exam.sectionAMarks} / {exam.sectionBMarks} / {exam.sectionCMarks} ={' '}
                        <span className="font-semibold text-neutral-950">{exam.totalMarks}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-900">
                        {checkedCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenExamForChecking(exam.examId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-neutral-950 underline underline-offset-4 hover:text-neutral-600"
                        >
                          <span>Check Papers</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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

      {previewKey && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Answer key preview: ${previewKey.title}`}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-neutral-300 w-full max-w-4xl h-[85vh] flex flex-col">
            <div className="h-12 px-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-neutral-950 truncate">
                {previewKey.title}
              </span>
              <button
                type="button"
                aria-label="Close PDF preview"
                onClick={() => setPreviewKey(null)}
                className="p-1.5 text-neutral-600 hover:text-neutral-950"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <iframe
              src={previewKey.url}
              title={previewKey.title}
              className="flex-1 w-full bg-neutral-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}
