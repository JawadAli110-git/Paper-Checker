import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  getPasswordStrength,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
  normalizeEmail,
  sanitizeOtpInput,
  validateOtpCode,
  validatePasswordPair,
  validateRegistrationInput,
  validateResetEmailInput,
  validateSignInInput,
} from '../utils/authValidation';

type AuthMode = 'signin' | 'register' | 'forgot';

interface SignInViewProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onSendRegisterOtp: (
    fullName: string,
    email: string,
    password: string,
    confirmPassword: string
  ) => Promise<boolean>;
  onVerifyRegisterOtp: (email: string, code: string) => Promise<boolean>;
  onSendResetOtp: (email: string) => Promise<boolean>;
  onVerifyResetOtp: (
    email: string,
    code: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<boolean>;
  onEnterDemo: () => void;
  onClearMessages: () => void;
  authLoading: boolean;
  authError: string | null;
  authNotice: string | null;
}

export function SignInView({
  onGoogleSignIn,
  onEmailSignIn,
  onSendRegisterOtp,
  onVerifyRegisterOtp,
  onSendResetOtp,
  onVerifyResetOtp,
  onEnterDemo,
  onClearMessages,
  authLoading,
  authError,
  authNotice,
}: SignInViewProps) {
  const [mode, setMode] = useState<AuthMode>('signin');

  // Shared form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // 6-digit OTP step states
  const [registerOtpEmail, setRegisterOtpEmail] = useState<string | null>(null);
  const [registerOtpCode, setRegisterOtpCode] = useState('');
  const [resetOtpEmail, setResetOtpEmail] = useState<string | null>(null);
  const [resetOtpCode, setResetOtpCode] = useState('');

  // Client validation & resend cooldown
  const [localError, setLocalError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setLocalError(null);
    setRegisterOtpEmail(null);
    setRegisterOtpCode('');
    setResetOtpEmail(null);
    setResetOtpCode('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    onClearMessages();
  };

  const displayError = localError || authError;
  const passwordStrength = getPasswordStrength(password);

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    const check = validateSignInInput({ email, password });
    if (!check.valid) {
      setLocalError(check.error);
      return;
    }
    await onEmailSignIn(email, password);
  };

  const handleSendRegisterOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    const check = validateRegistrationInput({
      fullName,
      email,
      password,
      confirmPassword,
    });
    if (!check.valid) {
      setLocalError(check.error);
      return;
    }
    const cleanEmail = normalizeEmail(email);
    const ok = await onSendRegisterOtp(fullName, cleanEmail, password, confirmPassword);
    if (ok) {
      setRegisterOtpEmail(cleanEmail);
      setRegisterOtpCode('');
      setResendCooldown(60);
    }
  };

  const handleVerifyRegisterOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!registerOtpEmail) return;
    setLocalError(null);
    onClearMessages();

    const codeCheck = validateOtpCode(registerOtpCode);
    if (!codeCheck.valid) {
      setLocalError(codeCheck.error);
      return;
    }
    await onVerifyRegisterOtp(registerOtpEmail, registerOtpCode);
  };

  const handleResendRegisterOtp = async () => {
    if (!registerOtpEmail || resendCooldown > 0 || authLoading) return;
    setLocalError(null);
    onClearMessages();
    const ok = await onSendRegisterOtp(fullName, registerOtpEmail, password, confirmPassword);
    if (ok) {
      setResendCooldown(60);
    }
  };

  const handleSendResetOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    const check = validateResetEmailInput(email);
    if (!check.valid) {
      setLocalError(check.error);
      return;
    }
    const cleanEmail = normalizeEmail(email);
    const ok = await onSendResetOtp(cleanEmail);
    if (ok) {
      setResetOtpEmail(cleanEmail);
      setResetOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setResendCooldown(60);
    }
  };

  const handleVerifyResetOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetOtpEmail) return;
    setLocalError(null);
    onClearMessages();

    const codeCheck = validateOtpCode(resetOtpCode);
    if (!codeCheck.valid) {
      setLocalError(codeCheck.error);
      return;
    }
    const pwCheck = validatePasswordPair(password, confirmPassword);
    if (!pwCheck.valid) {
      setLocalError(pwCheck.error);
      return;
    }

    const ok = await onVerifyResetOtp(resetOtpEmail, resetOtpCode, password, confirmPassword);
    if (ok) {
      const targetEmail = resetOtpEmail;
      setMode('signin');
      setEmail(targetEmail);
      setResetOtpEmail(null);
      setResetOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
    }
  };

  const handleResendResetOtp = async () => {
    if (!resetOtpEmail || resendCooldown > 0 || authLoading) return;
    setLocalError(null);
    onClearMessages();
    const ok = await onSendResetOtp(resetOtpEmail);
    if (ok) {
      setResendCooldown(60);
    }
  };

  const strengthColors: Record<number, string> = {
    0: 'bg-slate-200',
    1: 'bg-red-500',
    2: 'bg-amber-500',
    3: 'bg-indigo-600',
    4: 'bg-emerald-600',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <BrandLogo size="md" />

        <nav
          aria-label="Workspace overview"
          className="hidden md:flex items-center gap-6 text-sm text-slate-600"
        >
          <span className="whitespace-nowrap">Sections B &amp; C AI Marking</span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="whitespace-nowrap">Section A OMR</span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="whitespace-nowrap">Versioned Criteria</span>
        </nav>

        <button
          type="button"
          onClick={onEnterDemo}
          className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Preview Demo
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10 lg:py-14">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Editorial Pitch & Clear 3-Step Mental Model */}
          <div className="order-2 lg:order-1 lg:col-span-7 flex flex-col justify-between space-y-8 lg:pt-2">
            <div className="space-y-5">
              <p className="text-xs font-semibold text-indigo-700 tracking-wide">
                Sindh Board Matric Examination Desk
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.15] text-slate-950">
                Scan, check, and verify matric papers in half the time.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Upload each subject&apos;s answer key once, enforce versioned Sindh Board marking
                rules across all seven subjects, scan Section A OMR bubble sheets, and verify
                AI-suggested marks before saving.
              </p>
            </div>

            {/* 3-Step Workflow Preview */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-mono font-semibold text-indigo-700">01</div>
                <div className="text-sm font-bold text-slate-950">Upload Key PDF</div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Attach the official answer key and set Section A OMR bubbles once per exam.
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-mono font-semibold text-indigo-700">02</div>
                <div className="text-sm font-bold text-slate-950">Scan Answer Sheets</div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Snap pages from your phone or upload scans. Only roll numbers go to AI.
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-mono font-semibold text-indigo-700">03</div>
                <div className="text-sm font-bold text-slate-950">Verify &amp; Finalize</div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Review flagged lines, tweak 0.5-step marks, and export CSV or PDF reports.
                </p>
              </div>
            </div>

            <div className="pt-5 border-t border-slate-200 space-y-3 text-sm text-slate-700">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className="w-4 h-4 mt-0.5 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Strict 0.5-mark steps with all totals computed in code and AI original marks
                  preserved alongside teacher edits.
                </span>
              </div>
              <div className="flex items-start gap-3">
                <FileText className="w-4 h-4 mt-0.5 text-slate-700 shrink-0" aria-hidden="true" />
                <span>
                  Admin-controlled marking criteria with immutable version history for all seven
                  Sindh Board subjects.
                </span>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck
                  className="w-4 h-4 mt-0.5 text-indigo-700 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  6-digit email OTP verification for registration and password resets — no broken
                  links or extra tabs.
                </span>
              </div>
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="order-1 lg:order-2 lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 space-y-5 shadow-xs">
            {mode === 'forgot' ? (
              /* --- FORGOT PASSWORD (2-STEP 6-DIGIT OTP) --- */
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back to Sign In</span>
                </button>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 inline-flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <h2 className="text-xl font-bold tracking-tight text-slate-950">
                      Reset Password
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {resetOtpEmail
                      ? `Enter the 6-digit code sent to ${resetOtpEmail} and choose a new password.`
                      : "Enter your registered email address and we'll email you a 6-digit reset code."}
                  </p>
                </div>

                {displayError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 leading-relaxed"
                  >
                    {displayError}
                  </div>
                )}

                {authNotice && !displayError && (
                  <div
                    role="status"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 leading-relaxed"
                  >
                    {authNotice}
                  </div>
                )}

                {resetOtpEmail ? (
                  <form onSubmit={handleVerifyResetOtpSubmit} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="auth-reset-otp"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        6-Digit Reset Code
                      </label>
                      <input
                        id="auth-reset-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={resetOtpCode}
                        onChange={(e) => {
                          setResetOtpCode(sanitizeOtpInput(e.target.value));
                          if (localError) setLocalError(null);
                        }}
                        placeholder="000000"
                        className="w-full h-12 px-3 rounded-lg text-center font-mono text-xl font-bold tracking-[0.35em] border border-slate-300 bg-slate-50 text-slate-950 placeholder:text-slate-300 focus:bg-white focus:border-indigo-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="auth-reset-new-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        New Password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-reset-new-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          maxLength={MAX_PASSWORD_LENGTH}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (localError) setLocalError(null);
                          }}
                          placeholder="Min. 8 chars (letters & numbers)"
                          className="w-full h-10 pl-3 pr-10 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {password.length > 0 && (
                        <div className="mt-2 space-y-1">
                          <div className="grid grid-cols-4 gap-1">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`h-1 rounded-full transition-colors ${
                                  passwordStrength.score >= step
                                    ? strengthColors[passwordStrength.score]
                                    : 'bg-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Strength: {passwordStrength.label}</span>
                            <span>Letters + numbers required</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="auth-reset-confirm-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Confirm New Password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-reset-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          maxLength={MAX_PASSWORD_LENGTH}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (localError) setLocalError(null);
                          }}
                          placeholder="Re-enter your new password"
                          className="w-full h-10 pl-3 pr-10 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                        />
                        <button
                          type="button"
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full h-11 px-4 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {authLoading ? 'Updating password...' : 'Verify Code & Update Password'}
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleResendResetOtp}
                        disabled={authLoading || resendCooldown > 0}
                        className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 disabled:text-slate-400 cursor-pointer"
                      >
                        {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetOtpEmail(null);
                          setResetOtpCode('');
                          setLocalError(null);
                          onClearMessages();
                        }}
                        className="text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                      >
                        Change email
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleSendResetOtpSubmit} className="space-y-4" noValidate>
                    <div>
                      <label
                        htmlFor="auth-reset-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <input
                        id="auth-reset-email"
                        type="email"
                        autoComplete="email"
                        maxLength={MAX_EMAIL_LENGTH}
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        placeholder="teacher@school.edu.pk"
                        className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full h-11 px-4 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Mail className="w-4 h-4" aria-hidden="true" />
                      <span>{authLoading ? 'Sending code...' : 'Send 6-Digit Reset Code'}</span>
                    </button>
                  </form>
                )}
              </div>
            ) : (
              /* --- SIGN IN & REGISTER TABS --- */
              <div className="space-y-5">
                {/* Segmented Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    onClick={() => switchMode('signin')}
                    className={`h-9 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-white text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`h-9 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      mode === 'register'
                        ? 'bg-white text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="space-y-1">
                  <h2 className="text-xl font-bold tracking-tight text-slate-950">
                    {mode === 'signin'
                      ? 'Staff Sign In'
                      : registerOtpEmail
                      ? 'Verify 6-Digit Code'
                      : 'Register Staff Account'}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {mode === 'signin'
                      ? 'Sign in with your verified email or Google account to access exams and checked papers.'
                      : registerOtpEmail
                      ? `Enter the 6-digit verification code we emailed to ${registerOtpEmail}.`
                      : 'We will send a 6-digit OTP code to verify your email before creating your account.'}
                  </p>
                </div>

                {displayError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 leading-relaxed"
                  >
                    {displayError}
                  </div>
                )}

                {authNotice && !displayError && (
                  <div
                    role="status"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 leading-relaxed"
                  >
                    {authNotice}
                  </div>
                )}

                {mode === 'signin' ? (
                  <form onSubmit={handleSignInSubmit} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="auth-signin-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <input
                        id="auth-signin-email"
                        type="email"
                        autoComplete="email"
                        maxLength={MAX_EMAIL_LENGTH}
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        placeholder="teacher@school.edu.pk"
                        className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="auth-signin-password"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="auth-signin-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          maxLength={MAX_PASSWORD_LENGTH}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (localError) setLocalError(null);
                          }}
                          placeholder="Enter your password"
                          className="w-full h-10 pl-3 pr-10 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full h-11 px-4 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <span>{authLoading ? 'Signing in...' : 'Sign In with Email'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>
                ) : registerOtpEmail ? (
                  /* --- REGISTER STEP 2: ENTER 6-DIGIT OTP --- */
                  <form onSubmit={handleVerifyRegisterOtpSubmit} className="space-y-4" noValidate>
                    <div>
                      <label
                        htmlFor="auth-reg-otp"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        6-Digit Verification Code
                      </label>
                      <input
                        id="auth-reg-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={registerOtpCode}
                        onChange={(e) => {
                          setRegisterOtpCode(sanitizeOtpInput(e.target.value));
                          if (localError) setLocalError(null);
                        }}
                        placeholder="000000"
                        className="w-full h-12 px-3 rounded-lg text-center font-mono text-xl font-bold tracking-[0.35em] border border-slate-300 bg-slate-50 text-slate-950 placeholder:text-slate-300 focus:bg-white focus:border-indigo-600"
                      />
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Code expires in 10 minutes. Check your Inbox or Spam folder.
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full h-11 px-4 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>
                        {authLoading ? 'Verifying code...' : 'Verify Code & Create Account'}
                      </span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleResendRegisterOtp}
                        disabled={authLoading || resendCooldown > 0}
                        className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 disabled:text-slate-400 cursor-pointer"
                      >
                        {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterOtpEmail(null);
                          setRegisterOtpCode('');
                          setLocalError(null);
                          onClearMessages();
                        }}
                        className="text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                      >
                        Edit details
                      </button>
                    </div>
                  </form>
                ) : (
                  /* --- REGISTER STEP 1: DETAILS FORM --- */
                  <form onSubmit={handleSendRegisterOtpSubmit} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="auth-reg-name"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="auth-reg-name"
                        type="text"
                        autoComplete="name"
                        maxLength={MAX_DISPLAY_NAME_LENGTH}
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        placeholder="e.g., Ayesha Siddiqui"
                        className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="auth-reg-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <input
                        id="auth-reg-email"
                        type="email"
                        autoComplete="email"
                        maxLength={MAX_EMAIL_LENGTH}
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        placeholder="teacher@school.edu.pk"
                        className="w-full h-10 px-3 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="auth-reg-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-reg-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          maxLength={MAX_PASSWORD_LENGTH}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (localError) setLocalError(null);
                          }}
                          placeholder="Min. 8 chars (letters & numbers)"
                          className="w-full h-10 pl-3 pr-10 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {password.length > 0 && (
                        <div className="mt-2 space-y-1">
                          <div className="grid grid-cols-4 gap-1">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`h-1 rounded-full transition-colors ${
                                  passwordStrength.score >= step
                                    ? strengthColors[passwordStrength.score]
                                    : 'bg-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Strength: {passwordStrength.label}</span>
                            <span>Letters + numbers required</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="auth-reg-confirm"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-reg-confirm"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          maxLength={MAX_PASSWORD_LENGTH}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (localError) setLocalError(null);
                          }}
                          placeholder="Re-enter your password"
                          className="w-full h-10 pl-3 pr-10 rounded-lg text-sm border border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus:border-indigo-600"
                        />
                        <button
                          type="button"
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full h-11 px-4 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <span>
                        {authLoading ? 'Sending code...' : 'Send 6-Digit Verification Code'}
                      </span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>
                )}

                {/* Divider */}
                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center" aria-hidden="true">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-white px-3 text-xs text-slate-400">or continue with</span>
                  </div>
                </div>

                {/* Google Sign-In & Demo */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={authLoading}
                    className="w-full h-10 px-4 rounded-lg bg-white border border-slate-300 text-slate-900 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                  <button
                    type="button"
                    onClick={onEnterDemo}
                    className="w-full h-10 px-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-100 hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Explore Demo Workspace
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
