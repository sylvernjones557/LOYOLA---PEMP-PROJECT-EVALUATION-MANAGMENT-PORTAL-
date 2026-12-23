export type AuthRole = 'public' | 'admin' | 'faculty' | 'unauthorized';

export type AdminViewId =
  | 'universal-board'
  | 'batch-overview'
  | 'students'
  | 'qr-links'
  | 'reviews-builder'
  | 'marking-schemes'
  | 'results-table'
  | 'faculty-panel'
  | 'admin-settings'
  | 'audit-log';

export type FacultyViewId =
  | 'faculty-dashboard'
  | 'faculty-evaluate';

export type ViewId = AdminViewId | FacultyViewId;

export type FacultySlotId = 'f1' | 'f2' | 'f3' | 'f4' | 'f5' | 'f6' | 'f7';
export const FACULTY_SLOT_IDS: readonly FacultySlotId[] = [
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
] as const;

export type BatchStatus = 'active' | 'archived';
export type StudentRegistrationStatus = 'Pending' | 'Registered';
export type ReviewLifecycleStatus = 'draft' | 'published' | 'closed';
export type EvaluationRecordStatus = 'Draft' | 'Submitted';

export type FormFieldType =
  | 'heading'
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'select'
  | 'url'
  | 'file';

export type AllowedUploadFormat = 'pdf' | 'ppt' | 'pptx' | 'doc' | 'docx';

export interface FormFieldDef {
  id: string;
  type: FormFieldType;
  label: string;
  helperText: string;
  required: boolean;
  placeholder?: string;
  options?: string[];
  acceptedFormats?: AllowedUploadFormat[];
  maxFileSizeMb?: number;
}

export interface CarryForwardFieldRef {
  sourceReviewId: string;
  sourceReviewTitle: string;
  fieldId: string;
  label: string;
}

export interface MarkingCriterionDef {
  id: string;
  label: string;
  shortLabel: string;
  maxMarks: number;
  description: string;
}

export interface PortalPublicConfig {
  portalTitle: string;
  departmentName: string;
  institutionName: string;
  description: string;
  academicTermLabel: string;
  activeBatchCount: number;
  activeFacultyCount: number;
  updatedAt?: unknown;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  createdAt?: unknown;
}

export interface FacultyProfile {
  id: FacultySlotId;
  batchId: string;
  name: string;
  designation: string;
  email: string;
  department: string;
  phone: string;
  uid: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Batch {
  id: string;
  name: string;
  program: string;
  startYear: number;
  endYear: number;
  status: BatchStatus;
  description: string;
  ownerAdminUid: string;
  ownerAdminEmail: string;
  /** Legacy field (pre-2026-12-23 lease gate); no longer written or enforced. */
  adminSessionActive?: boolean;
  evaluationOpen: boolean;
  staffEmails: string[];
  studentCount: number;
  reviewCount: number;
  registrationLinkOpen: boolean;
  registrationLinkToken: string;
  activeQrReviewId?: string;
  activeGuideNames?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Student {
  id: string;
  batchId: string;
  regNo: string;
  name: string;
  email: string;
  mobile: string;
  projectTitle: string;
  projectDomain: string;
  guideName: string;
  registrationStatus: StudentRegistrationStatus;
  registeredAt: unknown;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Review {
  id: string;
  batchId: string;
  order: number;
  title: string;
  description: string;
  scheduledDate: string;
  minIntervalDays: number;
  status: ReviewLifecycleStatus;
  submissionLinkOpen: boolean;
  submissionLinkToken: string;
  /** Per-review evaluation gate (admin turns marking ON for a chosen review). */
  evaluationOpen?: boolean;
  formFields: FormFieldDef[];
  carryForwardFields: CarryForwardFieldRef[];
  markingScheme: MarkingCriterionDef[];
  totalMaxMarks: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UploadedFileMeta {
  fieldId: string;
  fieldLabel: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  storagePath: string;
  downloadUrl: string;
  uploadedAtIso: string;
}

export interface ReviewSubmission {
  id: string; // `${reviewId}_${studentId}`
  batchId: string;
  reviewId: string;
  studentId: string;
  regNo: string;
  studentName: string;
  studentEmail: string;
  answers: Record<string, string | number>;
  /** Snapshot of fieldId -> label so later reviews can carry values forward. */
  answerLabels?: Record<string, string>;
  uploadedFiles: UploadedFileMeta[];
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export interface FacultyEvaluation {
  id: string; // `${reviewId}_${studentId}_${facultyId}`
  batchId: string;
  reviewId: string;
  studentId: string;
  facultyId: FacultySlotId;
  facultyEmail: string;
  facultyName: string;
  status: EvaluationRecordStatus;
  criterionScores: Record<string, number>;
  totalMarks: number;
  maxMarks: number;
  remarks: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  submittedAt: unknown;
}

export interface LinkToken {
  token: string;
  batchId: string;
  batchName: string;
  mode: 'registration' | 'review';
  reviewId: string;
  reviewTitle: string;
  isOpen: boolean;
  guideNames?: string[];
  /** Total reviews in the batch when this QR was activated (stamped by admin). */
  reviewCount?: number;
  /**
   * Whether a Pending student may register AND submit this review in one
   * QR session. True only when this is the batch's only review or its
   * earliest review; later reviews force standalone registration first.
   */
  inlineRegistrationAllowed?: boolean;
  expiresAtIso: string;
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuditActionType =
  | 'manage_batch'
  | 'manage_student'
  | 'import_students'
  | 'manage_review'
  | 'toggle_link'
  | 'manage_faculty'
  | 'manage_admin'
  | 'save_evaluation_draft'
  | 'submit_evaluation'
  | 'reopen_evaluation'
  | 'export_report'
  | 'sign_in'
  | 'sign_out';

export interface AuditLogEntry {
  id: string;
  batchId: string;
  action: AuditActionType;
  actorEmail: string;
  reason: string;
  details: string;
  createdAt?: unknown;
}

export interface StudentResultRow {
  student: Student;
  review: Review;
  submission: ReviewSubmission | null;
  evaluationsByFaculty: Partial<Record<FacultySlotId, FacultyEvaluation>>;
  submittedCount: number;
  draftCount: number;
  averageScore: number | null;
  maxMarks: number;
  percentage: number | null;
}

export interface CumulativeReviewCell {
  reviewId: string;
  submission: ReviewSubmission | null;
  submittedCount: number;
  averageScore: number | null;
  maxMarks: number;
  docsCount: number;
}

export interface CumulativeStudentResultRow {
  student: Student;
  perReview: Record<string, CumulativeReviewCell>;
  submittedReviewsCount: number;
  gradedReviewsCount: number;
  totalReviewsCount: number;
  rawCumulativeTotal: number | null;
  totalMaxMarks: number;
  gradedMaxMarks: number;
  cumulativePercentage: number | null;
  totalDocsCount: number;
  anyEvaluatedByFaculty: Partial<Record<FacultySlotId, boolean>>;
}

export interface FacultyCumulativeStat {
  faculty: FacultyProfile;
  submittedCount: number;
  draftCount: number;
  totalMarksAwarded: number;
  averageMarksAwarded: number | null;
  reviewBreakdown: Array<{
    batchId: string;
    batchName: string;
    reviewId: string;
    reviewTitle: string;
    submittedCount: number;
    draftCount: number;
    averageMarks: number | null;
  }>;
}
