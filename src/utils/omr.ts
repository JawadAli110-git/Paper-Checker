import type { OmrOption } from '../types';

export const OMR_CHOICES: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

export interface BubbleRowClassification {
  selected: OmrOption;
  fillRatios: [number, number, number, number];
  confidence: number;
  needsReview: boolean;
}

export interface OmrQuestionResult {
  questionIndex: number;
  marked: OmrOption;
  correct: string;
  mark: 0 | 1;
  status: 'correct' | 'wrong' | 'blank' | 'multi';
}

export interface OmrScoreResult {
  correctCount: number;
  totalQuestions: number;
  blankCount: number;
  multiCount: number;
  perQuestion: OmrQuestionResult[];
}

/**
 * Classifies one MCQ row's 4 bubble dark-pixel fill ratios into A/B/C/D, blank, or MULTI.
 */
export function classifyRowBubbles(
  fillRatios: [number, number, number, number],
  darkThreshold = 0.36,
  margin = 0.1
): BubbleRowClassification {
  const filledIndices: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (fillRatios[i] >= darkThreshold) {
      filledIndices.push(i);
    }
  }

  if (filledIndices.length === 0) {
    const maxFill = Math.max(...fillRatios);
    return {
      selected: '',
      fillRatios,
      confidence: Math.max(0, Math.min(1, 1 - maxFill)),
      needsReview: maxFill >= darkThreshold - 0.08,
    };
  }

  if (filledIndices.length > 1) {
    // Check if one bubble is dramatically darker than the rest (smudge vs genuine double-mark)
    const sorted = [...fillRatios]
      .map((val, idx) => ({ val, idx }))
      .sort((a, b) => b.val - a.val);

    if (sorted[0].val - sorted[1].val >= 0.28 && sorted[1].val < darkThreshold + 0.06) {
      return {
        selected: OMR_CHOICES[sorted[0].idx],
        fillRatios,
        confidence: Math.round((sorted[0].val - sorted[1].val) * 100) / 100,
        needsReview: true,
      };
    }

    return {
      selected: 'MULTI',
      fillRatios,
      confidence: 0.9,
      needsReview: true,
    };
  }

  const chosenIdx = filledIndices[0];
  const otherMax = Math.max(...fillRatios.filter((_, i) => i !== chosenIdx));
  const gap = fillRatios[chosenIdx] - otherMax;
  return {
    selected: OMR_CHOICES[chosenIdx],
    fillRatios,
    confidence: Math.max(0, Math.min(1, Math.round(gap * 100) / 100)),
    needsReview: gap < margin,
  };
}

/**
 * Compares detected OMR bubbles against the Section A answer key (binary 1 or 0 per MCQ).
 */
export function scoreOmrResponses(
  detected: OmrOption[],
  answerKey: string[]
): OmrScoreResult {
  let correctCount = 0;
  let blankCount = 0;
  let multiCount = 0;
  const perQuestion: OmrQuestionResult[] = [];

  for (let i = 0; i < answerKey.length; i++) {
    const correct = (answerKey[i] || '').toUpperCase();
    const marked = (detected[i] || '') as OmrOption;
    let mark: 0 | 1 = 0;
    let status: OmrQuestionResult['status'] = 'wrong';

    if (marked === '') {
      blankCount += 1;
      status = 'blank';
    } else if (marked === 'MULTI') {
      multiCount += 1;
      status = 'multi';
    } else if (marked === correct) {
      mark = 1;
      correctCount += 1;
      status = 'correct';
    } else {
      status = 'wrong';
    }

    perQuestion.push({
      questionIndex: i + 1,
      marked,
      correct,
      mark,
      status,
    });
  }

  return {
    correctCount,
    totalQuestions: answerKey.length,
    blankCount,
    multiCount,
    perQuestion,
  };
}

/**
 * Standardized Teach Matric Sindh Board OMR Sheet geometry (normalized 0..1 coordinates).
 * Designed for up to 20 MCQs in 1 column (<=15 MCQs) or 2 columns (16..20 MCQs).
 */
export interface OmrBubbleCoord {
  questionIndex: number;
  optionIndex: number;
  cx: number; // normalized 0..1
  cy: number; // normalized 0..1
  r: number;  // normalized radius relative to width
}

export function getOmrGridGeometry(questionCount: number): OmrBubbleCoord[] {
  const count = Math.max(1, Math.min(30, questionCount));
  const twoCol = count > 15;
  const rowsPerCol = twoCol ? Math.ceil(count / 2) : count;
  const coords: OmrBubbleCoord[] = [];

  const topStart = 0.22;
  const bottomEnd = 0.9;
  const rowStep = (bottomEnd - topStart) / Math.max(1, rowsPerCol);
  const radius = twoCol ? 0.017 : 0.022;

  for (let q = 0; q < count; q++) {
    const col = twoCol && q >= rowsPerCol ? 1 : 0;
    const rowInCol = col === 0 ? q : q - rowsPerCol;
    const cy = topStart + rowStep * (rowInCol + 0.5);

    const xStarts = twoCol
      ? col === 0
        ? [0.16, 0.24, 0.32, 0.4]
        : [0.64, 0.72, 0.8, 0.88]
      : [0.28, 0.44, 0.6, 0.76];

    for (let opt = 0; opt < 4; opt++) {
      coords.push({
        questionIndex: q,
        optionIndex: opt,
        cx: xStarts[opt],
        cy,
        r: radius,
      });
    }
  }
  return coords;
}

/**
 * Computes Otsu global grayscale threshold from RGBA image bytes.
 */
export function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[gray[i]]++;
  }
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 140;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return Math.max(85, Math.min(200, threshold));
}

/**
 * Pure Computer Vision OMR scanner operating on RGBA pixel buffers:
 * Grayscale -> Otsu binary threshold -> Circular ROI inner-fill ratio sampling -> Bubble classification.
 */
export function analyzeOmrPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  questionCount: number
): BubbleRowClassification[] {
  const pixelCount = width * height;
  const gray = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    gray[i] = Math.round(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
  }

  const threshold = computeOtsuThreshold(gray);
  const geometry = getOmrGridGeometry(questionCount);
  const rows: Array<[number, number, number, number]> = Array.from(
    { length: questionCount },
    () => [0, 0, 0, 0]
  );

  for (const b of geometry) {
    const px = Math.round(b.cx * width);
    const py = Math.round(b.cy * height);
    // Sample inner 72% radius so printed circular border ring is excluded from fill ratio
    const sampleR = Math.max(3, Math.round(b.r * width * 0.72));
    const rSq = sampleR * sampleR;

    let darkCount = 0;
    let totalInCircle = 0;

    const minY = Math.max(0, py - sampleR);
    const maxY = Math.min(height - 1, py + sampleR);
    const minX = Math.max(0, px - sampleR);
    const maxX = Math.min(width - 1, px + sampleR);

    for (let y = minY; y <= maxY; y++) {
      const dy = y - py;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - px;
        if (dx * dx + dy * dy <= rSq) {
          totalInCircle++;
          if (gray[y * width + x] < threshold) {
            darkCount++;
          }
        }
      }
    }

    rows[b.questionIndex][b.optionIndex] =
      totalInCircle > 0 ? Math.round((darkCount / totalInCircle) * 1000) / 1000 : 0;
  }

  return rows.map((ratios) => classifyRowBubbles(ratios));
}

/**
 * Generates a realistic high-contrast Sindh Board OMR bubble sheet PNG data URL in the browser.
 * Used both for downloading blank printable sheets and for testing the OMR scanner with filled sheets.
 */
export function renderOmrSheetCanvas(
  canvas: HTMLCanvasElement,
  questionCount: number,
  filledAnswers: OmrOption[],
  rollNumber: string,
  examTitle: string
): void {
  const width = 760;
  const height = 980;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Corner fiducial alignment markers
  ctx.fillStyle = '#0a0a0a';
  const m = 24;
  const ms = 20;
  ctx.fillRect(m, m, ms, ms);
  ctx.fillRect(width - m - ms, m, ms, ms);
  ctx.fillRect(m, height - m - ms, ms, ms);
  ctx.fillRect(width - m - ms, height - m - ms, ms, ms);

  // Header
  ctx.fillStyle = '#0a0a0a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('TEACH MATRIC — SECTION A OMR SHEET', 64, 62);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#404040';
  ctx.fillText(`EXAM: ${examTitle.slice(0, 48)}`, 64, 92);
  ctx.fillText(`ROLL NO: ${rollNumber || '________'}   |   QUESTIONS: ${questionCount}`, 64, 116);

  ctx.strokeStyle = '#d4d4d4';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(56, 138);
  ctx.lineTo(width - 56, 138);
  ctx.stroke();

  const geometry = getOmrGridGeometry(questionCount);
  const twoCol = questionCount > 15;
  const rowsPerCol = twoCol ? Math.ceil(questionCount / 2) : questionCount;

  // Column option headers
  ctx.fillStyle = '#52525b';
  ctx.font = 'bold 14px monospace';
  const headerSets = twoCol
    ? [
        [0.16, 0.24, 0.32, 0.4],
        [0.64, 0.72, 0.8, 0.88],
      ]
    : [[0.28, 0.44, 0.6, 0.76]];

  for (const xs of headerSets) {
    xs.forEach((nx, i) => {
      ctx.fillText(OMR_CHOICES[i], nx * width - 5, 182);
    });
  }

  // Row labels
  for (let q = 0; q < questionCount; q++) {
    const col = twoCol && q >= rowsPerCol ? 1 : 0;
    const firstBubble = geometry.find((g) => g.questionIndex === q && g.optionIndex === 0);
    if (!firstBubble) continue;
    const labelX = twoCol ? (col === 0 ? 0.08 * width : 0.55 * width) : 0.14 * width;
    ctx.fillStyle = '#0a0a0a';
    ctx.font = '600 15px monospace';
    ctx.fillText(`Q${String(q + 1).padStart(2, '0')}`, labelX, firstBubble.cy * height + 5);
  }

  // Bubbles
  for (const b of geometry) {
    const px = b.cx * width;
    const py = b.cy * height;
    const pr = b.r * width;
    const marked = filledAnswers[b.questionIndex] || '';
    const isMarked =
      marked === OMR_CHOICES[b.optionIndex] ||
      (marked === 'MULTI' && (b.optionIndex === 0 || b.optionIndex === 2));

    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (isMarked) {
      ctx.beginPath();
      ctx.arc(px, py, pr * 0.82, 0, Math.PI * 2);
      ctx.fillStyle = '#111111';
      ctx.fill();
    } else {
      ctx.fillStyle = '#a3a3a3';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(OMR_CHOICES[b.optionIndex], px, py + 1);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
  }
}
