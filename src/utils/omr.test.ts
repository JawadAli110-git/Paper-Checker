import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeOmrPixels, classifyRowBubbles, getOmrGridGeometry, scoreOmrResponses } from './omr';

test('classifyRowBubbles detects single mark, blank, and multi-mark rows', () => {
  const single = classifyRowBubbles([0.05, 0.78, 0.04, 0.06]);
  assert.equal(single.selected, 'B');
  assert.equal(single.needsReview, false);

  const blank = classifyRowBubbles([0.04, 0.06, 0.05, 0.03]);
  assert.equal(blank.selected, '');
  assert.equal(blank.needsReview, false);

  const multi = classifyRowBubbles([0.72, 0.04, 0.69, 0.03]);
  assert.equal(multi.selected, 'MULTI');
  assert.equal(multi.needsReview, true);
});

test('scoreOmrResponses awards binary 1 or 0 per MCQ against the key', () => {
  const result = scoreOmrResponses(['B', 'A', '', 'MULTI', 'C'], ['B', 'C', 'A', 'D', 'C']);
  assert.equal(result.correctCount, 2);
  assert.equal(result.totalQuestions, 5);
  assert.equal(result.blankCount, 1);
  assert.equal(result.multiCount, 1);
  assert.equal(result.perQuestion[0].mark, 1);
  assert.equal(result.perQuestion[1].mark, 0);
  assert.equal(result.perQuestion[2].status, 'blank');
  assert.equal(result.perQuestion[3].status, 'multi');
});

test('analyzeOmrPixels reads filled circles accurately from synthetic RGBA buffer', () => {
  const width = 400;
  const height = 500;
  const rgba = new Uint8ClampedArray(width * height * 4);
  // Fill pure white background
  rgba.fill(255);

  const questionCount = 4;
  const targetOptions = [0, 2, 1, 3]; // A, C, B, D
  const geometry = getOmrGridGeometry(questionCount);

  for (const b of geometry) {
    if (targetOptions[b.questionIndex] === b.optionIndex) {
      const cx = Math.round(b.cx * width);
      const cy = Math.round(b.cy * height);
      const r = Math.round(b.r * width * 0.85);
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) {
            const idx = (y * width + x) * 4;
            rgba[idx] = 15;
            rgba[idx + 1] = 15;
            rgba[idx + 2] = 15;
            rgba[idx + 3] = 255;
          }
        }
      }
    }
  }

  const classifications = analyzeOmrPixels(rgba, width, height, questionCount);
  assert.deepEqual(
    classifications.map((c) => c.selected),
    ['A', 'C', 'B', 'D']
  );
});
