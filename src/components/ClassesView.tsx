import { useMemo, useState } from 'react';
import { FolderPlus, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '../data/subjects';
import type {
  AuthUser,
  CheckerAssignment,
  Exam,
  SchoolClass,
  StaffUserSummary,
  SubjectId,
} from '../types';
import { getOtherClassAssignmentsForUser } from '../utils/accessControl';

interface ClassesViewProps {
  user: AuthUser;
  classes: SchoolClass[];
  assignments: CheckerAssignment[];
  staffUsers: StaffUserSummary[];
  exams: Exam[];
  onCreateClass: (input: { name: string; description?: string }) => Promise<SchoolClass>;
  onDeleteClass: (classId: string) => Promise<void>;
  onAssignChecker: (input: {
    classId: string;
    subjectIds: SubjectId[];
    userEmail: string;
    userName?: string;
    userUid?: string;
  }) => Promise<void>;
  onRemoveAssignment: (assignmentId: string) => Promise<void>;
}

export function ClassesView({
  user,
  classes,
  assignments,
  staffUsers,
  exams,
  onCreateClass,
  onDeleteClass,
  onAssignChecker,
  onRemoveAssignment,
}: ClassesViewProps) {
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.classId || '');
  const [newClassName, setNewClassName] = useState('');
  const [newClassDesc, setNewClassDesc] = useState('');
  const [creatingClass, setCreatingClass] = useState(false);

  const [selectedUserEmail, setSelectedUserEmail] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState<SubjectId[]>(['maths']);
  const [assigning, setAssigning] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeClass = useMemo(
    () => classes.find((c) => c.classId === selectedClassId) || classes[0] || null,
    [classes, selectedClassId]
  );

  // Registered teacher accounts (Admins already have full access across all classes)
  const teacherUsers = useMemo(
    () => staffUsers.filter((s) => s.role !== 'admin'),
    [staffUsers]
  );

  const countsByClassId = useMemo(() => {
    const map = new Map<string, { checkers: number; exams: number }>();
    for (const c of classes) {
      map.set(c.classId, { checkers: 0, exams: 0 });
    }
    const uniqueCheckerEmails = new Map<string, Set<string>>();
    for (const a of assignments) {
      let set = uniqueCheckerEmails.get(a.classId);
      if (!set) {
        set = new Set();
        uniqueCheckerEmails.set(a.classId, set);
      }
      set.add(a.userEmail.toLowerCase());
    }
    for (const [cid, set] of uniqueCheckerEmails.entries()) {
      const entry = map.get(cid);
      if (entry) entry.checkers = set.size;
    }
    for (const e of exams) {
      const entry = map.get(e.classId);
      if (entry) entry.exams += 1;
    }
    return map;
  }, [classes, assignments, exams]);

  const assignmentsBySubject = useMemo(() => {
    const map = new Map<SubjectId, CheckerAssignment[]>();
    for (const s of SUBJECTS) map.set(s.id, []);
    if (!activeClass) return map;
    for (const a of assignments) {
      if (a.classId !== activeClass.classId) continue;
      const list = map.get(a.subjectId);
      if (list) list.push(a);
    }
    return map;
  }, [assignments, activeClass]);

  const assignedCountByEmail = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assignments) {
      const key = a.userEmail.toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [assignments]);

  if (user.role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-700">
        Only administrators can manage classes and checker assignments.
      </div>
    );
  }

  const toggleSubject = (subjectId: SubjectId) => {
    setSelectedSubjects((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = newClassName.trim();
    if (trimmed.length < 2) {
      setErrorMsg('Please enter a class name (for example: Class IX or Class X Matric).');
      return;
    }
    setCreatingClass(true);
    try {
      const created = await onCreateClass({
        name: trimmed,
        description: newClassDesc.trim() || undefined,
      });
      setSelectedClassId(created.classId);
      setNewClassName('');
      setNewClassDesc('');
      setStatusMsg(`Created class "${created.name}". Now assign checkers to subjects inside it.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create class.');
    } finally {
      setCreatingClass(false);
    }
  };

  const handleDeleteClass = async (schoolClass: SchoolClass) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onDeleteClass(schoolClass.classId);
      setStatusMsg(`Removed class "${schoolClass.name}".`);
      if (activeClass?.classId === schoolClass.classId) {
        const next = classes.find((c) => c.classId !== schoolClass.classId);
        setSelectedClassId(next?.classId || '');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete class.');
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass) return;
    setErrorMsg(null);
    setStatusMsg(null);

    const chosenEmail = (selectedUserEmail || manualEmail).trim().toLowerCase();
    if (!chosenEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(chosenEmail)) {
      setErrorMsg('Select a registered teacher or enter a valid email address.');
      return;
    }
    if (selectedSubjects.length === 0) {
      setErrorMsg('Choose at least one subject to assign.');
      return;
    }

    const matchedUser = teacherUsers.find((u) => u.email.toLowerCase() === chosenEmail);

    setAssigning(true);
    try {
      await onAssignChecker({
        classId: activeClass.classId,
        subjectIds: selectedSubjects,
        userEmail: chosenEmail,
        userName: matchedUser?.displayName || manualName.trim() || undefined,
        userUid: matchedUser?.uid,
      });
      const subjectNames = selectedSubjects.map((id) => SUBJECT_MAP[id]?.name || id).join(', ');
      setStatusMsg(
        `Assigned ${matchedUser?.displayName || chosenEmail} to ${activeClass.name} (${subjectNames}).`
      );
      setManualEmail('');
      setManualName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to assign checker.');
    } finally {
      setAssigning(false);
    }
  };

  const handleRemove = async (assignment: CheckerAssignment) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onRemoveAssignment(assignment.assignmentId);
      setStatusMsg(
        `Removed ${assignment.userName} from ${assignment.className} · ${SUBJECT_MAP[assignment.subjectId]?.name || assignment.subjectId}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove assignment.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            Classes &amp; Checkers
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Create classes and assign checkers per subject. Newly registered teachers have zero key access until assigned here, and a checker can be assigned across multiple classes and subjects.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-indigo-800 shrink-0">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>Admin Access Control</span>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Classes List + Create New Class */}
        <div className="lg:col-span-4 space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Classes ({classes.length})
              </h2>
              <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </div>

            <div className="divide-y divide-slate-200">
              {classes.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  No classes yet. Add your first class below (e.g., Class X Matric or Class IX Nine).
                </div>
              ) : (
                classes.map((cls) => {
                  const isSelected = activeClass?.classId === cls.classId;
                  const counts = countsByClassId.get(cls.classId) || { checkers: 0, exams: 0 };
                  return (
                    <div
                      key={cls.classId}
                      className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                        isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedClassId(cls.classId)}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <div
                          className={`text-sm font-semibold truncate ${
                            isSelected ? 'text-indigo-950' : 'text-slate-900'
                          }`}
                        >
                          {cls.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {counts.checkers} checker{counts.checkers === 1 ? '' : 's'} · {counts.exams}{' '}
                          exam{counts.exams === 1 ? '' : 's'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteClass(cls)}
                        aria-label={`Delete class ${cls.name}`}
                        title={
                          counts.exams > 0
                            ? 'Cannot delete while exams exist in this class'
                            : `Delete ${cls.name}`
                        }
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Add New Class Form */}
          <form
            onSubmit={handleCreateClass}
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-indigo-700" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-950">Create New Class</h2>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-class-name" className="block text-xs font-semibold text-slate-700">
                Class Name
              </label>
              <input
                id="new-class-name"
                type="text"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="e.g., Class XI (Pre-Engineering)"
                className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white focus:border-indigo-600"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-class-desc" className="block text-xs font-semibold text-slate-700">
                Note (Optional)
              </label>
              <input
                id="new-class-desc"
                type="text"
                value={newClassDesc}
                onChange={(e) => setNewClassDesc(e.target.value)}
                placeholder="e.g., Sindh Board SSC Part I"
                className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white focus:border-indigo-600"
              />
            </div>

            <button
              type="submit"
              disabled={creatingClass}
              className="w-full h-10 px-4 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {creatingClass ? 'Adding Class...' : 'Add Class'}
            </button>
          </form>
        </div>

        {/* Right Column: Assign Checker & Subject Breakdown for Active Class */}
        <div className="lg:col-span-8 space-y-5 min-w-0">
          {!activeClass ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Create or select a class on the left to manage its subject checkers.
            </div>
          ) : (
            <>
              {/* Quick Assign Checker Form */}
              <form
                onSubmit={handleAssignSubmit}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
                      <span>Assign Checker to {activeClass.name}</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pick a registered teacher (or enter their email) and check the subject(s) they are allowed to grade in {activeClass.name}.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="assign-registered-user"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Registered Teacher Account
                    </label>
                    <select
                      id="assign-registered-user"
                      value={selectedUserEmail}
                      onChange={(e) => {
                        setSelectedUserEmail(e.target.value);
                        if (e.target.value) setManualEmail('');
                      }}
                      className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-900"
                    >
                      <option value="">
                        {teacherUsers.length > 0
                          ? 'Select a registered teacher...'
                          : 'No registered teachers yet — enter email on right'}
                      </option>
                      {teacherUsers.map((stu) => {
                        const slotCount = assignedCountByEmail.get(stu.email.toLowerCase()) || 0;
                        return (
                          <option key={stu.email} value={stu.email}>
                            {stu.displayName} ({stu.email})
                            {slotCount === 0 ? ' — No access yet' : ` — ${slotCount} subject(s)`}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="assign-manual-email"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Or Enter Teacher Email Directly
                    </label>
                    <input
                      id="assign-manual-email"
                      type="email"
                      value={manualEmail}
                      onChange={(e) => {
                        setManualEmail(e.target.value);
                        if (e.target.value.trim()) setSelectedUserEmail('');
                      }}
                      placeholder="teacher@school.edu.pk"
                      className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white focus:border-indigo-600"
                    />
                  </div>
                </div>

                {manualEmail.trim() && !selectedUserEmail && (
                  <div className="space-y-1.5 max-w-sm">
                    <label
                      htmlFor="assign-manual-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Teacher Name (Optional)
                    </label>
                    <input
                      id="assign-manual-name"
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="e.g., Sir Kamran"
                      className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white focus:border-indigo-600"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Subjects in {activeClass.name}
                    </span>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setSelectedSubjects(SUBJECTS.map((s) => s.id))}
                        className="text-indigo-700 hover:underline font-medium cursor-pointer"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedSubjects([])}
                        className="text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {SUBJECTS.map((sub) => {
                      const checked = selectedSubjects.includes(sub.id);
                      return (
                        <label
                          key={sub.id}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
                            checked
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-950'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSubject(sub.id)}
                            className="accent-indigo-700 w-4 h-4 shrink-0"
                          />
                          <span className="truncate">{sub.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-500">
                    Checkers assigned here only see keys &amp; papers for these exact {activeClass.name} subjects.
                  </p>
                  <button
                    type="submit"
                    disabled={assigning}
                    className="h-10 px-5 rounded-lg text-sm font-semibold bg-slate-950 text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {assigning ? 'Assigning...' : 'Assign Checker'}
                  </button>
                </div>
              </form>

              {/* Subject-by-Subject Checkers Table/List */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-950">
                      {activeClass.name} — Subject Checkers
                    </h2>
                    {activeClass.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{activeClass.description}</p>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {assignments.filter((a) => a.classId === activeClass.classId).length} active assignment(s)
                  </span>
                </div>

                <div className="divide-y divide-slate-200">
                  {SUBJECTS.map((sub) => {
                    const list = assignmentsBySubject.get(sub.id) || [];
                    return (
                      <div
                        key={sub.id}
                        className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-start gap-3"
                      >
                        <div className="sm:w-44 shrink-0">
                          <div className="text-sm font-semibold text-slate-950">{sub.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {sub.shortCode} · {list.length} checker{list.length === 1 ? '' : 's'}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0 space-y-2">
                          {list.length === 0 ? (
                            <div className="text-xs text-slate-400 italic py-1">
                              No checker assigned yet (Admin only)
                            </div>
                          ) : (
                            list.map((assignment) => {
                              const otherSlots = getOtherClassAssignmentsForUser(
                                assignments,
                                { uid: assignment.userUid, email: assignment.userEmail },
                                activeClass.classId,
                                sub.id
                              );
                              return (
                                <div
                                  key={assignment.assignmentId}
                                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-900 truncate">
                                      {assignment.userName}{' '}
                                      <span className="font-normal text-slate-500">
                                        ({assignment.userEmail})
                                      </span>
                                    </div>
                                    {otherSlots.length > 0 && (
                                      <div className="text-[11px] text-indigo-700 mt-0.5 truncate">
                                        Also checks:{' '}
                                        {otherSlots
                                          .map(
                                            (o) =>
                                              `${o.className} · ${SUBJECT_MAP[o.subjectId]?.name || o.subjectId}`
                                          )
                                          .join(', ')}
                                      </div>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleRemove(assignment)}
                                    aria-label={`Remove ${assignment.userName} from ${activeClass.name} ${sub.name}`}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                                  >
                                    <X className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
