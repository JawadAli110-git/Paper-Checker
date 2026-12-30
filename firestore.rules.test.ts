import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules exists and enforces global default-deny and rules_version 2', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('every collection in firebase-blueprint.json has a matching rule block', () => {
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const expectedMatchers = [
    'match /admins/{adminId}',
    'match /users/{userId}',
    'match /criteria/{subjectId}',
    'match /versions/{versionId}',
    'match /exams/{examId}',
    'match /students/{studentId}',
    'match /papers/{paperId}',
  ];
  assert.equal(Object.keys(blueprint.firestore).length, 7);
  for (const m of expectedMatchers) {
    assert.ok(rules.includes(m), `Missing rule matcher: ${m}`);
  }
});

test('Dirty Dozen security invariants are enforced in rules', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  // 1. Email verified guard on all writes and admin check
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  // 2. Role self-escalation blocked on users create
  assert.match(rules, /incoming\(\)\.role == 'teacher' \|\| \(incoming\(\)\.role == 'admin' && isAdmin\(\)\)/);
  // 3. Criteria writes restricted strictly to isAdmin() and atomic version creation via existsAfter
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/criteria\/\$\(subjectId\)\/versions\/\$\(incoming\(\)\.currentVersionId\)\)/);
  // 4. Immutable version history (no update/delete)
  assert.match(rules, /match \/versions\/\{versionId\}[\s\S]*allow update: if false;[\s\S]*allow delete: if false;/);
  // 5. Terminal state locking on finalized papers
  assert.match(rules, /existing\(\)\.status != 'finalized'/);
  // 6. Relational parent check on paper creation
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/exams\/\$\(incoming\(\)\.examId\)\)/);
  // 7. Temporal integrity using request.time
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  // 8. ID poisoning guard regex and length
  assert.match(rules, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  // 9. No blanket signed-in list queries
  assert.doesNotMatch(rules, /allow list:\s*if isSignedIn\(\);/);
  assert.doesNotMatch(rules, /allow read:\s*if isSignedIn\(\);/);
});
