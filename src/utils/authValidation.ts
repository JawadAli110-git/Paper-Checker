export interface ValidationResult {
  valid: boolean;
  error: string | null;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

// Mirrors firebase-blueprint.json constraints for UserProfile
export const MAX_DISPLAY_NAME_LENGTH = 120;
export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function isValidEmail(raw: string): boolean {
  const email = normalizeEmail(raw);
  if (email.length < 3 || email.length > MAX_EMAIL_LENGTH) return false;
  return EMAIL_PATTERN.test(email);
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { score: 0, label: 'Too short' };
  }
  let score = 1;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);

  if (hasLower && hasUpper) score += 1;
  if (hasDigit) score += 1;
  if (hasSymbol || password.length >= 12) score += 1;

  const clamped = Math.min(4, score) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, PasswordStrength['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };
  return { score: clamped, label: labels[clamped] };
}

export function validateRegistrationInput(input: {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}): ValidationResult {
  const fullName = normalizeDisplayName(input.fullName);
  if (fullName.length < 2) {
    return { valid: false, error: 'Please enter your full name (at least 2 characters).' };
  }
  if (fullName.length > MAX_DISPLAY_NAME_LENGTH) {
    return { valid: false, error: `Full name must be under ${MAX_DISPLAY_NAME_LENGTH} characters.` };
  }

  if (!isValidEmail(input.email)) {
    return { valid: false, error: 'Please enter a valid email address.' };
  }

  if (input.password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (input.password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (!/[a-zA-Z]/.test(input.password) || !/\d/.test(input.password)) {
    return {
      valid: false,
      error: 'Password must include at least one letter and one number.',
    };
  }

  if (input.password !== input.confirmPassword) {
    return { valid: false, error: 'Passwords do not match. Please re-enter both fields.' };
  }

  return { valid: true, error: null };
}

export function validateSignInInput(input: {
  email: string;
  password: string;
}): ValidationResult {
  if (!isValidEmail(input.email)) {
    return { valid: false, error: 'Please enter a valid email address.' };
  }
  if (!input.password) {
    return { valid: false, error: 'Please enter your password.' };
  }
  return { valid: true, error: null };
}

export function validateResetEmailInput(email: string): ValidationResult {
  if (!isValidEmail(email)) {
    return { valid: false, error: 'Please enter the email address associated with your account.' };
  }
  return { valid: true, error: null };
}

export function sanitizeOtpInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function validateOtpCode(raw: string): ValidationResult {
  const digits = raw.trim();
  if (!/^\d{6}$/.test(digits)) {
    return { valid: false, error: 'Please enter the 6-digit verification code from your email.' };
  }
  return { valid: true, error: null };
}

export function validatePasswordPair(password: string, confirmPassword: string): ValidationResult {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: 'Password must include at least one letter and one number.',
    };
  }
  if (password !== confirmPassword) {
    return { valid: false, error: 'Passwords do not match. Please re-enter both fields.' };
  }
  return { valid: true, error: null };
}

function extractFirebaseAuthCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  if (error instanceof Error) {
    const match = error.message.match(/auth\/[a-z0-9-]+/i);
    if (match) return match[0].toLowerCase();
  }
  return '';
}

export interface ParsedAuthAction {
  mode: string | null;
  oobCode: string | null;
}

/**
 * Extracts `mode` and `oobCode` from a Firebase verification/reset link
 * (tolerating HTML `&amp;` entities, accidental line breaks, or a raw oobCode paste).
 */
export function extractAuthActionParams(rawInput: string): ParsedAuthAction {
  const cleaned = rawInput
    .replace(/&amp;/gi, '&')
    .replace(/[\r\n\t]+/g, '')
    .trim();

  if (!cleaned) {
    return { mode: null, oobCode: null };
  }

  try {
    const parsed = new URL(cleaned);
    const oobCode = parsed.searchParams.get('oobCode')?.trim() || null;
    const mode = parsed.searchParams.get('mode')?.trim() || null;
    if (oobCode) {
      return { mode, oobCode };
    }
  } catch {
    // Fall through to query/raw code parsing
  }

  const codeMatch = cleaned.match(/[?&]oobCode=([^&\s]+)/i);
  const modeMatch = cleaned.match(/[?&]mode=([^&\s]+)/i);
  if (codeMatch?.[1]) {
    try {
      return {
        mode: modeMatch?.[1] ? decodeURIComponent(modeMatch[1]) : null,
        oobCode: decodeURIComponent(codeMatch[1]).trim(),
      };
    } catch {
      return {
        mode: modeMatch?.[1] || null,
        oobCode: codeMatch[1].trim(),
      };
    }
  }

  // Allow pasting a raw Firebase oobCode directly (typically 20-120 URL-safe chars)
  if (/^[a-zA-Z0-9_-]{16,200}$/.test(cleaned)) {
    return { mode: null, oobCode: cleaned };
  }

  return { mode: null, oobCode: null };
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = extractFirebaseAuthCode(error);

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your details or use Forgot Password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with letters and numbers.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-action-code':
      return 'This verification link is invalid, already used, or was replaced by a newer email (auth/invalid-action-code). Delete older MarkDesk emails in your inbox, click Resend once, and use the brand-new link.';
    case 'auth/expired-action-code':
      return 'This verification link has expired (auth/expired-action-code). Click Resend Verification Email to get a fresh link.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute before trying again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups or sign in with email.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact your school administrator.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console. Enable Authentication → Sign-in method → Email/Password in your Firebase project.';
    case 'auth/internal-error':
      return 'Firebase could not send the email. Please double-check Firebase Console → Authentication → Templates → SMTP settings (host, port 465 SSL or 587 TLS, and 16-letter App Password without spaces).';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please try again.';
  }
}
