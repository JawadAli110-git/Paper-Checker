import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeAiGradePayload,
  computeClassSummary,
  computePaperTotals,
  estimateTokenCost,
  normalizeAiQuestions,
  roundToHalf,
} from './grading';
import { buildExamResultsCsv } from './export';
import { DEMO_EXAMS, DEMO_PAPERS, DEMO_STUDENTS } from '../data/subjects';

test('roundToHalf enforces 0.5 steps and rounds 2.25 up to 2.5', () => {
  assert.equal(roundToHalf(2.25), 2.5);
  assert.equal(roundToHalf(2.75), 3);
  assert.equal(roundToHalf(0.25), 0.5);
  assert.equal(roundToHalf(2.2), 2);
  assert.equal(roundToHalf(-1), 0);
  assert.equal(roundToHalf(12, 10), 10);
});

test('normalizeAiQuestions rounds AI scores and copies into teacher defaults', () => {
  const qs = normalizeAiQuestions([
    {
      question_number: 'B-1',
      section: 'B',
      marks_given: 2.25,
      total_marks: 5,
      remark: 'Partial method',
      needs_review: true,
      review_reason: 'Smudged line 3',
    },
  ]);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].aiMarks, 2.5);
  assert.equal(qs[0].teacherMarks, 2.5);
  assert.equal(qs[0].needsReview, true);
  assert.equal(qs[0].reviewReason, 'Smudged line 3');
});

test('computePaperTotals adds OMR and Section B/C marks strictly in code and tracks overrides', () => {
  const totals = computePaperTotals(
    14,
    15,
    [
      {
        questionNumber: 'B-1',
        section: 'B',
        totalMarks: 5,
        aiMarks: 4,
        teacherMarks: 4.5,
        aiRemark: 'Slip',
        teacherRemark: 'Adjusted',
        needsReview: false,
      },
      {
        questionNumber: 'C-1',
        section: 'C',
        totalMarks: 10,
        aiMarks: 8,
        teacherMarks: 8,
        aiRemark: 'Good',
        teacherRemark: 'Good',
        needsReview: true,
      },
    ],
    30
  );
  assert.equal(totals.aiTotal, 26);
  assert.equal(totals.teacherTotal, 26.5);
  assert.equal(totals.overrideCount, 1);
  assert.equal(totals.flaggedCount, 1);
  assert.equal(totals.suggestedStatus, 'needs_review');
});

test('estimateTokenCost returns positive USD and PKR values', () => {
  const cost = estimateTokenCost(10_000, 2_000);
  assert.equal(cost.usd, 0.0027);
  assert.ok(cost.pkr > 0.7 && cost.pkr < 0.8);
});

test('computeClassSummary computes average, highest, lowest, flagged count, and AI agreement', () => {
  const mathsPapers = DEMO_PAPERS.filter((p) => p.examId === 'exam-maths-prelim-2026');
  const summary = computeClassSummary(mathsPapers);
  assert.equal(summary.paperCount, 3);
  assert.equal(summary.highest, 48);
  assert.equal(summary.lowest, 20);
  assert.equal(summary.flaggedPapers, 1);
  assert.equal(summary.totalOverrides, 1);
  assert.ok(summary.average > 35 && summary.average < 37);
});

test('buildSafeAiGradePayload excludes student names and sanitizes roll numbers', () => {
  const payload = buildSafeAiGradePayload({
    rollNumber: 'TM-1001 !@#',
    subjectId: 'maths',
    subjectName: 'Mathematics',
    criteriaText: 'Test rubric',
    criteriaVersionNumber: 2,
    keyId: 'key-1',
    keyNotes: '',
    imageBase64: 'abc',
    imageMimeType: 'image/jpeg',
    useHighThinking: true,
  });
  assert.equal(payload.rollNumber, 'TM-1001');
  assert.equal('studentName' in payload, false);
  assert.equal('fullName' in payload, false);
});

test('buildExamResultsCsv escapes values and includes AI original vs Teacher final columns', () => {
  const exam = DEMO_EXAMS[0];
  const papers = DEMO_PAPERS.filter((p) => p.examId === exam.examId);
  const studentsByRoll = Object.fromEntries(DEMO_STUDENTS.map((s) => [s.rollNumber, s]));
  const csv = buildExamResultsCsv(exam, papers, studentsByRoll);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, papers.length + 1);
  assert.match(lines[0], /AI Original Total,Teacher Final Total/);
  assert.match(lines[1], /TM-1001,Ayaan Siddiqui/);
});
