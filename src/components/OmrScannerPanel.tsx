import { useRef, useState } from 'react';
import { Camera, CheckCircle2, Download, ScanLine, Upload } from 'lucide-react';
import type { Exam, OmrOption } from '../types';
import {
  analyzeOmrPixels,
  getOmrGridGeometry,
  OMR_CHOICES,
  renderOmrSheetCanvas,
  scoreOmrResponses,
} from '../utils/omr';

interface OmrScannerPanelProps {
  exam: Exam;
  rollNumber: string;
  omrAnswers: OmrOption[];
  onChangeOmrAnswers: (next: OmrOption[]) => void;
}

export function OmrScannerPanel({
  exam,
  rollNumber,
  omrAnswers,
  onChangeOmrAnswers,
}: OmrScannerPanelProps) {
  const questionCount = exam.omrKey.length;
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [hasScannedImage, setHasScannedImage] = useState(false);

  const scored = scoreOmrResponses(omrAnswers, exam.omrKey);

  const drawScanOverlay = (
    sourceCanvas: HTMLCanvasElement,
    detected: OmrOption[],
    answerKey: string[]
  ) => {
    const dest = overlayCanvasRef.current;
    if (!dest) return;
    dest.width = sourceCanvas.width;
    dest.height = sourceCanvas.height;
    const ctx = dest.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(sourceCanvas, 0, 0);
    const geometry = getOmrGridGeometry(answerKey.length);

    for (const b of geometry) {
      const px = b.cx * dest.width;
      const py = b.cy * dest.height;
      const pr = b.r * dest.width;
      const marked = detected[b.questionIndex] || '';
      const correct = (answerKey[b.questionIndex] || '').toUpperCase();
      const optChar = OMR_CHOICES[b.optionIndex];

      if (marked === optChar) {
        ctx.beginPath();
        ctx.arc(px, py, pr + 4, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = marked === correct ? '#15803d' : '#dc2626';
        ctx.stroke();
      } else if (marked !== correct && optChar === correct) {
        ctx.beginPath();
        ctx.arc(px, py, pr + 3, 0, Math.PI * 2);
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#d97706';
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    setHasScannedImage(true);
  };

  const runOmrScanOnImage = (img: HTMLImageElement | HTMLCanvasElement) => {
    const work = document.createElement('canvas');
    work.width = 760;
    work.height = 980;
    const ctx = work.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, work.width, work.height);
    ctx.drawImage(img, 0, 0, work.width, work.height);

    const imageData = ctx.getImageData(0, 0, work.width, work.height);
    const results = analyzeOmrPixels(imageData.data, work.width, work.height, questionCount);
    const detected = results.map((r) => r.selected);

    onChangeOmrAnswers(detected);
    drawScanOverlay(work, detected, exam.omrKey);

    const nextScore = scoreOmrResponses(detected, exam.omrKey);
    setScanStatus(
      `Scanned ${questionCount} MCQs via Otsu pixel thresholding: ${nextScore.correctCount}/${nextScore.totalQuestions} correct (${nextScore.blankCount} blank, ${nextScore.multiCount} multi-mark).`
    );
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      runOmrScanOnImage(img);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleScanSampleSheet = () => {
    const sampleAnswers: OmrOption[] = exam.omrKey.map((correct, idx) => {
      if (idx === 3) return correct === 'A' ? 'B' : 'A';
      if (idx === 7) return '';
      return correct as OmrOption;
    });
    const sampleCanvas = document.createElement('canvas');
    renderOmrSheetCanvas(
      sampleCanvas,
      questionCount,
      sampleAnswers,
      rollNumber || 'MD-SAMPLE',
      exam.title
    );
    runOmrScanOnImage(sampleCanvas);
  };

  const handleDownloadBlankSheet = () => {
    const blankCanvas = document.createElement('canvas');
    renderOmrSheetCanvas(blankCanvas, questionCount, [], '', exam.title);
    const link = document.createElement('a');
    link.href = blankCanvas.toDataURL('image/png');
    link.download = `markdesk-omr-${exam.subjectId}-${questionCount}q.png`;
    link.click();
  };

  if (questionCount === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        This exam does not have Section A MCQs configured.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: OMR Sheet Scanner & Overlay Canvas */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-bold text-slate-950">Section A — OMR Bubble Scanner</h3>
            <p className="text-xs text-slate-500">
              Binary 1/0 checking via thresholded bubble fill analysis (no AI tokens used).
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadBlankSheet}
            className="h-9 px-3 rounded-lg text-xs font-medium border border-slate-300 text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Blank OMR Sheet</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="h-10 px-3.5 rounded-lg text-xs font-semibold bg-slate-950 text-white hover:bg-indigo-700 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload / Scan Bubble Sheet</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={handleScanSampleSheet}
            className="h-10 px-3.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Scan Sample OMR Sheet</span>
          </button>
        </div>

        {scanStatus && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{scanStatus}</span>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-center min-h-[300px]">
          <canvas
            ref={overlayCanvasRef}
            data-testid="omr-overlay-canvas"
            className={`max-w-full max-h-[500px] rounded border border-slate-200 bg-white ${
              hasScannedImage ? 'block' : 'hidden'
            }`}
          />
          {!hasScannedImage && (
            <div className="text-center space-y-2 py-8 px-4">
              <Upload className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-xs font-semibold text-slate-700">
                Upload a scanned MarkDesk bubble sheet or click &ldquo;Scan Sample OMR Sheet&rdquo;.
              </p>
              <p className="text-xs text-slate-500">
                Green ring = matches key · Red ring = wrong bubble · Dashed amber = correct option.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Right: Detected Responses & Manual Teacher Override Grid */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-950">MCQ Comparison Grid</h3>
            <p className="text-xs text-slate-500">
              Click any bubble to manually correct a smudged scan. Score adds automatically to paper total.
            </p>
          </div>
          <div className="text-right shrink-0 whitespace-nowrap">
            <div className="text-xl font-bold font-mono tabular-nums text-slate-950">
              {scored.correctCount} / {scored.totalQuestions}
            </div>
            <div className="text-[11px] text-slate-500">Section A Marks</div>
          </div>
        </div>

        <div className="divide-y divide-slate-200 max-h-[520px] overflow-y-auto">
          {scored.perQuestion.map((row, idx) => (
            <div
              key={row.questionIndex}
              className="py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 sm:gap-3">
                <span className="w-8 font-mono tabular-nums font-semibold text-slate-700">
                  Q{String(row.questionIndex).padStart(2, '0')}
                </span>
                <div className="flex items-center gap-1.5">
                  {OMR_CHOICES.map((opt) => {
                    const isSelected = row.marked === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        aria-label={`Q${row.questionIndex} mark ${opt}`}
                        aria-pressed={isSelected}
                        onClick={() => {
                          const next = [...omrAnswers];
                          while (next.length < questionCount) next.push('');
                          next[idx] = isSelected ? '' : opt;
                          onChangeOmrAnswers(next);
                        }}
                        className={`w-8 h-8 rounded-lg font-mono font-semibold border cursor-pointer ${
                          isSelected
                            ? row.mark === 1
                              ? 'bg-slate-950 border-slate-950 text-white'
                              : 'bg-red-700 border-red-700 text-white'
                            : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="text-slate-500">Key: {row.correct}</span>
                <span
                  className={`w-16 text-right font-semibold ${
                    row.status === 'correct'
                      ? 'text-emerald-700'
                      : row.status === 'blank' || row.status === 'multi'
                      ? 'text-amber-700'
                      : 'text-red-700'
                  }`}
                >
                  {row.status === 'multi' ? 'MULTI (0)' : row.status === 'blank' ? 'BLANK (0)' : `${row.mark} / 1`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
