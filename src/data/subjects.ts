import type { Exam, GradedPaper, Student, SubjectCriteria, SubjectDef, SubjectId } from '../types';

export const SUBJECTS: SubjectDef[] = [
  {
    id: 'maths',
    name: 'Mathematics',
    shortCode: 'MTH',
    supportsSearchVerification: false,
    defaultSectionAMarks: 15,
    defaultSectionBMarks: 30,
    defaultSectionCMarks: 30,
  },
  {
    id: 'english',
    name: 'English',
    shortCode: 'ENG',
    supportsSearchVerification: false,
    defaultSectionAMarks: 15,
    defaultSectionBMarks: 35,
    defaultSectionCMarks: 25,
  },
  {
    id: 'physics',
    name: 'Physics',
    shortCode: 'PHY',
    supportsSearchVerification: true,
    defaultSectionAMarks: 12,
    defaultSectionBMarks: 24,
    defaultSectionCMarks: 24,
  },
  {
    id: 'chemistry',
    name: 'Chemistry',
    shortCode: 'CHM',
    supportsSearchVerification: true,
    defaultSectionAMarks: 12,
    defaultSectionBMarks: 24,
    defaultSectionCMarks: 24,
  },
  {
    id: 'computer',
    name: 'Computer Studies',
    shortCode: 'CMP',
    supportsSearchVerification: false,
    defaultSectionAMarks: 12,
    defaultSectionBMarks: 24,
    defaultSectionCMarks: 24,
  },
  {
    id: 'biology',
    name: 'Biology',
    shortCode: 'BIO',
    supportsSearchVerification: false,
    defaultSectionAMarks: 12,
    defaultSectionBMarks: 24,
    defaultSectionCMarks: 24,
  },
  {
    id: 'pakistan-studies',
    name: 'Pakistan Studies',
    shortCode: 'PST',
    supportsSearchVerification: false,
    defaultSectionAMarks: 15,
    defaultSectionBMarks: 30,
    defaultSectionCMarks: 30,
  },
];

export const SUBJECT_MAP: Record<SubjectId, SubjectDef> = SUBJECTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SubjectId, SubjectDef>
);

/**
 * Initial Sindh Board marking criteria seed templates.
 * These are written into Firestore by Admin (versioned) and never hard-coded in the AI marking prompt.
 */
export const INITIAL_CRITERIA_TEMPLATES: Record<SubjectId, string> = {
  maths: `SINDH BOARD MATRIC — MATHEMATICS (SECTIONS B & C)
Apply these rules proportionally to the question's total marks (3, 4, 5, 6, 8, or 10 marks). Marks must be in 0.5 steps only (e.g., 2.25 becomes 2.5).
1. Full Method Correct, Final Answer Wrong: Deduct exactly 1 mark from the question total.
2. Wrong Method: Award 0 marks, regardless of whether the final answer happens to match the key.
3. Partly Right Method (only starting step / formula setup is correct and the rest is wrong): Award 1 mark.
4. Substantially Partial Method (roughly half the solution is correct): Award half marks (for a 10-mark question, roughly 4.5 to 5 marks).
5. Completely Correct Method and Final Answer: Award full marks.
6. Unclear Handwriting or Ambiguity: Do not guess — flag needs_review = true with a brief reason.`,

  english: `SINDH BOARD MATRIC — ENGLISH (SECTIONS B & C)
Marks must be in 0.5 steps only (e.g., 2.25 becomes 2.5).
1. Grammar (fill in the blanks, active/passive, do as directed, direct/indirect, punctuation): Strictly binary. If any part of the answer is wrong, award 0.
2. Two-Task Questions (e.g., name the tense AND rewrite the sentence): Split marks 50/50 — half for identifying/naming, half for producing the transformed sentence.
3. Theory / Short Literature Questions: If the core meaning is partly correct and only contains normal grammar slips, award full marks. If completely different from the key, award 0.
4. Comprehension: Strictly binary. Correct meaning gets full marks; wrong gets 0.
5. Section C Letter, Email, or Application: Evaluate both pattern (format) and matter (body content). For a 6-mark question, pattern carries 2 marks (scale proportionally for other totals, rounding to 0.5 steps). Even if both pattern and matter are fully correct, deduct 1 mark because full marks are never awarded (e.g., 9/10 or 5/6 is the maximum possible).
6. Essay: Mark on grammar and ideas. Must follow the 5-paragraph structure: 1 introduction, 3 body paragraphs, and 1 conclusion.`,

  physics: `SINDH BOARD MATRIC — PHYSICS (SECTIONS B & C)
Marks must be in 0.5 steps only.
1. Theory Questions (Content Scale): If the student covers ~80% or more of the key points with only minor grammar slips, award full marks. If ~50% of key points are right, award half marks. Scale proportionally below 50%.
2. Non-Key Scientific Statements: If a student writes a valid scientific explanation or alternative law not listed in the answer key, verify it via web search. If verified correct, award credit and note verification. If it cannot be verified, do not guess — set needs_review = true.
3. Numericals (Four Parts — Data, Formula, Solution, Result): Check step-by-step working, not just the final answer. For a 3-mark numerical:
   - Only Given Data correct: 1 / 3
   - Data + Correct Formula: 1.5 / 3
   - Data + Formula + Correct Substitution/Working + Final Result with unit: 3 / 3
   Scale proportionally for 4, 5, or 6 mark numericals in 0.5 increments.`,

  chemistry: `SINDH BOARD MATRIC — CHEMISTRY (SECTIONS B & C)
Marks must be in 0.5 steps only.
1. Theory & Balanced Equations (Content Scale): If the student writes ~80% of the key points (including balanced chemical equations where required), award full marks. If ~50% is correct, award half marks. Scale proportionally below that.
2. Non-Key Valid Chemical Facts: If the student gives a valid alternative reaction, IUPAC name, or explanation absent from the key, verify it via web search. If verified, award appropriate marks; if unverifiable, flag needs_review = true.
3. Numericals (Stoichiometry / Molarity / Gas Laws): Evaluate all 4 parts — Data, Formula, Solution, Result. For a 3-mark numerical: Data only = 1/3, Data + Formula = 1.5/3, Full working + Result = 3/3. Scale proportionally for other totals.`,

  computer: `SINDH BOARD MATRIC — COMPUTER STUDIES (SECTIONS B & C)
Marks must be in 0.5 steps only.
1. Theory Questions: Match against key points using the 80% scale. Matching ~80% of key points earns full marks (e.g., 4/4); ~50% earns half marks (2/4); scale proportionally below that.
2. Coding / Programming Questions (C / C++ / Flowcharts / Algorithms):
   - Do NOT deduct marks for minor silly syntax slips (e.g., one missing semicolon or slight capitalization typo).
   - Weighting is 50% logic and 50% syntax.
   - If the logic is sound but syntax is broken across the entire program, deduct half marks.
   - If both logic and syntax are wrong, award 0 marks.`,

  biology: `SINDH BOARD MATRIC — BIOLOGY (SECTIONS B & C)
Marks must be in 0.5 steps only.
1. Theory Questions: Apply the 80% content scale. Roughly 80% coverage of key biological concepts and terminology earns full marks; ~50% earns half marks; scale proportionally below 50%.
2. Labeled Diagrams: Award proportional credit for clear structural accuracy and key labels. If a student's handwriting or diagram labeling is illegible, flag needs_review = true.`,

  'pakistan-studies': `SINDH BOARD MATRIC — PAKISTAN STUDIES (SECTIONS B & C)
Marks must be in 0.5 steps only.
1. Theory Questions: Follow the exact same content-scale rule as Computer Studies. Matching ~80% of the key historical, geographical, or constitutional points earns full marks; ~50% earns half marks; scale proportionally below that.
2. Dates & Facts: Minor grammar mistakes do not lose marks if core historical facts match the key. Flag needs_review = true if handwriting is unclear.`,
};

const NOW_ISO = '2026-03-14T09:00:00.000Z';

export const DEMO_CRITERIA: Record<SubjectId, SubjectCriteria> = SUBJECTS.reduce((acc, s) => {
  const isMaths = s.id === 'maths';
  acc[s.id] = {
    subjectId: s.id,
    subjectName: s.name,
    currentVersionNumber: isMaths ? 2 : 1,
    currentVersionId: isMaths ? 'v2' : 'v1',
    currentText: INITIAL_CRITERIA_TEMPLATES[s.id],
    updatedByUid: 'demo-admin',
    updatedByName: 'Jawad Zaidi (Academics)',
    createdAt: '2026-02-10T08:00:00.000Z',
    updatedAt: NOW_ISO,
    versions: isMaths
      ? [
          {
            versionId: 'v2',
            subjectId: s.id,
            versionNumber: 2,
            text: INITIAL_CRITERIA_TEMPLATES[s.id],
            changeNote: 'Clarified proportional scaling for 10-mark Section C proofs (4.5-5 marks for half correct) and 0.5 rounding.',
            authorUid: 'demo-admin',
            authorName: 'Jawad Zaidi (Academics)',
            createdAt: NOW_ISO,
          },
          {
            versionId: 'v1',
            subjectId: s.id,
            versionNumber: 1,
            text: 'SINDH BOARD MATRIC — MATHEMATICS\n1. Method correct, wrong final answer: cut 1 mark.\n2. Wrong method: 0 marks.\n3. Starting step only: 1 mark.\n4. Everything right: full marks.',
            changeNote: 'Initial Sindh Board Maths rubric baseline.',
            authorUid: 'demo-admin',
            authorName: 'Jawad Zaidi (Academics)',
            createdAt: '2026-02-10T08:00:00.000Z',
          },
        ]
      : [
          {
            versionId: 'v1',
            subjectId: s.id,
            versionNumber: 1,
            text: INITIAL_CRITERIA_TEMPLATES[s.id],
            changeNote: `Initial Sindh Board ${s.name} rubric.`,
            authorUid: 'demo-admin',
            authorName: 'Jawad Zaidi (Academics)',
            createdAt: '2026-02-10T08:00:00.000Z',
          },
        ],
  };
  return acc;
}, {} as Record<SubjectId, SubjectCriteria>);

export const DEMO_EXAMS: Exam[] = [
  {
    examId: 'exam-maths-prelim-2026',
    title: 'Matric Prelim 2026 — Mathematics (Class X)',
    subjectId: 'maths',
    subjectName: 'Mathematics',
    term: 'Prelim 2026',
    totalMarks: 75,
    sectionAMarks: 15,
    sectionBMarks: 30,
    sectionCMarks: 30,
    keyId: 'demo-maths-key',
    keyFileName: 'SindhBoard_Maths_X_Prelim2026_Key.pdf',
    keyNotes:
      'Sec B (6 Qs x 5 marks = 30): Q1 Quadratic Formula, Q2 Matrices Inverse, Q3 Remainder Theorem, Q4 Partial Fractions, Q5 Standard Deviation, Q6 Trigonometric Identity. Sec C (3 Qs x 10 marks = 30): Q7 Theorem on Circle Chords, Q8 Cramer Rule 3x3, Q9 Algebraic Simplification & Verification.',
    omrKey: ['B', 'C', 'A', 'D', 'B', 'A', 'C', 'D', 'A', 'B', 'C', 'D', 'B', 'A', 'C'],
    criteriaVersionNumber: 2,
    criteriaVersionId: 'v2',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-10T08:00:00.000Z',
    updatedAt: '2026-03-12T10:00:00.000Z',
  },
  {
    examId: 'exam-physics-prelim-2026',
    title: 'Matric Prelim 2026 — Physics (Class X)',
    subjectId: 'physics',
    subjectName: 'Physics',
    term: 'Prelim 2026',
    totalMarks: 60,
    sectionAMarks: 12,
    sectionBMarks: 24,
    sectionCMarks: 24,
    keyId: 'demo-physics-key',
    keyFileName: 'SindhBoard_Physics_X_Prelim2026_Key.pdf',
    keyNotes:
      'Sec B (8 Qs x 3 marks = 24): Snell Law, Ohm Law numerical, Concave mirror ray diagram, Logic Gates. Sec C (4 Qs x 6 marks = 24): Simple Harmonic Motion derivation, Electromagnetic Induction, Transformer efficiency numerical.',
    omrKey: ['A', 'D', 'B', 'C', 'A', 'B', 'D', 'C', 'B', 'A', 'D', 'C'],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-11T08:00:00.000Z',
    updatedAt: '2026-03-12T10:00:00.000Z',
  },
  {
    examId: 'exam-english-prelim-2026',
    title: 'Matric Prelim 2026 — English (Class X)',
    subjectId: 'english',
    subjectName: 'English',
    term: 'Prelim 2026',
    totalMarks: 75,
    sectionAMarks: 15,
    sectionBMarks: 35,
    sectionCMarks: 25,
    keyId: 'demo-english-key',
    keyFileName: 'SindhBoard_English_X_Prelim2026_Key.pdf',
    keyNotes:
      'Sec B: Grammar Do as Directed (10 marks), Literature Short Qs (15 marks), Comprehension (10 marks). Sec C: Formal Letter to Editor (10 marks, max 9/10), 5-Paragraph Essay (15 marks).',
    omrKey: ['C', 'A', 'B', 'D', 'C', 'A', 'B', 'D', 'A', 'C', 'B', 'D', 'A', 'C', 'B'],
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-11T09:00:00.000Z',
    updatedAt: '2026-03-12T10:00:00.000Z',
  },
];

export const DEMO_STUDENTS: Student[] = [
  {
    studentId: 'stu-tm-1001',
    rollNumber: 'TM-1001',
    fullName: 'Ayaan Siddiqui',
    className: '10-A Science',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
  {
    studentId: 'stu-tm-1002',
    rollNumber: 'TM-1002',
    fullName: 'Hira Fatima',
    className: '10-A Science',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
  {
    studentId: 'stu-tm-1003',
    rollNumber: 'TM-1003',
    fullName: 'Bilal Ahmed Khan',
    className: '10-A Science',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
  {
    studentId: 'stu-tm-1004',
    rollNumber: 'TM-1004',
    fullName: 'Zainab Raza',
    className: '10-B Computer',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
  {
    studentId: 'stu-tm-1005',
    rollNumber: 'TM-1005',
    fullName: 'Hamza Tariq',
    className: '10-B Computer',
    createdByUid: 'demo-admin',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
];

export const DEMO_PAPERS: GradedPaper[] = [
  {
    paperId: 'paper-maths-tm1001',
    examId: 'exam-maths-prelim-2026',
    subjectId: 'maths',
    rollNumber: 'TM-1001',
    criteriaVersionNumber: 2,
    criteriaVersionId: 'v2',
    omrAnswers: ['B', 'C', 'A', 'D', 'B', 'A', 'C', 'D', 'A', 'B', 'C', 'B', 'B', 'A', 'C'],
    omrMarks: 14,
    omrTotal: 15,
    questions: [
      {
        questionNumber: 'B-1',
        section: 'B',
        totalMarks: 5,
        aiMarks: 5,
        teacherMarks: 5,
        aiRemark: 'Quadratic formula applied accurately; discriminant and both roots match key.',
        teacherRemark: 'Quadratic formula applied accurately; discriminant and both roots match key.',
        needsReview: false,
      },
      {
        questionNumber: 'B-2',
        section: 'B',
        totalMarks: 5,
        aiMarks: 4,
        teacherMarks: 4,
        aiRemark: 'Matrix adjoint and determinant method correct; arithmetic sign slip in final inverse entry (-1 mark per Maths rule).',
        teacherRemark: 'Matrix adjoint and determinant method correct; arithmetic sign slip in final inverse entry (-1 mark per Maths rule).',
        needsReview: false,
      },
      {
        questionNumber: 'B-3',
        section: 'B',
        totalMarks: 5,
        aiMarks: 2.5,
        teacherMarks: 2.5,
        aiRemark: 'Remainder theorem setup and polynomial substitution correct; algebraic expansion incomplete (~half marks).',
        teacherRemark: 'Remainder theorem setup and polynomial substitution correct; algebraic expansion incomplete (~half marks).',
        needsReview: false,
      },
      {
        questionNumber: 'C-1',
        section: 'C',
        totalMarks: 10,
        aiMarks: 9,
        teacherMarks: 10,
        aiRemark: 'Circle chord theorem proof and construction complete; final statement abbreviated.',
        teacherRemark: 'Complete theorem proof with valid congruence notation; full 10 marks awarded.',
        needsReview: false,
      },
      {
        questionNumber: 'C-2',
        section: 'C',
        totalMarks: 10,
        aiMarks: 5,
        teacherMarks: 5,
        aiRemark: 'Determinant D and Dx computed correctly; Dy and Dz setup missing. Awarded half marks.',
        teacherRemark: 'Determinant D and Dx computed correctly; Dy and Dz setup missing. Awarded half marks.',
        needsReview: false,
      },
    ],
    aiTotal: 39.5,
    teacherTotal: 40.5,
    maxMarks: 50,
    flaggedCount: 0,
    overrideCount: 1,
    status: 'finalized',
    inputTokens: 4820,
    outputTokens: 610,
    estimatedCostUsd: 0.00109,
    checkedByUid: 'demo-admin',
    checkedByName: 'Jawad Zaidi',
    createdAt: '2026-03-14T10:15:00.000Z',
    updatedAt: '2026-03-14T10:20:00.000Z',
  },
  {
    paperId: 'paper-maths-tm1002',
    examId: 'exam-maths-prelim-2026',
    subjectId: 'maths',
    rollNumber: 'TM-1002',
    criteriaVersionNumber: 2,
    criteriaVersionId: 'v2',
    omrAnswers: ['B', 'C', 'A', 'D', 'B', 'A', 'C', 'D', 'A', 'B', 'C', 'D', 'B', 'A', 'C'],
    omrMarks: 15,
    omrTotal: 15,
    questions: [
      {
        questionNumber: 'B-1',
        section: 'B',
        totalMarks: 5,
        aiMarks: 5,
        teacherMarks: 5,
        aiRemark: 'Complete method and exact final roots.',
        teacherRemark: 'Complete method and exact final roots.',
        needsReview: false,
      },
      {
        questionNumber: 'B-2',
        section: 'B',
        totalMarks: 5,
        aiMarks: 5,
        teacherMarks: 5,
        aiRemark: 'Correct determinant, cofactor transpose, and final inverse matrix.',
        teacherRemark: 'Correct determinant, cofactor transpose, and final inverse matrix.',
        needsReview: false,
      },
      {
        questionNumber: 'B-3',
        section: 'B',
        totalMarks: 5,
        aiMarks: 4,
        teacherMarks: 4,
        aiRemark: 'Correct method; final remainder simplified to 12 instead of 14 (-1 mark).',
        teacherRemark: 'Correct method; final remainder simplified to 12 instead of 14 (-1 mark).',
        needsReview: false,
      },
      {
        questionNumber: 'C-1',
        section: 'C',
        totalMarks: 10,
        aiMarks: 10,
        teacherMarks: 10,
        aiRemark: 'Full theorem proof with clear diagram, given, to prove, construction, and reasons.',
        teacherRemark: 'Full theorem proof with clear diagram, given, to prove, construction, and reasons.',
        needsReview: false,
      },
      {
        questionNumber: 'C-2',
        section: 'C',
        totalMarks: 10,
        aiMarks: 9,
        teacherMarks: 9,
        aiRemark: 'All 3x3 determinants computed properly; arithmetic slip on z = 3 instead of -3 (-1 mark).',
        teacherRemark: 'All 3x3 determinants computed properly; arithmetic slip on z = 3 instead of -3 (-1 mark).',
        needsReview: false,
      },
    ],
    aiTotal: 48,
    teacherTotal: 48,
    maxMarks: 50,
    flaggedCount: 0,
    overrideCount: 0,
    status: 'finalized',
    inputTokens: 5110,
    outputTokens: 640,
    estimatedCostUsd: 0.00115,
    checkedByUid: 'demo-admin',
    checkedByName: 'Jawad Zaidi',
    createdAt: '2026-03-14T10:30:00.000Z',
    updatedAt: '2026-03-14T10:34:00.000Z',
  },
  {
    paperId: 'paper-maths-tm1003',
    examId: 'exam-maths-prelim-2026',
    subjectId: 'maths',
    rollNumber: 'TM-1003',
    criteriaVersionNumber: 2,
    criteriaVersionId: 'v2',
    omrAnswers: ['B', 'A', 'A', 'D', '', 'A', 'C', 'B', 'A', 'B', 'C', 'D', 'B', 'C', 'C'],
    omrMarks: 11,
    omrTotal: 15,
    questions: [
      {
        questionNumber: 'B-1',
        section: 'B',
        totalMarks: 5,
        aiMarks: 1,
        teacherMarks: 1,
        aiRemark: 'Only initial formula written; substitution and solving steps incorrect (1 mark for starting step).',
        teacherRemark: 'Only initial formula written; substitution and solving steps incorrect (1 mark for starting step).',
        needsReview: false,
      },
      {
        questionNumber: 'B-2',
        section: 'B',
        totalMarks: 5,
        aiMarks: 0,
        teacherMarks: 0,
        aiRemark: 'Wrong method used for matrix inverse (inverted entries individually). 0 marks per Maths rule.',
        teacherRemark: 'Wrong method used for matrix inverse (inverted entries individually). 0 marks per Maths rule.',
        needsReview: false,
      },
      {
        questionNumber: 'B-3',
        section: 'B',
        totalMarks: 5,
        aiMarks: 2.5,
        teacherMarks: 2.5,
        aiRemark: 'Handwriting on lines 3-5 is smudged and crossed over; provisional half marks pending teacher check.',
        teacherRemark: 'Handwriting on lines 3-5 is smudged and crossed over; provisional half marks pending teacher check.',
        needsReview: true,
        reviewReason: 'Unclear overwritten handwriting in mid-solution lines 3-5.',
      },
      {
        questionNumber: 'C-1',
        section: 'C',
        totalMarks: 10,
        aiMarks: 4.5,
        teacherMarks: 4.5,
        aiRemark: 'Diagram and Given/To Prove correct; proof steps stop midway (~4.5 marks for partial proof).',
        teacherRemark: 'Diagram and Given/To Prove correct; proof steps stop midway (~4.5 marks for partial proof).',
        needsReview: false,
      },
      {
        questionNumber: 'C-2',
        section: 'C',
        totalMarks: 10,
        aiMarks: 1,
        teacherMarks: 1,
        aiRemark: 'Coefficient matrix written correctly, remainder of Cramer determinants not attempted.',
        teacherRemark: 'Coefficient matrix written correctly, remainder of Cramer determinants not attempted.',
        needsReview: false,
      },
    ],
    aiTotal: 20,
    teacherTotal: 20,
    maxMarks: 50,
    flaggedCount: 1,
    overrideCount: 0,
    status: 'needs_review',
    inputTokens: 4950,
    outputTokens: 690,
    estimatedCostUsd: 0.00116,
    checkedByUid: 'demo-admin',
    checkedByName: 'Jawad Zaidi',
    createdAt: '2026-03-14T11:02:00.000Z',
    updatedAt: '2026-03-14T11:02:00.000Z',
  },
  {
    paperId: 'paper-physics-tm1004',
    examId: 'exam-physics-prelim-2026',
    subjectId: 'physics',
    rollNumber: 'TM-1004',
    criteriaVersionNumber: 1,
    criteriaVersionId: 'v1',
    omrAnswers: ['A', 'D', 'B', 'C', 'A', 'B', 'D', 'C', 'B', 'A', 'D', 'B'],
    omrMarks: 11,
    omrTotal: 12,
    questions: [
      {
        questionNumber: 'B-1',
        section: 'B',
        totalMarks: 3,
        aiMarks: 3,
        teacherMarks: 3,
        aiRemark: 'Covered >85% of key Snell Law points; also cited Fermat least-time principle (verified correct via web search).',
        teacherRemark: 'Covered >85% of key Snell Law points; also cited Fermat least-time principle (verified correct via web search).',
        needsReview: false,
        verifiedOutsideKey: true,
        sources: [{ title: 'Snell Law & Fermat Principle — HyperPhysics', url: 'https://hyperphysics.phy-astr.gsu.edu' }],
      },
      {
        questionNumber: 'B-2',
        section: 'B',
        totalMarks: 3,
        aiMarks: 1.5,
        teacherMarks: 1.5,
        aiRemark: 'Numerical: Given Data and V=IR formula correct (1.5/3); unit conversion from mA to A missed in working.',
        teacherRemark: 'Numerical: Given Data and V=IR formula correct (1.5/3); unit conversion from mA to A missed in working.',
        needsReview: false,
      },
      {
        questionNumber: 'C-1',
        section: 'C',
        totalMarks: 6,
        aiMarks: 5.5,
        teacherMarks: 6,
        aiRemark: 'SHM derivation and restoring force F = -kx clear; final period formula neatly stated.',
        teacherRemark: 'All required derivation steps present; awarded full 6 marks.',
        needsReview: false,
      },
    ],
    aiTotal: 21,
    teacherTotal: 21.5,
    maxMarks: 24,
    flaggedCount: 0,
    overrideCount: 1,
    status: 'finalized',
    inputTokens: 4320,
    outputTokens: 590,
    estimatedCostUsd: 0.001,
    checkedByUid: 'demo-admin',
    checkedByName: 'Jawad Zaidi',
    createdAt: '2026-03-14T11:40:00.000Z',
    updatedAt: '2026-03-14T11:45:00.000Z',
  },
];
