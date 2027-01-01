import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractAuthActionParams,
  getPasswordStrength,
  isValidEmail,
  mapFirebaseAuthError,
  normalizeDisplayName,
  normalizeEmail,
  validateRegistrationInput,
  validateResetEmailInput,
  validateSignInInput,
} from './authValidation.ts';

test('normalizeEmail trims and lowercases addresses', () => {
  assert.equal(normalizeEmail('  Teacher.One@School.EDU.PK  '), 'teacher.one@school.edu.pk');
});

test('normalizeDisplayName collapses extra whitespace', () => {
  assert.equal(normalizeDisplayName('  Syed   Jawad   Zaidi  '), 'Syed Jawad Zaidi');
});

test('isValidEmail validates format and length bounds', () => {
  assert.equal(isValidEmail('teacher@markdesk.edu.pk'), true);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail('missing@tld'), false);
  assert.equal(isValidEmail(`${'a'.repeat(250)}@b.com`), false);
});

test('getPasswordStrength grades short, weak, good, and strong passwords', () => {
  assert.equal(getPasswordStrength('abc123').score, 0);
  assert.equal(getPasswordStrength('abcdefgh').label, 'Weak');
  assert.equal(getPasswordStrength('Abcdef12').label, 'Good');
  assert.equal(getPasswordStrength('Abcdef12!@#').label, 'Strong');
});

test('validateRegistrationInput catches missing name, bad email, weak password, and mismatch', () => {
  assert.equal(
    validateRegistrationInput({
      fullName: 'A',
      email: 'a@b.com',
      password: 'Password1',
      confirmPassword: 'Password1',
    }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({
      fullName: 'Hira Fatima',
      email: 'not-an-email',
      password: 'Password1',
      confirmPassword: 'Password1',
    }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({
      fullName: 'Hira Fatima',
      email: 'hira@school.pk',
      password: 'onlyletters',
      confirmPassword: 'onlyletters',
    }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({
      fullName: 'Hira Fatima',
      email: 'hira@school.pk',
      password: 'Password1',
      confirmPassword: 'Password2',
    }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({
      fullName: 'Hira Fatima',
      email: 'hira@school.pk',
      password: 'Password1',
      confirmPassword: 'Password1',
    }).valid,
    true
  );
});

test('validateSignInInput and validateResetEmailInput enforce clean inputs', () => {
  assert.equal(validateSignInInput({ email: 'bad', password: 'abc' }).valid, false);
  assert.equal(validateSignInInput({ email: 'ok@school.pk', password: '' }).valid, false);
  assert.equal(validateSignInInput({ email: 'ok@school.pk', password: 'secret' }).valid, true);
  assert.equal(validateResetEmailInput('bad').valid, false);
  assert.equal(validateResetEmailInput('ok@school.pk').valid, true);
});

test('mapFirebaseAuthError returns safe user-friendly messages for auth codes', () => {
  const invalidMsg = mapFirebaseAuthError({ code: 'auth/invalid-credential' });
  assert.match(invalidMsg, /Invalid email or password/i);

  const inUseMsg = mapFirebaseAuthError({ code: 'auth/email-already-in-use' });
  assert.match(inUseMsg, /already exists/i);

  const notAllowedMsg = mapFirebaseAuthError(new Error('Firebase: Error (auth/operation-not-allowed).'));
  assert.match(notAllowedMsg, /Email\/Password/i);

  const actionCodeMsg = mapFirebaseAuthError({ code: 'auth/invalid-action-code' });
  assert.match(actionCodeMsg, /invalid-action-code/i);
});

test('extractAuthActionParams handles full URLs, HTML-escaped &amp;, line breaks, and raw codes', () => {
  const full = extractAuthActionParams(
    'https://emergent-arcanum-2b34d.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=ABC123_xyz-9876543210&apiKey=AIzaTest'
  );
  assert.equal(full.mode, 'verifyEmail');
  assert.equal(full.oobCode, 'ABC123_xyz-9876543210');

  const mangled = extractAuthActionParams(
    'https://emergent-arcanum-2b34d.firebaseapp.com/__/auth/action?mode=verifyEmail&amp;oobCode=MANGLED_CODE_12345\n67890&amp;apiKey=AIzaTest'
  );
  assert.equal(mangled.mode, 'verifyEmail');
  assert.equal(mangled.oobCode, 'MANGLED_CODE_1234567890');

  const raw = extractAuthActionParams('RAW_OOB_CODE_1234567890abcdef');
  assert.equal(raw.oobCode, 'RAW_OOB_CODE_1234567890abcdef');
});
