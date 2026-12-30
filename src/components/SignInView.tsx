import { ArrowRight, CheckCircle2, FileText, ShieldCheck } from 'lucide-react';

interface SignInViewProps {
  onGoogleSignIn: () => Promise<void>;
  onEnterDemo: () => void;
  authLoading: boolean;
  authError: string | null;
}

export function SignInView({
  onGoogleSignIn,
  onEnterDemo,
  authLoading,
  authError,
}: SignInViewProps) {
  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          Teach Matric
        </span>
        <div className="flex items-center gap-6 text-sm text-neutral-600">
          <span className="hidden sm:inline whitespace-nowrap">Karachi, Pakistan</span>
          <button
            type="button"
            onClick={onEnterDemo}
            className="text-sm font-medium text-neutral-950 hover:underline whitespace-nowrap shrink-0"
          >
            Preview Demo
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-neutral-500">
              Sindh Board Matric Examination Workspace
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-neutral-950">
              Scan, check, and verify matric papers in half the time.
            </h1>
            <p className="text-base text-neutral-600 leading-relaxed max-w-xl">
              Upload your subject answer key once, enforce versioned Sindh Board marking criteria across all seven subjects, scan Section A OMR bubble sheets, and review AI-suggested marks for Sections B and C before saving.
            </p>

            <div className="pt-4 border-t border-neutral-200 space-y-3 text-sm text-neutral-700">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-neutral-900 shrink-0" aria-hidden="true" />
                <span>
                  Strict 0.5-mark steps with all paper totals calculated in code and AI original marks saved alongside teacher edits.
                </span>
              </div>
              <div className="flex items-start gap-3">
                <FileText className="w-4 h-4 mt-0.5 text-neutral-900 shrink-0" aria-hidden="true" />
                <span>
                  Admin-controlled marking criteria with immutable version history for Maths, English, Physics, Chemistry, Computer, Biology, and Pakistan Studies.
                </span>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 mt-0.5 text-neutral-900 shrink-0" aria-hidden="true" />
                <span>
                  Privacy-first checking: only roll numbers and scanned page images are sent to the server — student names remain inside your school roster.
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 border border-neutral-200 p-8 bg-neutral-50/40 space-y-6">
            <div>
              <h2 className="text-xl font-bold tracking-tight">Staff Sign In</h2>
              <p className="text-sm text-neutral-600 mt-1">
                Sign in with your Google account to save exams, criteria versions, and checked papers to Firestore.
              </p>
            </div>

            {authError && (
              <div
                role="alert"
                className="border border-red-200 bg-red-50/60 px-4 py-3 text-sm text-red-800"
              >
                {authError}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="w-full h-11 px-4 bg-neutral-950 text-white text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>{authLoading ? 'Signing in...' : 'Sign in with Google'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onEnterDemo}
                className="w-full h-11 px-4 bg-white border border-neutral-300 text-neutral-900 text-sm font-medium hover:bg-neutral-100 transition-colors whitespace-nowrap"
              >
                Explore Demo Workspace
              </button>
            </div>

            <p className="text-xs text-neutral-500 leading-relaxed">
              Demo Workspace loads sample Teach Matric Karachi exams, criteria history, OMR scanner, and checked papers locally without modifying your cloud database.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
