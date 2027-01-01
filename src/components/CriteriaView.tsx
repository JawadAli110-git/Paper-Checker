import { useEffect, useState } from 'react';
import { Check, History, Lock, RotateCcw, Save } from 'lucide-react';
import { SUBJECTS } from '../data/subjects';
import type { AuthUser, SubjectCriteria, SubjectId } from '../types';

interface CriteriaViewProps {
  user: AuthUser;
  criteriaMap: Partial<Record<SubjectId, SubjectCriteria>>;
  onSaveCriteria: (
    subjectId: SubjectId,
    subjectName: string,
    newText: string,
    changeNote: string
  ) => Promise<void>;
  onInitializeDefaults: () => Promise<void>;
}

export function CriteriaView({
  user,
  criteriaMap,
  onSaveCriteria,
  onInitializeDefaults,
}: CriteriaViewProps) {
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>('maths');
  const active = criteriaMap[selectedSubject];
  const subjectDef = SUBJECTS.find((s) => s.id === selectedSubject)!;

  const [draftText, setDraftText] = useState(active?.currentText || '');
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);

  useEffect(() => {
    setDraftText(criteriaMap[selectedSubject]?.currentText || '');
    setChangeNote('');
    setFeedback(null);
    setError(null);
    setExpandedVersionId(null);
  }, [selectedSubject, criteriaMap]);

  const isAdmin = user.role === 'admin';
  const missingAnyCriteria = SUBJECTS.some((s) => !criteriaMap[s.id]);
  const hasUnsavedChanges = draftText.trim() !== (active?.currentText || '').trim();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!isAdmin) return;
    if (draftText.trim().length < 10) {
      setError('Marking criteria text must be at least 10 characters.');
      return;
    }
    if (!changeNote.trim()) {
      setError('Please enter a short change note explaining this version update.');
      return;
    }
    setSaving(true);
    try {
      await onSaveCriteria(selectedSubject, subjectDef.name, draftText.trim(), changeNote.trim());
      setChangeNote('');
      setFeedback(`Saved as version v${(active?.currentVersionNumber || 0) + 1}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save marking criteria.');
    } finally {
      setSaving(false);
    }
  };

  const handleInitAll = async () => {
    setInitializing(true);
    setError(null);
    try {
      await onInitializeDefaults();
      setFeedback('Initialized Sindh Board marking criteria for all 7 subjects.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize criteria.');
    } finally {
      setInitializing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            Marking Criteria &amp; Versions
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Written once per subject and stored outside program code so every paper is checked with identical rules.
          </p>
        </div>

        {isAdmin && missingAnyCriteria && (
          <button
            type="button"
            onClick={handleInitAll}
            disabled={initializing}
            className="h-10 px-4 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {initializing ? 'Initializing...' : 'Initialize All 7 Sindh Board Criteria'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Subject Selector List */}
        <nav
          aria-label="Subjects"
          className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-x-auto lg:overflow-hidden flex lg:flex-col divide-x lg:divide-x-0 lg:divide-y divide-slate-200"
        >
          {SUBJECTS.map((subj) => {
            const crit = criteriaMap[subj.id];
            const isSelected = subj.id === selectedSubject;
            return (
              <button
                key={subj.id}
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => setSelectedSubject(subj.id)}
                className={`shrink-0 lg:shrink lg:w-full text-left px-4 py-3 lg:py-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-950 text-white'
                    : 'bg-white text-slate-900 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold whitespace-nowrap">{subj.name}</div>
                  <div
                    className={`text-xs font-mono mt-0.5 whitespace-nowrap ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {subj.shortCode} · {crit ? `v${crit.currentVersionNumber}` : 'Not set'}
                  </div>
                </div>
                {subj.supportsSearchVerification && (
                  <span
                    className={`hidden sm:inline text-[11px] font-medium whitespace-nowrap ${
                      isSelected ? 'text-indigo-300' : 'text-indigo-700'
                    }`}
                  >
                    Web verify
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Criteria Editor + Version History */}
        <div className="lg:col-span-9 space-y-8 min-w-0">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-950">{subjectDef.name}</h2>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {active
                    ? `Active version v${active.currentVersionNumber} · Updated by ${active.updatedByName} · ${new Date(active.updatedAt).toLocaleDateString()}`
                    : 'No marking criteria saved yet for this subject.'}
                </p>
              </div>
              {!isAdmin ? (
                <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Admin-only editing</span>
                </div>
              ) : hasUnsavedChanges ? (
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-medium text-amber-700">Unsaved edits</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftText(active?.currentText || '');
                      setChangeNote('');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Discard</span>
                  </button>
                </div>
              ) : null}
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {error}
              </div>
            )}

            {feedback && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{feedback}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="criteria-text-editor"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Official Subject Marking Rules (Sent Verbatim to AI)
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {draftText.length.toLocaleString()} / 15,000 chars
                  </span>
                </div>
                <textarea
                  id="criteria-text-editor"
                  rows={12}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  readOnly={!isAdmin}
                  placeholder={`Write the Sindh Board marking rules for ${subjectDef.name}...`}
                  className={`w-full p-4 rounded-xl text-sm leading-relaxed border border-slate-300 font-sans ${
                    isAdmin
                      ? 'bg-white text-slate-950 focus:border-indigo-600'
                      : 'bg-slate-50 text-slate-700 cursor-default'
                  }`}
                />
              </div>

              {isAdmin && (
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="criteria-change-note"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Version Change Note (Required for Audit Trail)
                    </label>
                    <input
                      id="criteria-change-note"
                      type="text"
                      value={changeNote}
                      onChange={(e) => setChangeNote(e.target.value)}
                      placeholder="e.g., Clarified 4-part numerical scaling for 6-mark Section C questions"
                      className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 focus:border-indigo-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="h-10 px-5 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {saving
                        ? 'Saving...'
                        : `Save as v${(active?.currentVersionNumber || 0) + 1}`}
                    </span>
                  </button>
                </div>
              )}
            </form>
          </div>

          {/* Version History Audit Trail */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-700" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-950">
                Version History ({active?.versions?.length || 0})
              </h3>
            </div>

            {!active || active.versions.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
                No saved versions yet for {subjectDef.name}.
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
                {active.versions.map((ver) => {
                  const isExpanded = expandedVersionId === ver.versionId;
                  const isCurrent = ver.versionNumber === active.currentVersionNumber;
                  return (
                    <div key={ver.versionId} className="p-4 space-y-2 hover:bg-slate-50/50 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                            <span className="font-mono tabular-nums">v{ver.versionNumber}</span>
                            {isCurrent && (
                              <span className="text-xs font-medium text-emerald-700">· Active</span>
                            )}
                          </div>
                          <div className="text-sm text-slate-700">{ver.changeNote}</div>
                          <div className="text-xs text-slate-500">
                            {ver.authorName} · {new Date(ver.createdAt).toLocaleString()}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedVersionId(isExpanded ? null : ver.versionId)
                            }
                            className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 whitespace-nowrap cursor-pointer"
                          >
                            {isExpanded ? 'Hide Text' : 'Inspect Text'}
                          </button>
                          {isAdmin && !isCurrent && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftText(ver.text);
                                setChangeNote(`Restored text from v${ver.versionNumber}`);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>Load into Editor</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <pre className="mt-2 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                          {ver.text}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
