import type { ClassSummary, GradedPaper, GroundingSource, PaperStatus, QuestionGrade } from '../types';

export const PKR_PER_USD = 278;

// Gemini Helium / Flash-class reference pricing (USD per 1M tokens)
const INPUT_USD_PER_1M = 0.15;
const OUTPUT_USD_PER_1M = 0.6;

/**
 * Rounds any numeric score strictly to 0.5 increments.
 * Per Teach Matric rule: "Marks go in steps of 0.5 only. If the working gives 2.25, make it 2.5."
 */
export function roundToHalf(value: number, maxMarks?: number): number {
  if (!Number.isFinite(value)) return 0;
  const clampedLow = Math.max(0, value);
  const rounded = Math.round(clampedLow * 2) / 2;
  if (typeof maxMarks === 'number' && Number.isFinite(maxMarks)) {
    const safeMax = Math.max(0, Math.round(maxMarks * 2) / 2);
    return Math.min(rounded, safeMax);
  }
  return rounded;
}

export interface RawAiQuestion {
  question_number?: string;
  section?: string;
  marks_given?: number;
  total_marks?: number;
  remark?: string;
  needs_review?: boolean;
  review_reason?: string;
  verified_outside_key?: boolean;
}

export function normalizeAiQuestions(
  rawList: RawAiQuestion[],
  pageIndex = 0,
  sources: GroundingSource[] = []
): QuestionGrade[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((raw, idx) => {
    const totalMarks = roundToHalf(Number(raw.total_marks ?? 0));
    const safeTotal = totalMarks > 0 ? totalMarks : 1;
    const aiMarks = roundToHalf(Number(raw.marks_given ?? 0), safeTotal);
    const section: 'B' | 'C' = raw.section?.toUpperCase() === 'C' ? 'C' : 'B';
    const qNum = (raw.question_number || `${section}-${idx + 1}`).trim().slice(0, 24);
    const remark = (raw.remark || 'Checked against answer key and subject criteria.').trim().slice(0, 600);
    const needsReview = Boolean(raw.needs_review);
    const reviewReason = raw.review_reason ? raw.review_reason.trim().slice(0, 240) : undefined;

    return {
      questionNumber: qNum,
      section,
      totalMarks: safeTotal,
      aiMarks,
      teacherMarks: aiMarks,
      aiRemark: remark,
      teacherRemark: remark,
      needsReview,
      reviewReason,
      verifiedOutsideKey: Boolean(raw.verified_outside_key),
      sources: raw.verified_outside_key && sources.length > 0 ? sources : undefined,
      pageIndex,
    };
  });
}

export interface PaperTotalsResult {
  omrMarks: number;
  omrTotal: number;
  aiSectionBCTotal: number;
  teacherSectionBCTotal: number;
  aiTotal: number;
  teacherTotal: number;
  maxMarks: number;
  flaggedCount: number;
  overrideCount: number;
  percentage: number;
  suggestedStatus: PaperStatus;
}

/**
 * Computes all paper totals strictly in code (never trusting AI arithmetic).
 */
export function computePaperTotals(
  omrMarks: number,
  omrTotal: number,
  questions: QuestionGrade[],
  examTotalMarks?: number
): PaperTotalsResult {
  const safeOmrMarks = Math.max(0, Math.min(omrTotal, Math.round(omrMarks)));
  let aiSectionBCTotal = 0;
  let teacherSectionBCTotal = 0;
  let questionMaxSum = 0;
  let flaggedCount = 0;
  let overrideCount = 0;

  for (const q of questions) {
    const qMax = roundToHalf(q.totalMarks);
    const ai = roundToHalf(q.aiMarks, qMax);
    const teacher = roundToHalf(q.teacherMarks, qMax);
    questionMaxSum += qMax;
    aiSectionBCTotal += ai;
    teacherSectionBCTotal += teacher;
    if (q.needsReview) flaggedCount += 1;
    if (ai !== teacher) overrideCount += 1;
  }

  aiSectionBCTotal = roundToHalf(aiSectionBCTotal);
  teacherSectionBCTotal = roundToHalf(teacherSectionBCTotal);

  const aiTotal = roundToHalf(safeOmrMarks + aiSectionBCTotal);
  const teacherTotal = roundToHalf(safeOmrMarks + teacherSectionBCTotal);
  const computedMax = roundToHalf(omrTotal + questionMaxSum);
  const maxMarks =
    typeof examTotalMarks === 'number' && examTotalMarks > 0
      ? examTotalMarks
      : Math.max(1, computedMax);

  const percentage = maxMarks > 0 ? Math.round((teacherTotal / maxMarks) * 1000) / 10 : 0;
  const suggestedStatus: PaperStatus = flaggedCount > 0 ? 'needs_review' : 'draft';

  return {
    omrMarks: safeOmrMarks,
    omrTotal,
    aiSectionBCTotal,
    teacherSectionBCTotal,
    aiTotal,
    teacherTotal,
    maxMarks,
    flaggedCount,
    overrideCount,
    percentage,
    suggestedStatus,
  };
}

export function estimateTokenCost(inputTokens: number, outputTokens: number): {
  usd: number;
  pkr: number;
} {
  const safeIn = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
  const safeOut = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
  const usd = (safeIn / 1_000_000) * INPUT_USD_PER_1M + (safeOut / 1_000_000) * OUTPUT_USD_PER_1M;
  const roundedUsd = Math.round(usd * 100000) / 100000;
  const roundedPkr = Math.round(roundedUsd * PKR_PER_USD * 100) / 100;
  return { usd: roundedUsd, pkr: roundedPkr };
}

export function computeClassSummary(papers: GradedPaper[], passThresholdPct = 40): ClassSummary {
  if (papers.length === 0) {
    return {
      paperCount: 0,
      average: 0,
      highest: 0,
      lowest: 0,
      passCount: 0,
      passRate: 0,
      flaggedPapers: 0,
      totalQuestions: 0,
      totalOverrides: 0,
      aiAgreementRate: 100,
      meanAbsDelta: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCostUsd: 0,
      totalCostPkr: 0,
    };
  }

  let sum = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  let passCount = 0;
  let flaggedPapers = 0;
  let totalQuestions = 0;
  let totalOverrides = 0;
  let absDeltaSum = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;

  for (const p of papers) {
    sum += p.teacherTotal;
    if (p.teacherTotal > highest) highest = p.teacherTotal;
    if (p.teacherTotal < lowest) lowest = p.teacherTotal;
    const pct = p.maxMarks > 0 ? (p.teacherTotal / p.maxMarks) * 100 : 0;
    if (pct >= passThresholdPct) passCount += 1;
    if (p.flaggedCount > 0 || p.status === 'needs_review') flaggedPapers += 1;
    totalQuestions += p.questions.length;
    totalOverrides += p.overrideCount;
    absDeltaSum += Math.abs(p.teacherTotal - p.aiTotal);
    totalInputTokens += p.inputTokens;
    totalOutputTokens += p.outputTokens;
    totalCostUsd += p.estimatedCostUsd;
  }

  const count = papers.length;
  const aiAgreementRate =
    totalQuestions > 0
      ? Math.round(((totalQuestions - totalOverrides) / totalQuestions) * 1000) / 10
      : 100;

  const roundedCostUsd = Math.round(totalCostUsd * 10000) / 10000;

  return {
    paperCount: count,
    average: Math.round((sum / count) * 10) / 10,
    highest,
    lowest,
    passCount,
    passRate: Math.round((passCount / count) * 1000) / 10,
    flaggedPapers,
    totalQuestions,
    totalOverrides,
    aiAgreementRate,
    meanAbsDelta: Math.round((absDeltaSum / count) * 100) / 100,
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd: roundedCostUsd,
    totalCostPkr: Math.round(roundedCostUsd * PKR_PER_USD * 100) / 100,
  };
}

export function sanitizeRollNumber(input: string): string {
  return input.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
}

/**
 * Privacy guard: strips any accidental student PII keys before calling server AI routes.
 */
export function buildSafeAiGradePayload(params: {
  rollNumber: string;
  subjectId: string;
  subjectName: string;
  criteriaText: string;
  criteriaVersionNumber: number;
  keyId: string;
  keyNotes: string;
  imageBase64: string;
  imageMimeType: string;
  useHighThinking: boolean;
}) {
  return {
    rollNumber: sanitizeRollNumber(params.rollNumber),
    subjectId: params.subjectId,
    subjectName: params.subjectName,
    criteriaText: params.criteriaText,
    criteriaVersionNumber: params.criteriaVersionNumber,
    keyId: params.keyId,
    keyNotes: params.keyNotes,
    imageBase64: params.imageBase64,
    imageMimeType: params.imageMimeType,
    useHighThinking: params.useHighThinking,
  };
}
