# Teach Matric — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Admin-Only Criteria Mutation**: Only verified administrators (`syed.jawad.zaidi72@gmail.com` or an existing `/admins/{uid}` document) may create or update `/criteria/{subjectId}` and append immutable snapshots to `/criteria/{subjectId}/versions/{versionId}`. Teachers have read-only access to criteria.
2. **Immutable Version History**: Documents under `/criteria/{subjectId}/versions/{versionId}` cannot be updated or deleted once created; their parent `/criteria/{subjectId}` must exist (or be created atomically in the same batch via `existsAfter`).
3. **Strict PII Isolation**: `/users/{userId}` contains staff email PII and can only be read by `isOwner(userId)` or `isAdmin()`. `/students/{studentId}` contains student names and can only be read/listed by the owning teacher (`createdByUid == request.auth.uid`) or an admin.
4. **Prevent Role Self-Escalation**: On `/users/{userId}` create, non-admin users may only create a profile with `role == 'teacher'` and `uid == request.auth.uid`, and can never modify `role` or `uid` on update.
5. **Relational Integrity for Graded Papers**: Creating `/papers/{paperId}` requires the referenced `/exams/{examId}` to exist and `checkedByUid == request.auth.uid`.
6. **Terminal State Locking**: Once a graded paper reaches `status == 'finalized'`, non-admin users cannot overwrite or mutate it; only an admin may reopen or correct a finalized paper.
7. **Temporal & Volumetric Integrity**: Every `createdAt` on create and `updatedAt` on update must equal `request.time`. Every string field has an explicit `.size()` bound matching `firebase-blueprint.json`, every array has `.size() <= MAX`, and all document IDs match `^[a-zA-Z0-9_\-]+$` with `<= 128` chars.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Role Self-Escalation**: Unprivileged teacher creates `/users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Criteria Tampering by Teacher**: Verified non-admin teacher attempts to update `/criteria/maths`. Expected: `PERMISSION_DENIED`.
3. **Immutable Version Rewrite**: Admin or teacher attempts to update or delete `/criteria/maths/versions/v1`. Expected: `PERMISSION_DENIED`.
4. **Email Spoofing (Unverified Admin Email)**: Token with `email: "syed.jawad.zaidi72@gmail.com"` and `email_verified: false` reads `/students/{id}`. Expected: `PERMISSION_DENIED`.
5. **PII Cross-User Read**: Teacher A attempts `get` on `/users/teacherB`. Expected: `PERMISSION_DENIED`.
6. **Shadow Ghost Field Injection**: Teacher creates `/exams/exam1` with extra undeclared field `isApproved: true`. Expected: `PERMISSION_DENIED`.
7. **Identity Spoofing on Paper**: Teacher A creates `/papers/p1` with `checkedByUid: "teacherB"`. Expected: `PERMISSION_DENIED`.
8. **Orphaned Paper Reference**: Teacher creates `/papers/p1` referencing non-existent `examId: "ghost-exam"`. Expected: `PERMISSION_DENIED`.
9. **Terminal State Bypass**: Teacher attempts to edit `teacherTotal` on a paper where existing `status == "finalized"`. Expected: `PERMISSION_DENIED`.
10. **ID Poisoning Attack**: Client attempts create at `/exams/${"a".repeat(200)}`. Expected: `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: Teacher updates `/papers/p1` with `teacherTotal: "ninety"` (wrong type) or `questions` array exceeding 60 items. Expected: `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: Client creates `/students/s1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`. Expected: `PERMISSION_DENIED`.
