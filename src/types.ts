export type SubjectId =
  | 'maths'
  | 'english'
  | 'physics'
  | 'chemistry'
  | 'computer'
  | 'biology'
  | 'pakistan-studies';

export interface SubjectDef {
  id: SubjectId;
  name: string;
  shortCode: string;
  supportsSearchVerification: boolean;
  defaultSectionAMarks: number;
  defaultSectionBMarks: number;
  defaultSectionCMarks: number;
}

export interface CriteriaVersion {
  versionId: string;
  subjectId: SubjectId;
  versionNumber: number;
  text: string;
  changeNote: string;
  authorUid: string;
  authorName: string;
  createdAt: string;
}

export interface SubjectCriteria {
  subjectId: SubjectId;
  subjectName: string;
  currentVersionNumber: number;
  currentVersionId: string;
  currentText: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
  versions: CriteriaVersion[];
}

export type OmrOption = 'A' | 'B' | 'C' | 'D' | '' | 'MULTI';

export interface SchoolClass {
  classId: string;
  name: string;
  description?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface CheckerAssignment {
  assignmentId: string;
  classId: string;
  className: string;
  subjectId: SubjectId;
  userUid: string;
  userEmail: string;
  userName: string;
  assignedByUid: string;
  createdAt: string;
}

export interface StaffUserSummary {
  uid: string;
  displayName: string;
  email: string;
  role: 'admin' | 'teacher';
  createdAt: string;
}

export interface Exam {
  examId: string;
  title: string;
  classId: string;
  className: string;
  subjectId: SubjectId;
  subjectName: string;
  term: string;
  totalMarks: number;
  sectionAMarks: number;
  sectionBMarks: number;
  sectionCMarks: number;
  keyId: string;
  keyFileName: string;
  keyNotes: string;
  omrKey: string[];
  criteriaVersionNumber: number;
  criteriaVersionId: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  studentId: string;
  rollNumber: string;
  fullName: string;
  className: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroundingSource {
  title?: string;
  url: string;
}

export interface QuestionGrade {
  questionNumber: string;
  section: 'B' | 'C';
  totalMarks: number;
  aiMarks: number;
  teacherMarks: number;
  aiRemark: string;
  teacherRemark: string;
  needsReview: boolean;
  reviewReason?: string;
  verifiedOutsideKey?: boolean;
  sources?: GroundingSource[];
  pageIndex?: number;
}

export type PaperStatus = 'draft' | 'needs_review' | 'finalized';

export interface GradedPaper {
  paperId: string;
  examId: string;
  classId?: string;
  subjectId: SubjectId;
  rollNumber: string;
  criteriaVersionNumber: number;
  criteriaVersionId: string;
  omrAnswers: OmrOption[];
  omrMarks: number;
  omrTotal: number;
  questions: QuestionGrade[];
  aiTotal: number;
  teacherTotal: number;
  maxMarks: number;
  flaggedCount: number;
  overrideCount: number;
  status: PaperStatus;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  checkedByUid: string;
  checkedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassSummary {
  paperCount: number;
  average: number;
  highest: number;
  lowest: number;
  passCount: number;
  passRate: number;
  flaggedPapers: number;
  totalQuestions: number;
  totalOverrides: number;
  aiAgreementRate: number;
  meanAbsDelta: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalCostPkr: number;
}

export interface AuthUser {
  uid: string;
  displayName: string;
  email: string;
  role: 'admin' | 'teacher';
  emailVerified: boolean;
  isDemo: boolean;
  authProvider?: 'firebase' | 'otp' | 'demo';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinkingUsed?: boolean;
  timestamp: string;
}
