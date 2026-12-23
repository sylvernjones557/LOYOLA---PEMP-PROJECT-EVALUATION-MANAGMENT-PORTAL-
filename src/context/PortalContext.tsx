import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AuthError,
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentChange,
  type DocumentData,
} from 'firebase/firestore';
import {
  DEFAULT_FACULTY_DESIGNATION,
  DEFAULT_PORTAL_CONFIG,
  MAX_FACULTY_SLOTS,
  PRIMARY_ADMIN_EMAIL,
  SAMPLE_STUDENT_ROSTER,
} from '../data/defaults';
import {
  OperationType,
  auth,
  db,
  formatFirebaseError,
  googleProvider,
  handleFirestoreError,
  isOfflineError,
} from '../firebase';
import {
  AuditActionType,
  AuditLogEntry,
  AuthRole,
  Batch,
  BatchStatus,
  CarryForwardFieldRef,
  FacultyEvaluation,
  FacultyProfile,
  FacultySlotId,
  FormFieldDef,
  LinkToken,
  MarkingCriterionDef,
  PortalPublicConfig,
  Review,
  ReviewLifecycleStatus,
  ReviewSubmission,
  Student,
  ViewId,
} from '../types/portal';
import {
  computeEvaluationTotal,
  computeMarkingSchemeTotal,
  createRandomToken,
  sanitizeFirestoreId,
} from '../utils/scoring';
import { ImportedStudentDraft } from '../utils/studentImport';
import { isValidRegNo, normalizeRegNo, REG_NO_ERROR } from '../utils/regNo';

export interface ToastAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
}

export interface ToastOptions {
  description?: string;
  actions?: ToastAction[];
  durationMs?: number;
}

export interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'warning' | 'info';
  description?: string;
  actions?: ToastAction[];
}

export interface NavigateOptions {
  batchId?: string | null;
  studentId?: string | null;
  reviewId?: string | null;
}

interface ToastContextValue {
  toast: ToastState | null;
  showToast: (
    message: string,
    tone?: 'success' | 'warning' | 'info',
    options?: ToastOptions
  ) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ADMIN_LEASE_MS = 3.5 * 60 * 1000;
const LOGIN_INTENT_STORAGE_KEY = 'pemp_login_intent';

interface PortalContextValue {
  firebaseUser: User | null;
  authLoading: boolean;
  authReady: boolean;
  isOnline: boolean;
  authRole: AuthRole;
  isAdminAccount: boolean;
  /** The single current admin's email (adminSettings/access, mirrored in rules). */
  adminEmail: string;
  /** Email invited to become the next admin, or '' when no invite is pending. */
  pendingAdminInviteEmail: string;
  adminAccessLoading: boolean;
  /** Invite a new Google account to become the single admin (single-seat transfer). */
  sendAdminInvite: (email: string) => Promise<void>;
  cancelAdminInvite: () => Promise<void>;
  matchedFaculty: FacultyProfile | null;
  activeWorkspaceRole: 'admin' | 'faculty' | null;
  setWorkspaceRoleOverride: (role: 'admin' | 'faculty' | null) => void;
  loginError: string | null;
  clearLoginError: () => void;
  signInWithGoogle: (intent: 'admin' | 'faculty') => Promise<void>;
  /** Plain email+password sign-in (staff test login; staging build only UI). */
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signOutAccount: () => Promise<void>;

  publicConfig: PortalPublicConfig;
  batches: Batch[];
  batchesLoading: boolean;
  activeBatchId: string | null;
  activeBatch: Batch | null;
  selectBatch: (batchId: string | null) => void;

  facultyList: FacultyProfile[];
  students: Student[];
  reviews: Review[];
  submissions: ReviewSubmission[];
  evaluations: FacultyEvaluation[];
  linkTokens: LinkToken[];
  auditLogs: AuditLogEntry[];
  batchDataLoading: boolean;

  activeView: ViewId;
  navigate: (view: ViewId, options?: NavigateOptions) => void;
  goBack: () => void;
  selectedReviewId: string | null;
  setSelectedReviewId: (reviewId: string | null) => void;
  selectedStudentId: string | null;
  setSelectedStudentId: (studentId: string | null) => void;

  showToast: (
    message: string,
    tone?: 'success' | 'warning' | 'info',
    options?: ToastOptions
  ) => void;
  dismissToast: () => void;

  // Batch Actions
  createBatch: (payload: {
    name: string;
    program: string;
    startYear: number;
    endYear: number;
    description: string;
  }) => Promise<string>;
  updateBatch: (
    batchId: string,
    payload: {
      name: string;
      program: string;
      startYear: number;
      endYear: number;
      status: BatchStatus;
      description: string;
    }
  ) => Promise<void>;
  deleteBatch: (batchId: string) => Promise<void>;
  toggleReviewEvaluationOpen: (batchId: string, reviewId: string, isOpen: boolean) => Promise<void>;
  toggleBatchAdminSession: (batchId: string, isActive: boolean) => Promise<void>;

  // Unified Single Batch QR & Link Configuration
  configureBatchQrLink: (
    batchId: string,
    config: {
      isOpen: boolean;
      mode: 'registration' | 'review';
      reviewId?: string;
      regenerateToken?: boolean;
    }
  ) => Promise<void>;
  toggleBatchRegistrationLink: (
    batchId: string,
    isOpen: boolean,
    regenerateToken?: boolean
  ) => Promise<void>;
  toggleReviewSubmissionLink: (
    batchId: string,
    reviewId: string,
    isOpen: boolean,
    regenerateToken?: boolean
  ) => Promise<void>;

  // Student CRUD & Roster Import
  createStudent: (
    batchId: string,
    payload: {
      regNo: string;
      name: string;
      email: string;
      mobile: string;
      projectTitle: string;
      projectDomain: string;
      guideName: string;
      /** Manual admin entry defaults to Registered; QR self-registration is optional. */
      registrationStatus?: 'Pending' | 'Registered';
    }
  ) => Promise<void>;
  updateStudent: (
    batchId: string,
    studentId: string,
    payload: {
      regNo: string;
      name: string;
      email: string;
      mobile: string;
      projectTitle: string;
      projectDomain: string;
      guideName: string;
      registrationStatus: 'Pending' | 'Registered';
      active: boolean;
    }
  ) => Promise<void>;
  deleteStudent: (batchId: string, studentId: string) => Promise<void>;
  importStudentsBatch: (batchId: string, drafts: ImportedStudentDraft[]) => Promise<number>;
  seedSampleStudents: (batchId: string) => Promise<number>;

  // Review, Dynamic Form Builder & Marking Scheme
  createReview: (
    batchId: string,
    payload: {
      title: string;
      description: string;
      scheduledDate: string;
      minIntervalDays: number;
      formFields: FormFieldDef[];
      carryForwardFields: CarryForwardFieldRef[];
      markingScheme: MarkingCriterionDef[];
    }
  ) => Promise<string>;
  updateReview: (
    batchId: string,
    reviewId: string,
    payload: {
      title: string;
      description: string;
      scheduledDate: string;
      minIntervalDays: number;
      status: ReviewLifecycleStatus;
      formFields: FormFieldDef[];
      carryForwardFields: CarryForwardFieldRef[];
      markingScheme: MarkingCriterionDef[];
    }
  ) => Promise<void>;
  deleteReview: (
    batchId: string,
    reviewId: string
  ) => Promise<{ evaluations: number; keptSubmissions: number; keptFiles: number }>;

  // Per-Batch Staff Management (up to 7 per batch)
  saveFacultyProfile: (
    batchId: string,
    slotId: FacultySlotId,
    payload: {
      name: string;
      designation: string;
      email: string;
      department: string;
      phone: string;
      active: boolean;
    }
  ) => Promise<void>;
  deleteFacultyProfile: (batchId: string, slotId: FacultySlotId) => Promise<number>;

  // Evaluation Grading
  saveEvaluationDraft: (params: {
    batchId: string;
    reviewId: string;
    studentId: string;
    criterionScores: Record<string, number>;
    remarks: string;
  }) => Promise<void>;
  submitEvaluation: (params: {
    batchId: string;
    reviewId: string;
    studentId: string;
    criterionScores: Record<string, number>;
    remarks: string;
  }) => Promise<void>;
  reopenEvaluation: (batchId: string, evalId: string, reason: string) => Promise<void>;

  // Portal Config
  updatePortalConfig: (payload: {
    portalTitle: string;
    departmentName: string;
    institutionName: string;
    description: string;
    academicTermLabel: string;
  }) => Promise<void>;
  logExportAudit: (batchId: string, details: string) => Promise<void>;
}

const PortalContext = createContext<PortalContextValue | null>(null);

/**
 * Apply only the changed documents from a Firestore snapshot to the previous
 * list. Unchanged documents keep their object identity, so a single-doc
 * change (e.g. one staff member saving marks while five evaluate in parallel)
 * no longer re-maps up to 1,500 documents or resets in-progress form state
 * downstream. Returns `prev` untouched when nothing changed.
 */
function mergeSnapshotChanges<T extends { id: string }>(
  prev: T[],
  changes: readonly DocumentChange<DocumentData>[]
): T[] {
  if (changes.length === 0) return prev;
  const byId = new Map<string, T>(prev.map((d) => [d.id, d]));
  for (const change of changes) {
    if (change.type === 'removed') {
      byId.delete(change.doc.id);
    } else {
      byId.set(change.doc.id, change.doc.data() as T);
    }
  }
  return [...byId.values()];
}

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: 'success' | 'warning' | 'info' = 'info',
      options?: ToastOptions
    ) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        tone,
        description: options?.description,
        actions: options?.actions,
      });
      const timeoutMs =
        options?.durationMs ?? (options?.actions?.length ? 8000 : 4200);
      toastTimerRef.current = window.setTimeout(() => setToast(null), timeoutMs);
    },
    []
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const value = useMemo(
    () => ({ toast, showToast, dismissToast }),
    [toast, showToast, dismissToast]
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside PortalProvider');
  }
  return ctx;
}

async function commitDocDeletesInChunks(
  refs: Array<ReturnType<typeof doc>>,
  trailingUpdate?: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }
) {
  const chunkSize = 400;
  if (refs.length === 0) {
    if (trailingUpdate) {
      await updateDoc(trailingUpdate.ref, trailingUpdate.data);
    }
    return;
  }
  for (let i = 0; i < refs.length; i += chunkSize) {
    const chunk = refs.slice(i, i + chunkSize);
    const wb = writeBatch(db);
    chunk.forEach((r) => wb.delete(r));
    if (i + chunkSize >= refs.length && trailingUpdate) {
      wb.update(trailingUpdate.ref, trailingUpdate.data);
    }
    await wb.commit();
  }
}

async function deleteSubcollectionInChunks(batchId: string, subcollectionName: string) {
  while (true) {
    const snap = await getDocs(
      query(collection(db, 'batches', batchId, subcollectionName), limit(400))
    );
    if (snap.empty) break;
    const wb = writeBatch(db);
    snap.docs.forEach((d) => wb.delete(d.ref));
    await wb.commit();
    if (snap.size < 400) break;
  }
}

function PortalProviderInner({ children }: { children: React.ReactNode }) {
  const { showToast, dismissToast } = useToast();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const wasOfflineRef = useRef(false);
  // Staff docs whose first-login UID link write has already been attempted
  // this session (prevents duplicate writes while a snapshot is in flight).
  const uidLinkAttemptsRef = useRef<Set<string>>(new Set());
  const [isAdminAccount, setIsAdminAccount] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string>(PRIMARY_ADMIN_EMAIL.toLowerCase());
  const [pendingAdminInviteEmail, setPendingAdminInviteEmail] = useState('');
  const [adminAccessLoading, setAdminAccessLoading] = useState(true);
  const [staffCandidateBatches, setStaffCandidateBatches] = useState<Batch[]>([]);
  const [roleChecked, setRoleChecked] = useState(false);
  const [workspaceRoleOverride, setWorkspaceRoleOverride] = useState<'admin' | 'faculty' | null>(
    null
  );
  const [loginError, setLoginError] = useState<string | null>(null);

  const pendingIntentRef = useRef<'admin' | 'faculty' | null>(null);

  const [publicConfig, setPublicConfig] = useState<PortalPublicConfig>(DEFAULT_PORTAL_CONFIG);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);

  const [facultyList, setFacultyList] = useState<FacultyProfile[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [submissions, setSubmissions] = useState<ReviewSubmission[]>([]);
  const [evaluations, setEvaluations] = useState<FacultyEvaluation[]>([]);
  const [linkTokens, setLinkTokens] = useState<LinkToken[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [batchDataLoading, setBatchDataLoading] = useState(false);

  const [activeView, setActiveView] = useState<ViewId>('universal-board');
  const [previousView, setPreviousView] = useState<ViewId | null>(null);
  const [selectedReviewId, setSelectedReviewIdState] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentIdState] = useState<string | null>(null);

  const activeBatchIdRef = useRef<string | null>(activeBatchId);
  const selectedReviewIdRef = useRef<string | null>(selectedReviewId);
  const selectedStudentIdRef = useRef<string | null>(selectedStudentId);
  const activeViewRef = useRef<ViewId>(activeView);
  const portalHistoryDepthRef = useRef<number>(0);
  const isRestoringHistoryRef = useRef<boolean>(false);

  activeBatchIdRef.current = activeBatchId;
  selectedReviewIdRef.current = selectedReviewId;
  selectedStudentIdRef.current = selectedStudentId;
  activeViewRef.current = activeView;

  const setSelectedReviewId = useCallback((reviewId: string | null) => {
    selectedReviewIdRef.current = reviewId;
    setSelectedReviewIdState(reviewId);
  }, []);

  const setSelectedStudentId = useCallback((studentId: string | null) => {
    selectedStudentIdRef.current = studentId;
    setSelectedStudentIdState(studentId);
  }, []);

  const clearLoginError = useCallback(() => setLoginError(null), []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        showToast('Connection restored', 'success');
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      wasOfflineRef.current = true;
      showToast('You are offline — waiting for connection', 'warning');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [showToast]);

  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      const code = (err as AuthError)?.code ?? '';
      if (code && code !== 'auth/popup-closed-by-user') {
        setLoginError(formatFirebaseError(err, 'Google sign-in could not be completed.'));
      }
    });
  }, []);

  const reportListenerError = useCallback(
    (err: unknown, path: string) => {
      if (isOfflineError(err)) {
        console.warn(`Firestore listener offline (${path}):`, err);
        return;
      }
      console.error(
        'Firestore Listener Error:',
        JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
          path,
          userId: auth.currentUser?.uid ?? null,
        })
      );
      showToast(formatFirebaseError(err, `Unable to sync ${path}`), 'warning');
    },
    [showToast]
  );

  const writeAuditLog = useCallback(
    async (action: AuditActionType, batchId: string, reason: string, details: string) => {
      const actorEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
      if (!actorEmail) return;
      const id = `log_${Date.now()}_${createRandomToken(6)}`;
      try {
        await setDoc(doc(db, 'auditLogs', id), {
          id,
          batchId: batchId || '',
          action,
          actorEmail,
          reason: reason.slice(0, 600) || action,
          details: details.slice(0, 1000),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Audit log write skipped:', err);
      }
    },
    []
  );

  // Public institutional config listener
  useEffect(() => {
    const ref = doc(db, 'portalConfig', 'public');
    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setPublicConfig(snap.data() as PortalPublicConfig);
        }
      },
      (error) => {
        console.warn('Public config read issue:', error);
      }
    );
    return unsubscribe;
  }, []);

  // Auth listener & role resolution (Admin test mode + Batch-Admin-gated Staff access)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        setIsAdminAccount(false);
        setAdminAccessLoading(false);
        setStaffCandidateBatches([]);
        setWorkspaceRoleOverride(null);
        setRoleChecked(true);
        setActiveBatchId(null);
        setBatches([]);
        setFacultyList([]);
        setStudents([]);
        setReviews([]);
        setSubmissions([]);
        setEvaluations([]);
        setLinkTokens([]);
        setAuditLogs([]);
        return;
      }

      setRoleChecked(false);
      const email = (user.email ?? '').trim().toLowerCase();
      let storedIntent: 'admin' | 'faculty' | null = null;
      try {
        const raw = window.sessionStorage.getItem(LOGIN_INTENT_STORAGE_KEY);
        if (raw === 'admin' || raw === 'faculty') storedIntent = raw;
        window.sessionStorage.removeItem(LOGIN_INTENT_STORAGE_KEY);
      } catch {
        // ignore storage error
      }
      const intent = pendingIntentRef.current ?? storedIntent;
      pendingIntentRef.current = null;

      try {
        // There is exactly ONE admin at a time. adminSettings/access holds the
        // current admin email plus any pending successor invitation; it is the
        // same document firestore.rules checks for every admin permission.
        const bootstrapAdminEmail = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
        const accessRef = doc(db, 'adminSettings', 'access');
        // Start the staff-batch lookup immediately, in parallel with the admin
        // access read below. Staff accounts cannot read adminSettings/access
        // (security rules deny it), so serializing this behind that doomed
        // read added a full network round-trip to every first staff login -
        // painful on slow connections. If the access read proves this user is
        // the admin, the staff result is simply discarded.
        const staffBatchesPromise = email
          ? getDocs(
              query(
                collection(db, 'batches'),
                where('staffEmails', 'array-contains', email),
                where('adminSessionActive', '==', true),
                limit(25)
              )
            ).catch(() => null)
          : Promise.resolve(null);
        let currentAdminEmail = bootstrapAdminEmail;
        let pendingInviteEmail = '';
        let adminAccessResolved = false;
        try {
          const accessSnap = await getDoc(accessRef);
          adminAccessResolved = true;
          if (accessSnap.exists()) {
            const data = accessSnap.data() as {
              adminEmail?: unknown;
              pendingInviteEmail?: unknown;
            };
            currentAdminEmail =
              typeof data.adminEmail === 'string' && data.adminEmail.trim()
                ? data.adminEmail.trim().toLowerCase()
                : bootstrapAdminEmail;
            pendingInviteEmail =
              typeof data.pendingInviteEmail === 'string'
                ? data.pendingInviteEmail.trim().toLowerCase()
                : '';
          } else if (email === bootstrapAdminEmail) {
            // First sign-in of the bootstrap admin creates the single-seat
            // access document (allowed by rules only for this exact identity).
            await setDoc(accessRef, {
              adminEmail: email,
              pendingInviteEmail: '',
              pendingInviteInvitedByEmail: '',
              adminSessionExpiresAt: new Date(Date.now() + ADMIN_LEASE_MS),
              updatedByEmail: email,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          adminAccessResolved = false;
          console.warn('Unable to read admin access document:', err);
        }

        // Accept a pending admin invitation: the invited Google account becomes
        // the only admin and the previous admin loses access immediately.
        if (
          pendingInviteEmail &&
          pendingInviteEmail === email &&
          email !== currentAdminEmail
        ) {
          const previousAdminEmail = currentAdminEmail;
          try {
            await updateDoc(accessRef, {
              adminEmail: email,
              pendingInviteEmail: '',
              pendingInviteInvitedByEmail: '',
              adminSessionExpiresAt: new Date(Date.now() + ADMIN_LEASE_MS),
              updatedByEmail: email,
              updatedAt: serverTimestamp(),
            });
            currentAdminEmail = email;
            pendingInviteEmail = '';
            await writeAuditLog(
              'manage_admin',
              '',
              'Accepted admin invitation (single-seat transfer)',
              `${email} replaced ${previousAdminEmail}`
            );
          } catch (err) {
            console.warn('Unable to accept admin invitation:', err);
          }
        }
        setAdminEmail(currentAdminEmail);
        setPendingAdminInviteEmail(pendingInviteEmail);
        setAdminAccessLoading(false);

        // Admin access is derived from the signed-in identity only: the account
        // matching the single admin email. The /admins document is an audit
        // record, never an authorization source.
        const adminFlag = adminAccessResolved && currentAdminEmail === email && !!email;

        if (adminFlag) {
          try {
            await updateDoc(accessRef, {
              adminSessionExpiresAt: new Date(Date.now() + ADMIN_LEASE_MS),
              updatedByEmail: email,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            console.warn('Unable to activate the admin session:', err);
            setIsAdminAccount(false);
            setStaffCandidateBatches([]);
            setLoginError(
              isOfflineError(err)
                ? 'You appear to be offline. Reconnect to activate the admin session.'
                : 'Admin identity was verified, but the admin session could not be activated. Please retry.'
            );
            return;
          }

          await Promise.all([
            (async () => {
              try {
                const adminDocSnap = await getDoc(doc(db, 'admins', user.uid));
                if (!adminDocSnap.exists()) {
                  await setDoc(doc(db, 'admins', user.uid), {
                    uid: user.uid,
                    email,
                    displayName: user.displayName || 'Department Admin',
                    createdAt: serverTimestamp(),
                  });
                }
              } catch (err) {
                console.warn('Unable to write admin audit record:', err);
              }
            })(),
            (async () => {
              try {
                const configRef = doc(db, 'portalConfig', 'public');
                const configSnap = await getDoc(configRef);
                if (!configSnap.exists()) {
                  await setDoc(configRef, {
                    ...DEFAULT_PORTAL_CONFIG,
                    updatedAt: serverTimestamp(),
                  });
                }
              } catch (err) {
                console.warn('Unable to initialize portal config:', err);
              }
            })(),
            (async () => {
              // Activate every batch for this admin session: staff sign-in is only
              // permitted while the single admin is signed in and active.
              try {
                const myBatchesSnap = await getDocs(
                  query(collection(db, 'batches'), limit(200))
                );
                const inactiveBatches = myBatchesSnap.docs.filter(
                  (d) => (d.data() as Batch).adminSessionActive !== true
                );
                if (inactiveBatches.length > 0) {
                  const wb = writeBatch(db);
                  inactiveBatches.forEach((d) =>
                    wb.update(d.ref, {
                      adminSessionActive: true,
                      updatedAt: serverTimestamp(),
                    })
                  );
                  await wb.commit();
                }
              } catch (err) {
                console.warn('Unable to activate admin batches on sign-in:', err);
              }
            })(),
          ]);

          setIsAdminAccount(true);
          setStaffCandidateBatches([]);
          setWorkspaceRoleOverride('admin');
          setActiveView('universal-board');
          setActiveBatchId(null);
          void writeAuditLog('sign_in', '', 'Admin signed in via Google', email);
          return;
        }

        // Otherwise resolve Staff role scoped to batches where this email is listed
        // AND the batch's owning Admin is currently signed in active (adminSessionActive === true)
        const staffBatchesSnap = await staffBatchesPromise;
        const assignedBatches: Batch[] = staffBatchesSnap
          ? staffBatchesSnap.docs.map((d) => d.data() as Batch)
          : [];

        const activeAdminBatches = assignedBatches.filter(
          (b) => b.adminSessionActive === true
        );

        if (assignedBatches.length > 0 && activeAdminBatches.length === 0) {
          setIsAdminAccount(false);
          setStaffCandidateBatches([]);
          setLoginError(
            'Staff sign-in is paused while your Batch Administrator is inactive. Ask your administrator to enable Staff Login.'
          );
          return;
        }

        if (activeAdminBatches.length === 0) {
          setIsAdminAccount(false);
          setStaffCandidateBatches([]);
          setLoginError(
            pendingInviteEmail && pendingInviteEmail === email
              ? 'Your pending admin invitation could not be completed right now. Please try signing in again.'
              : intent === 'admin'
                ? adminAccessResolved
                  ? 'This Google account does not have Administrator access. Choose an authorized Admin account or sign in as Staff.'
                  : 'Admin access could not be verified right now. Check your internet connection and try again.'
                : 'This Google account is not registered as an active Staff evaluator for any batch.'
          );
          return;
        }

        setIsAdminAccount(false);
        setStaffCandidateBatches(activeAdminBatches);
        if (activeAdminBatches.length > 0) {
          setWorkspaceRoleOverride('faculty');
          setActiveView('faculty-dashboard');
          // Intentionally no audit-log write here: firestore.rules only allow
          // admins to create auditLogs, so a staff sign-in audit write always
          // failed - and awaiting it delayed first staff login by a full
          // (doomed) network round-trip on slow connections.
        }
      } catch (err) {
        console.error('Role resolution error:', err);
        setIsAdminAccount(false);
        setStaffCandidateBatches([]);
      } finally {
        setRoleChecked(true);
      }
    });

    return unsubscribe;
  }, [writeAuditLog]);

  // Renew a short-lived admin-active lease while the current admin is signed in.
  // If the tab/browser crashes, staff authorization naturally expires after ~3.5m.
  useEffect(() => {
    if (!isAdminAccount || !roleChecked) return;
    const email = (auth.currentUser?.email ?? '').trim().toLowerCase();
    const renewLease = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        await updateDoc(doc(db, 'adminSettings', 'access'), {
          adminSessionExpiresAt: new Date(Date.now() + ADMIN_LEASE_MS),
          updatedByEmail: email,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Unable to renew admin session lease:', err);
      }
    };
    const timer = window.setInterval(() => void renewLease(), 45 * 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void renewLease();
    };
    const onOnline = () => void renewLease();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, [isAdminAccount, roleChecked]);

  // Keep the single-admin access document live. If admin access is transferred
  // to another Google account, the previous admin's open session is locked out
  // immediately (firestore.rules already reject their writes at the same time).
  useEffect(() => {
    if (!auth.currentUser) return;
    const email = (auth.currentUser.email ?? '').trim().toLowerCase();
    const unsub = onSnapshot(
      doc(db, 'adminSettings', 'access'),
      (snap) => {
        const data = snap.exists()
          ? (snap.data() as { adminEmail?: unknown; pendingInviteEmail?: unknown })
          : null;
        const currentAdminEmail =
          data && typeof data.adminEmail === 'string' && data.adminEmail.trim()
            ? data.adminEmail.trim().toLowerCase()
            : PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
        const pendingInvite =
          data && typeof data.pendingInviteEmail === 'string'
            ? data.pendingInviteEmail.trim().toLowerCase()
            : '';
        setAdminEmail(currentAdminEmail);
        setPendingAdminInviteEmail(pendingInvite);
        setAdminAccessLoading(false);
        // A snapshot with the pre-acceptance state can arrive after this user
        // has just claimed the seat. It still shows them as the pending invite,
        // so never treat that stale snapshot as a transfer away from them.
        if (
          isAdminAccount &&
          email &&
          email !== currentAdminEmail &&
          pendingInvite !== email
        ) {
          setLoginError(
            'Admin access has been transferred to another Google account. This session is no longer an admin.'
          );
          setIsAdminAccount(false);
          void signOut(auth);
        }
      },
      (error) => {
        console.warn('Admin access subscription issue:', error);
        setAdminAccessLoading(false);
        if (isAdminAccount && 'code' in error && error.code === 'permission-denied') {
          setLoginError('Admin access has been transferred or revoked. This session is no longer an admin.');
          setIsAdminAccount(false);
          void signOut(auth);
        }
      }
    );
    return unsub;
  }, [firebaseUser?.uid, isAdminAccount]);

  const sendAdminInvite: PortalContextValue['sendAdminInvite'] = useCallback(
    async (rawEmail) => {
      const email = rawEmail.trim().toLowerCase();
      const actorEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        throw new Error('Enter a valid Google email address.');
      }
      if (email === adminEmail) {
        throw new Error('That email is already the current admin.');
      }
      const accessRef = doc(db, 'adminSettings', 'access');
      try {
        const snap = await getDoc(accessRef);
        if (!snap.exists()) {
          await setDoc(accessRef, {
            adminEmail,
            pendingInviteEmail: '',
            pendingInviteInvitedByEmail: '',
            adminSessionExpiresAt: new Date(Date.now() + ADMIN_LEASE_MS),
            updatedByEmail: actorEmail,
            updatedAt: serverTimestamp(),
          });
        }
        await updateDoc(accessRef, {
          pendingInviteEmail: email,
          pendingInviteInvitedByEmail: actorEmail,
          updatedByEmail: actorEmail,
          updatedAt: serverTimestamp(),
        });
        setPendingAdminInviteEmail(email);
        await writeAuditLog(
          'manage_admin',
          '',
          'Invited a new portal admin (single-seat transfer)',
          `${email} (invited by ${actorEmail})`
        );
        showToast(`Admin invitation sent to ${email}`, 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'adminSettings/access');
        throw err;
      }
    },
    [adminEmail, showToast, writeAuditLog]
  );

  const cancelAdminInvite: PortalContextValue['cancelAdminInvite'] = useCallback(async () => {
    const actorEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
    try {
      await updateDoc(doc(db, 'adminSettings', 'access'), {
        pendingInviteEmail: '',
        pendingInviteInvitedByEmail: '',
        updatedByEmail: actorEmail,
        updatedAt: serverTimestamp(),
      });
      setPendingAdminInviteEmail('');
      showToast('Admin invitation cancelled', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'adminSettings/access');
      throw err;
    }
  }, [showToast]);

  const authRole: AuthRole = useMemo(() => {
    if (!firebaseUser) return 'public';
    if (!roleChecked) return 'public';
    if (isAdminAccount) return 'admin';
    if (staffCandidateBatches.length > 0) return 'faculty';
    return 'unauthorized';
  }, [firebaseUser, roleChecked, isAdminAccount, staffCandidateBatches.length]);

  const activeWorkspaceRole: 'admin' | 'faculty' | null = useMemo(() => {
    if (authRole === 'public' || authRole === 'unauthorized') return null;
    if (workspaceRoleOverride === 'admin' && isAdminAccount) return 'admin';
    if (isAdminAccount) return 'admin';
    if (staffCandidateBatches.length > 0) return 'faculty';
    return null;
  }, [authRole, workspaceRoleOverride, isAdminAccount, staffCandidateBatches.length]);

  // Root listeners for authenticated Admin / Staff
  useEffect(() => {
    if (!authReady || !auth.currentUser || !roleChecked) return;
    if (authRole !== 'admin' && authRole !== 'faculty') return;

    const email = (auth.currentUser.email ?? '').trim().toLowerCase();
    setBatchesLoading(true);

    const batchesQuery = isAdminAccount
      ? query(collection(db, 'batches'), limit(200))
      : query(
          collection(db, 'batches'),
          where('staffEmails', 'array-contains', email),
          where('adminSessionActive', '==', true),
          limit(25)
        );

    const unsubBatches = onSnapshot(
      batchesQuery,
      (snap) => {
        const rawList = snap.docs.map((d) => d.data() as Batch);
        const list = (
          isAdminAccount ? rawList : rawList.filter((b) => b.adminSessionActive === true)
        ).sort((a, b) => b.startYear - a.startYear || a.name.localeCompare(b.name));

        setBatches(list);
        if (!isAdminAccount) {
          setStaffCandidateBatches(list);
        }
        setBatchesLoading(false);
      },
      (err) => {
        setBatchesLoading(false);
        reportListenerError(err, 'batches');
      }
    );

    let unsubLinks = () => {};
    let unsubAudit = () => {};

    if (isAdminAccount) {
      unsubLinks = onSnapshot(
        query(collection(db, 'linkTokens'), limit(200)),
        (snap) => {
          setLinkTokens(snap.docs.map((d) => d.data() as LinkToken));
        },
        (err) => reportListenerError(err, 'linkTokens')
      );

      unsubAudit = onSnapshot(
        query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => {
          setAuditLogs(snap.docs.map((d) => d.data() as AuditLogEntry));
        },
        (err) => reportListenerError(err, 'auditLogs')
      );
    }

    return () => {
      unsubBatches();
      unsubLinks();
      unsubAudit();
    };
  }, [authReady, roleChecked, authRole, isAdminAccount, reportListenerError]);

  // Auto-select first active batch for Staff if none selected
  useEffect(() => {
    if (activeWorkspaceRole === 'faculty' && batches.length > 0) {
      if (!activeBatchId || !batches.some((b) => b.id === activeBatchId)) {
        const firstActive = batches.find((b) => b.status === 'active') ?? batches[0];
        setActiveBatchId(firstActive.id);
      }
    }
  }, [activeWorkspaceRole, activeBatchId, batches]);

  // Active batch subcollection listeners (Batch -> Staff / Students / Reviews / Submissions / Evaluations)
  useEffect(() => {
    if (!authReady || !auth.currentUser || !activeBatchId) {
      setFacultyList([]);
      setStudents([]);
      setReviews([]);
      setSubmissions([]);
      setEvaluations([]);
      return;
    }
    if (authRole !== 'admin' && authRole !== 'faculty') return;

    setBatchDataLoading(true);
    const email = (auth.currentUser.email ?? '').trim().toLowerCase();

    const staffQuery = isAdminAccount
      ? query(collection(db, 'batches', activeBatchId, 'staff'), limit(7))
      : query(
          collection(db, 'batches', activeBatchId, 'staff'),
          where('email', '==', email),
          limit(1)
        );

    const unsubStaff = onSnapshot(
      staffQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as FacultyProfile)
          .sort((a, b) => a.id.localeCompare(b.id));
        setFacultyList(list);

        // Link staff UID on first login if missing. Attempt only once per
        // staff doc per session: repeated snapshot emissions while the write
        // is still in flight (slow connection) must not queue duplicates.
        if (!isAdminAccount && list[0] && !list[0].uid && auth.currentUser) {
          const linkKey = `${activeBatchId}:${list[0].id}`;
          if (!uidLinkAttemptsRef.current.has(linkKey)) {
            uidLinkAttemptsRef.current.add(linkKey);
            void updateDoc(doc(db, 'batches', activeBatchId, 'staff', list[0].id), {
              uid: auth.currentUser.uid,
              updatedAt: serverTimestamp(),
            }).catch(() => {
              uidLinkAttemptsRef.current.delete(linkKey);
            });
          }
        }
      },
      (err) => reportListenerError(err, `batches/${activeBatchId}/staff`)
    );

    const unsubStudents = onSnapshot(
      query(collection(db, 'batches', activeBatchId, 'students'), limit(500)),
      (snap) => {
        // Merge only changed docs (keeps lag low when many staff are active):
        // unchanged students retain identity and no full re-map occurs.
        setStudents((prev) => {
          const merged = mergeSnapshotChanges<Student>(prev, snap.docChanges());
          return merged === prev
            ? prev
            : merged.sort((a, b) => a.regNo.localeCompare(b.regNo, undefined, { numeric: true }));
        });
        setBatchDataLoading(false);
      },
      (err) => {
        setBatchDataLoading(false);
        reportListenerError(err, `batches/${activeBatchId}/students`);
      }
    );

    const unsubReviews = onSnapshot(
      query(collection(db, 'batches', activeBatchId, 'reviews'), orderBy('order', 'asc'), limit(100)),
      (snap) => {
        setReviews((prev) => {
          const merged = mergeSnapshotChanges<Review>(prev, snap.docChanges());
          return merged === prev ? prev : merged.sort((a, b) => a.order - b.order);
        });
      },
      (err) => reportListenerError(err, `batches/${activeBatchId}/reviews`)
    );

    const unsubSubmissions = onSnapshot(
      query(collection(db, 'batches', activeBatchId, 'submissions'), limit(1000)),
      (snap) => {
        setSubmissions((prev) => mergeSnapshotChanges<ReviewSubmission>(prev, snap.docChanges()));
      },
      (err) => reportListenerError(err, `batches/${activeBatchId}/submissions`)
    );

    const evalQuery = isAdminAccount
      ? query(collection(db, 'batches', activeBatchId, 'evaluations'), limit(1500))
      : query(
          collection(db, 'batches', activeBatchId, 'evaluations'),
          where('facultyEmail', '==', email),
          limit(1500)
        );

    const unsubEvaluations = onSnapshot(
      evalQuery,
      (snap) => {
        // Incremental merge: when five staff evaluate in parallel, each save
        // merges one document here instead of re-mapping the whole
        // collection, and untouched evaluations keep object identity (so
        // open grading forms are not reset by a colleague's save).
        setEvaluations((prev) =>
          mergeSnapshotChanges<FacultyEvaluation>(prev, snap.docChanges())
        );
      },
      (err) => reportListenerError(err, `batches/${activeBatchId}/evaluations`)
    );

    return () => {
      unsubStaff();
      unsubStudents();
      unsubReviews();
      unsubSubmissions();
      unsubEvaluations();
    };
  }, [authReady, firebaseUser?.uid, activeBatchId, authRole, isAdminAccount, reportListenerError]);

  // Keep selectedReviewId valid when switching batches
  useEffect(() => {
    if (reviews.length === 0) {
      setSelectedReviewId(null);
      return;
    }
    if (!selectedReviewId || !reviews.some((r) => r.id === selectedReviewId)) {
      setSelectedReviewId(reviews[0].id);
    }
  }, [reviews, selectedReviewId]);

  const activeBatch = useMemo(
    () => batches.find((b) => b.id === activeBatchId) ?? null,
    [batches, activeBatchId]
  );

  // Sync active staff display names onto the batch & its single QR link token (no PII)
  const syncedGuideSigRef = useRef<string>('');
  useEffect(() => {
    if (!authReady || !isAdminAccount || !activeBatch || batchDataLoading) return;
    const expectedNames = Array.from(
      new Set(
        facultyList
          .filter((f) => f.active)
          .map((f) => f.name.trim())
          .filter(Boolean)
      )
    ).slice(0, MAX_FACULTY_SLOTS);
    const sig = `${activeBatch.id}|${activeBatch.registrationLinkToken}|${expectedNames.join('|')}`;
    const currentBatchNames = activeBatch.activeGuideNames;
    const regTokenDoc = activeBatch.registrationLinkToken
      ? linkTokens.find((t) => t.token === activeBatch.registrationLinkToken)
      : undefined;

    const batchNeedsSync =
      currentBatchNames === undefined ||
      JSON.stringify(currentBatchNames) !== JSON.stringify(expectedNames);
    const tokenNeedsSync = Boolean(
      regTokenDoc &&
        (regTokenDoc.guideNames === undefined ||
          JSON.stringify(regTokenDoc.guideNames) !== JSON.stringify(expectedNames))
    );

    if (!batchNeedsSync && !tokenNeedsSync) {
      syncedGuideSigRef.current = sig;
      return;
    }
    if (syncedGuideSigRef.current === sig) return;
    syncedGuideSigRef.current = sig;

    const wb = writeBatch(db);
    if (batchNeedsSync) {
      wb.update(doc(db, 'batches', activeBatch.id), {
        activeGuideNames: expectedNames,
        updatedAt: serverTimestamp(),
      });
    }
    if (tokenNeedsSync && regTokenDoc) {
      wb.update(doc(db, 'linkTokens', regTokenDoc.token), {
        guideNames: expectedNames,
        updatedAt: serverTimestamp(),
      });
    }
    void wb.commit().catch((err) => {
      syncedGuideSigRef.current = '';
      console.warn('Unable to sync active guide names:', err);
    });
  }, [authReady, isAdminAccount, activeBatch, batchDataLoading, facultyList, linkTokens]);

  const matchedFaculty = useMemo(() => {
    if (!firebaseUser?.email) return null;
    const email = firebaseUser.email.trim().toLowerCase();
    return (
      facultyList.find(
        (f) => f.active && f.email.trim().toLowerCase() === email
      ) ?? null
    );
  }, [facultyList, firebaseUser?.email]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('link') || params.has('qr')) return;

    if (!activeWorkspaceRole) {
      portalHistoryDepthRef.current = 0;
      return;
    }

    const rootView: ViewId =
      activeWorkspaceRole === 'admin' ? 'universal-board' : 'faculty-dashboard';
    const currentView = activeViewRef.current || rootView;
    portalHistoryDepthRef.current = 0;

    try {
      window.history.replaceState(
        {
          pempPortal: true,
          view: currentView,
          batchId: activeBatchIdRef.current,
          studentId: selectedStudentIdRef.current,
          reviewId: selectedReviewIdRef.current,
          depth: 0,
        },
        ''
      );
    } catch {
      // ignore history API restriction
    }

    const handlePopState = (e: PopStateEvent) => {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has('link') || urlParams.has('qr')) return;

      const state = e.state as {
        pempPortal?: boolean;
        view?: ViewId;
        batchId?: string | null;
        studentId?: string | null;
        reviewId?: string | null;
        depth?: number;
      } | null;

      isRestoringHistoryRef.current = true;
      try {
        if (state?.pempPortal && state.view) {
          portalHistoryDepthRef.current =
            typeof state.depth === 'number' ? Math.max(0, state.depth) : 0;

          if (state.batchId !== undefined) {
            if (activeWorkspaceRole === 'admin' || state.batchId !== null) {
              activeBatchIdRef.current = state.batchId;
              setActiveBatchId(state.batchId);
            }
          }
          if (state.studentId !== undefined) {
            selectedStudentIdRef.current = state.studentId;
            setSelectedStudentIdState(state.studentId);
          }
          if (state.reviewId !== undefined) {
            selectedReviewIdRef.current = state.reviewId;
            setSelectedReviewIdState(state.reviewId);
          }
          activeViewRef.current = state.view;
          setActiveView(state.view);
        } else {
          // Keep mobile/hardware back grounded cleanly inside the portal root instead of hitting stale OAuth/idle entries
          portalHistoryDepthRef.current = 0;
          if (activeWorkspaceRole === 'admin') {
            activeBatchIdRef.current = null;
            setActiveBatchId(null);
          }
          activeViewRef.current = rootView;
          setActiveView(rootView);
          try {
            window.history.replaceState(
              {
                pempPortal: true,
                view: rootView,
                batchId: activeWorkspaceRole === 'admin' ? null : activeBatchIdRef.current,
                studentId: selectedStudentIdRef.current,
                reviewId: selectedReviewIdRef.current,
                depth: 0,
              },
              ''
            );
          } catch {
            // ignore history API restriction
          }
        }
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      } finally {
        isRestoringHistoryRef.current = false;
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeWorkspaceRole]);

  const selectBatch = useCallback(
    (batchId: string | null) => {
      activeBatchIdRef.current = batchId;
      setActiveBatchId(batchId);
      setSelectedReviewId(null);
      setSelectedStudentId(null);
      if (!batchId) {
        setPreviousView(null);
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    },
    [setSelectedReviewId, setSelectedStudentId]
  );

  const navigate = useCallback(
    (view: ViewId, options?: NavigateOptions) => {
      const nextBatchId =
        options && 'batchId' in options
          ? (options.batchId ?? null)
          : activeBatchIdRef.current;
      const nextStudentId =
        options && 'studentId' in options
          ? (options.studentId ?? null)
          : selectedStudentIdRef.current;
      const nextReviewId =
        options && 'reviewId' in options
          ? (options.reviewId ?? null)
          : selectedReviewIdRef.current;

      if (options && 'batchId' in options && nextBatchId !== activeBatchIdRef.current) {
        activeBatchIdRef.current = nextBatchId;
        setActiveBatchId(nextBatchId);
      }
      if (options && 'studentId' in options && nextStudentId !== selectedStudentIdRef.current) {
        selectedStudentIdRef.current = nextStudentId;
        setSelectedStudentIdState(nextStudentId);
      }
      if (options && 'reviewId' in options && nextReviewId !== selectedReviewIdRef.current) {
        selectedReviewIdRef.current = nextReviewId;
        setSelectedReviewIdState(nextReviewId);
      }

      const prevView = activeViewRef.current;
      activeViewRef.current = view;

      setActiveView((curr) => {
        if (curr !== view && curr !== 'admin-settings' && curr !== 'audit-log') {
          setPreviousView(curr);
        }
        return view;
      });

      if (
        typeof window !== 'undefined' &&
        !isRestoringHistoryRef.current &&
        prevView !== view
      ) {
        const params = new URLSearchParams(window.location.search);
        if (!params.has('link') && !params.has('qr')) {
          portalHistoryDepthRef.current += 1;
          try {
            window.history.pushState(
              {
                pempPortal: true,
                view,
                batchId: nextBatchId,
                studentId: nextStudentId,
                reviewId: nextReviewId,
                depth: portalHistoryDepthRef.current,
              },
              ''
            );
          } catch {
            // ignore history API restriction
          }
        }
      }

      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    },
    []
  );

  const goBack = useCallback(() => {
    if (typeof window !== 'undefined' && portalHistoryDepthRef.current > 0) {
      window.history.back();
      return;
    }

    if (activeView === 'faculty-evaluate') {
      navigate('faculty-dashboard');
      return;
    }
    if (activeView === 'admin-settings' || activeView === 'audit-log') {
      if (activeBatchId) {
        const target =
          previousView &&
          previousView !== 'universal-board' &&
          previousView !== 'admin-settings' &&
          previousView !== 'audit-log'
            ? previousView
            : 'batch-overview';
        navigate(target);
      } else {
        navigate('universal-board');
      }
      return;
    }
    if (activeView === 'batch-overview') {
      selectBatch(null);
      navigate('universal-board');
      return;
    }
    if (activeBatchId) {
      navigate('batch-overview');
      return;
    }
    navigate('universal-board');
  }, [activeBatchId, activeView, navigate, previousView, selectBatch]);

  const signInWithGoogle = useCallback(
    async (intent: 'admin' | 'faculty') => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setLoginError('You appear to be offline. Reconnect to sign in with Google.');
        return;
      }
      setLoginError(null);
      pendingIntentRef.current = intent;
      try {
        await signInWithPopup(auth, googleProvider);
      } catch (err) {
        const code = (err as AuthError)?.code ?? '';
        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment'
        ) {
          try {
            window.sessionStorage.setItem(LOGIN_INTENT_STORAGE_KEY, intent);
          } catch {
            // ignore storage error
          }
          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirectErr) {
            pendingIntentRef.current = null;
            setLoginError(
              formatFirebaseError(
                redirectErr,
                'Popup was blocked. Enable popups for this site and try again.'
              )
            );
            return;
          }
        }
        pendingIntentRef.current = null;
        if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          setLoginError(formatFirebaseError(err, 'Unable to complete Google sign-in.'));
        }
      }
    },
    []
  );

  // Plain email+password sign-in for staff test accounts. The UI form is
  // rendered only on the staging build (deploymentProjectId check in
  // LandingPageView); role resolution afterwards is identical to Google
  // sign-in (roster staff match + admin-session lease). The live build
  // never shows this form, and live rules remain Google-only.
  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setLoginError('You appear to be offline. Reconnect to sign in.');
      return;
    }
    setLoginError(null);
    pendingIntentRef.current = 'faculty';
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      pendingIntentRef.current = null;
      setLoginError(formatFirebaseError(err, 'Unable to complete staff sign-in.'));
    }
  }, []);

  const signOutAccount = useCallback(async () => {
    if (isAdminAccount) {
      try {
        await updateDoc(doc(db, 'adminSettings', 'access'), {
          adminSessionExpiresAt: new Date(0),
          updatedByEmail: firebaseUser?.email?.trim().toLowerCase() || '',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        // The lease will expire automatically if this best-effort revoke fails.
        console.warn('Could not revoke admin session lease on sign-out:', err);
      }
    }
    try {
      if (isAdminAccount && batches.length > 0) {
        const wb = writeBatch(db);
        batches.forEach((b) => {
          wb.update(doc(db, 'batches', b.id), {
            adminSessionActive: false,
            updatedAt: serverTimestamp(),
          });
        });
        await wb.commit();
      }
    } catch (err) {
      console.warn('Could not pause batch admin sessions on sign-out:', err);
    }

    await writeAuditLog(
      'sign_out',
      activeBatchId ?? '',
      'User signed out',
      firebaseUser?.email || ''
    );
    await signOut(auth);
  }, [activeBatchId, batches, firebaseUser?.email, isAdminAccount, writeAuditLog]);

  const syncPortalPublicCounts = useCallback(
    async (batchCountDelta = 0) => {
      const nextBatchCount = Math.max(
        0,
        batches.filter((b) => b.status === 'active').length + batchCountDelta
      );
      try {
        await updateDoc(doc(db, 'portalConfig', 'public'), {
          activeBatchCount: Math.min(200, nextBatchCount),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }
    },
    [batches]
  );

  // Batch CRUD
  const createBatch: PortalContextValue['createBatch'] = useCallback(
    async (payload) => {
      const user = auth.currentUser;
      const actorEmail = user?.email?.trim().toLowerCase() || '';
      if (!user || !actorEmail) {
        throw new Error('Authenticated admin session required.');
      }

      const slug = sanitizeFirestoreId(payload.name);
      const id = batches.some((b) => b.id === slug)
        ? `${slug}_${createRandomToken(4).toLowerCase()}`
        : slug;
      const token = createRandomToken(28);

      try {
        const wb = writeBatch(db);
        wb.set(doc(db, 'batches', id), {
          id,
          name: payload.name.trim(),
          program: payload.program.trim() || 'M.Sc. Data Science',
          startYear: payload.startYear,
          endYear: payload.endYear,
          status: 'active',
          description: payload.description.trim(),
          ownerAdminUid: user.uid,
          ownerAdminEmail: actorEmail,
          adminSessionActive: true,
          evaluationOpen: false,
          staffEmails: [],
          activeGuideNames: [],
          studentCount: 0,
          reviewCount: 0,
          registrationLinkOpen: false,
          registrationLinkToken: token,
          activeQrReviewId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        wb.set(doc(db, 'linkTokens', token), {
          token,
          batchId: id,
          batchName: payload.name.trim(),
          mode: 'registration',
          reviewId: '',
          reviewTitle: '',
          isOpen: false,
          guideNames: [],
          expiresAtIso: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          createdByEmail: actorEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await wb.commit();
        await syncPortalPublicCounts(1);
        await writeAuditLog('manage_batch', id, 'Created academic batch', payload.name.trim());
        showToast(`Batch "${payload.name.trim()}" created`, 'success');
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `batches/${id}`);
      }
    },
    [batches, showToast, syncPortalPublicCounts, writeAuditLog]
  );

  const updateBatch: PortalContextValue['updateBatch'] = useCallback(
    async (batchId, payload) => {
      const existingBatch = batches.find((b) => b.id === batchId);
      try {
        const wb = writeBatch(db);
        wb.update(doc(db, 'batches', batchId), {
          name: payload.name.trim(),
          program: payload.program.trim(),
          startYear: payload.startYear,
          endYear: payload.endYear,
          status: payload.status,
          description: payload.description.trim(),
          updatedAt: serverTimestamp(),
        });
        if (existingBatch?.registrationLinkToken) {
          wb.update(doc(db, 'linkTokens', existingBatch.registrationLinkToken), {
            batchName: payload.name.trim(),
            updatedAt: serverTimestamp(),
          });
        }
        await wb.commit();
        await syncPortalPublicCounts(0);
        await writeAuditLog('manage_batch', batchId, 'Updated batch details', payload.name.trim());
        showToast('Batch updated', 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}`);
      }
    },
    [batches, showToast, syncPortalPublicCounts, writeAuditLog]
  );

  const deleteBatch: PortalContextValue['deleteBatch'] = useCallback(
    async (batchId) => {
      const target = batches.find((b) => b.id === batchId);
      try {
        const subcollections = ['staff', 'students', 'reviews', 'submissions', 'evaluations'] as const;
        for (const sub of subcollections) {
          await deleteSubcollectionInChunks(batchId, sub);
        }
        const batchTokenRefs = linkTokens
          .filter((t) => t.batchId === batchId)
          .map((t) => doc(db, 'linkTokens', t.token));
        await commitDocDeletesInChunks(batchTokenRefs);
        await deleteDoc(doc(db, 'batches', batchId));
        if (activeBatchId === batchId) {
          setActiveBatchId(null);
          setActiveView('universal-board');
        }
        await syncPortalPublicCounts(target?.status === 'active' ? -1 : 0);
        await writeAuditLog('manage_batch', batchId, 'Deleted academic batch', target?.name || batchId);
        showToast('Batch removed', 'info');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `batches/${batchId}`);
      }
    },
    [activeBatchId, batches, linkTokens, showToast, syncPortalPublicCounts, writeAuditLog]
  );

  // Per-review evaluation gate: admin chooses WHICH review to open for
  // staff marking. The batch-level evaluationOpen flag is kept as a mirror
  // (true while any review is open) for board/header displays.
  const toggleReviewEvaluationOpen: PortalContextValue['toggleReviewEvaluationOpen'] = useCallback(
    async (batchId, reviewId, isOpen) => {
      const targetReview = reviews.find((r) => r.id === reviewId);
      const targetBatch = batches.find((b) => b.id === batchId);
      try {
        const anyOpen = reviews
          .filter((r) => r.batchId === batchId)
          .some((r) => (r.id === reviewId ? isOpen : r.evaluationOpen === true));
        const wb = writeBatch(db);
        wb.update(doc(db, 'batches', batchId, 'reviews', reviewId), {
          evaluationOpen: isOpen,
          updatedAt: serverTimestamp(),
        });
        wb.update(doc(db, 'batches', batchId), {
          evaluationOpen: anyOpen,
          updatedAt: serverTimestamp(),
        });
        await wb.commit();
        await writeAuditLog(
          'manage_review',
          batchId,
          isOpen ? 'Turned ON staff mark evaluation' : 'Turned OFF staff mark evaluation',
          `${targetReview?.title || reviewId} · ${targetBatch?.name || batchId}`
        );
        showToast(
          isOpen
            ? `Evaluation ON for ${targetReview?.title || 'review'}`
            : `Evaluation OFF for ${targetReview?.title || 'review'}`,
          isOpen ? 'success' : 'info'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}/reviews/${reviewId}`);
      }
    },
    [batches, reviews, showToast, writeAuditLog]
  );

  const toggleBatchAdminSession: PortalContextValue['toggleBatchAdminSession'] = useCallback(
    async (batchId, isActive) => {
      const target = batches.find((b) => b.id === batchId);
      try {
        await updateDoc(doc(db, 'batches', batchId), {
          adminSessionActive: isActive,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'manage_batch',
          batchId,
          isActive ? 'Activated batch staff sign-in access' : 'Paused batch staff sign-in access',
          target?.name || batchId
        );
        showToast(
          isActive ? 'Batch staff login enabled' : 'Batch staff login paused',
          isActive ? 'success' : 'info'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}`);
      }
    },
    [batches, showToast, writeAuditLog]
  );

  // Unified Single Batch QR & Link Configuration
  const configureBatchQrLink: PortalContextValue['configureBatchQrLink'] = useCallback(
    async (batchId, config) => {
      const target = batches.find((b) => b.id === batchId);
      if (!target) return;
      const actorEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
      const oldToken = target.registrationLinkToken;
      const token = config.regenerateToken || !oldToken ? createRandomToken(28) : oldToken;

      const batchReviews = reviews.filter((r) => r.batchId === batchId);
      const targetReview =
        config.mode === 'review' && config.reviewId
          ? batchReviews.find((r) => r.id === config.reviewId) ?? null
          : null;
      const effectiveMode: 'registration' | 'review' = targetReview ? 'review' : 'registration';
      const selectedReviewIdValue = targetReview ? targetReview.id : '';
      const activeReviewIdValue = config.isOpen ? selectedReviewIdValue : '';

      // Registration safety gate, stamped onto the QR token so the student
      // intake can decide without listing reviews (students cannot list
      // them): a Pending student may register + submit in ONE session only
      // when this is the batch's only review or its earliest review. For
      // later reviews (3rd/4th/5th...) registration must be completed
      // first, as a separate step, before the review form unlocks.
      const minReviewOrder =
        batchReviews.length > 0 ? Math.min(...batchReviews.map((r) => r.order)) : 0;
      const inlineRegistrationAllowed =
        effectiveMode === 'review' && targetReview
          ? batchReviews.length <= 1 || targetReview.order === minReviewOrder
          : false;
      const reviewCount = batchReviews.length;

      const guideNames =
        activeBatchId === batchId
          ? Array.from(
              new Set(
                facultyList
                  .filter((f) => f.active)
                  .map((f) => f.name.trim())
                  .filter(Boolean)
              )
            ).slice(0, MAX_FACULTY_SLOTS)
          : (target.activeGuideNames ?? []).slice(0, MAX_FACULTY_SLOTS);

      try {
        const wb = writeBatch(db);
        wb.update(doc(db, 'batches', batchId), {
          registrationLinkOpen: config.isOpen,
          registrationLinkToken: token,
          activeQrReviewId: selectedReviewIdValue,
          activeGuideNames: guideNames,
          updatedAt: serverTimestamp(),
        });

        // Update review open states so only the active QR review (if ON) accepts submissions
        batchReviews.forEach((r) => {
          const shouldBeOpen = Boolean(activeReviewIdValue && r.id === activeReviewIdValue);
          if (r.submissionLinkOpen !== shouldBeOpen || (shouldBeOpen && r.status !== 'published')) {
            wb.update(doc(db, 'batches', batchId, 'reviews', r.id), {
              submissionLinkOpen: shouldBeOpen,
              ...(shouldBeOpen ? { status: 'published' as const } : {}),
              updatedAt: serverTimestamp(),
            });
          }
          // Close any legacy per-review linkToken docs so old QRs cannot bypass the single QR
          if (r.submissionLinkToken && r.submissionLinkToken !== token) {
            const legacyTokenDoc = linkTokens.find((t) => t.token === r.submissionLinkToken);
            if (legacyTokenDoc && legacyTokenDoc.isOpen) {
              wb.update(doc(db, 'linkTokens', r.submissionLinkToken), {
                isOpen: false,
                updatedAt: serverTimestamp(),
              });
            }
          }
        });

        if (config.regenerateToken && oldToken && oldToken !== token) {
          wb.delete(doc(db, 'linkTokens', oldToken));
        }

        const tokenExists = !config.regenerateToken && linkTokens.some((t) => t.token === token);
        if (tokenExists) {
          wb.update(doc(db, 'linkTokens', token), {
            batchName: target.name,
            mode: effectiveMode,
            reviewId: selectedReviewIdValue,
            reviewTitle: targetReview?.title ?? '',
            isOpen: config.isOpen,
            guideNames,
            reviewCount,
            inlineRegistrationAllowed,
            updatedAt: serverTimestamp(),
          });
        } else {
          wb.set(doc(db, 'linkTokens', token), {
            token,
            batchId,
            batchName: target.name,
            mode: effectiveMode,
            reviewId: selectedReviewIdValue,
            reviewTitle: targetReview?.title ?? '',
            isOpen: config.isOpen,
            guideNames,
            reviewCount,
            inlineRegistrationAllowed,
            expiresAtIso: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
            createdByEmail: actorEmail,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await wb.commit();
        const targetLabel = targetReview ? targetReview.title : 'Registration Only';
        await writeAuditLog(
          'toggle_link',
          batchId,
          config.regenerateToken
            ? `Regenerated Single Batch QR (${targetLabel})`
            : config.isOpen
            ? `Activated Single Batch QR → ${targetLabel}`
            : `Turned OFF Single Batch QR (${targetLabel})`,
          target.name
        );
        showToast(
          config.regenerateToken
            ? 'Batch QR & link regenerated'
            : config.isOpen
            ? `Batch QR ON · Serving ${targetLabel}`
            : 'Batch QR turned OFF',
          config.isOpen ? 'success' : 'info'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}`);
      }
    },
    [activeBatchId, batches, facultyList, linkTokens, reviews, showToast, writeAuditLog]
  );

  const toggleBatchRegistrationLink: PortalContextValue['toggleBatchRegistrationLink'] =
    useCallback(
      async (batchId, isOpen, regenerateToken = false) => {
        const target = batches.find((b) => b.id === batchId);
        const activeReviewId = target?.activeQrReviewId || '';
        await configureBatchQrLink(batchId, {
          isOpen,
          mode: activeReviewId ? 'review' : 'registration',
          reviewId: activeReviewId || undefined,
          regenerateToken,
        });
      },
      [batches, configureBatchQrLink]
    );

  const toggleReviewSubmissionLink: PortalContextValue['toggleReviewSubmissionLink'] =
    useCallback(
      async (batchId, reviewId, isOpen, regenerateToken = false) => {
        await configureBatchQrLink(batchId, {
          isOpen,
          mode: isOpen ? 'review' : 'registration',
          reviewId: isOpen ? reviewId : undefined,
          regenerateToken,
        });
      },
      [configureBatchQrLink]
    );

  // Student CRUD
  const createStudent: PortalContextValue['createStudent'] = useCallback(
    async (batchId, payload) => {
      const regNo = normalizeRegNo(payload.regNo);
      if (!isValidRegNo(regNo)) throw new Error(REG_NO_ERROR);
      const email = payload.email.trim().toLowerCase();
      const id = sanitizeFirestoreId(regNo);
      if (students.some((s) => s.id === id || s.email.toLowerCase() === email)) {
        throw new Error('A student with this Registration Number or Email already exists in this batch.');
      }

      try {
        const wb = writeBatch(db);
        wb.set(doc(db, 'batches', batchId, 'students', id), {
          id,
          batchId,
          regNo,
          name: payload.name.trim(),
          email,
          mobile: payload.mobile.trim(),
          projectTitle: payload.projectTitle.trim(),
          projectDomain: payload.projectDomain.trim(),
          guideName: payload.guideName.trim() || 'None',
          registrationStatus: payload.registrationStatus ?? 'Pending',
          registeredAt:
            payload.registrationStatus === 'Registered' ? serverTimestamp() : null,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        wb.update(doc(db, 'batches', batchId), {
          studentCount: students.length + 1,
          updatedAt: serverTimestamp(),
        });
        await wb.commit();
        await writeAuditLog('manage_student', batchId, 'Added student profile', `${regNo} · ${payload.name.trim()}`);
        showToast(`Student ${regNo} added`, 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `batches/${batchId}/students/${id}`);
      }
    },
    [showToast, students, writeAuditLog]
  );

  const updateStudent: PortalContextValue['updateStudent'] = useCallback(
    async (batchId, studentId, payload) => {
      const regNo = normalizeRegNo(payload.regNo);
      if (!isValidRegNo(regNo)) {
        showToast(REG_NO_ERROR, 'warning');
        return;
      }
      try {
        await updateDoc(doc(db, 'batches', batchId, 'students', studentId), {
          regNo,
          name: payload.name.trim(),
          email: payload.email.trim().toLowerCase(),
          mobile: payload.mobile.trim(),
          projectTitle: payload.projectTitle.trim(),
          projectDomain: payload.projectDomain.trim(),
          guideName: payload.guideName.trim() || 'None',
          registrationStatus: payload.registrationStatus,
          active: payload.active,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'manage_student',
          batchId,
          'Updated student profile',
          `${regNo} · ${payload.name.trim()}`
        );
        showToast('Student profile updated', 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}/students/${studentId}`);
      }
    },
    [showToast, writeAuditLog]
  );

  const deleteStudent: PortalContextValue['deleteStudent'] = useCallback(
    async (batchId, studentId) => {
      const target = students.find((s) => s.id === studentId);
      try {
        const refs = [
          doc(db, 'batches', batchId, 'students', studentId),
          ...submissions
            .filter((s) => s.studentId === studentId)
            .map((s) => doc(db, 'batches', batchId, 'submissions', s.id)),
          ...evaluations
            .filter((e) => e.studentId === studentId)
            .map((e) => doc(db, 'batches', batchId, 'evaluations', e.id)),
        ];
        await commitDocDeletesInChunks(refs, {
          ref: doc(db, 'batches', batchId),
          data: {
            studentCount: Math.max(0, students.length - 1),
            updatedAt: serverTimestamp(),
          },
        });
        await writeAuditLog(
          'manage_student',
          batchId,
          'Deleted student profile',
          target ? `${target.regNo} · ${target.name}` : studentId
        );
        showToast('Student removed', 'info');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `batches/${batchId}/students/${studentId}`);
      }
    },
    [evaluations, showToast, students, submissions, writeAuditLog]
  );

  const importStudentsBatch: PortalContextValue['importStudentsBatch'] = useCallback(
    async (batchId, drafts) => {
      const existingEmails = new Set(students.map((s) => s.email.toLowerCase()));
      const existingIds = new Set(students.map((s) => s.id));
      const toCreate = drafts.filter((d) => {
        if (!isValidRegNo(normalizeRegNo(d.regNo))) return false;
        const id = sanitizeFirestoreId(normalizeRegNo(d.regNo));
        return !existingEmails.has(d.email.toLowerCase()) && !existingIds.has(id);
      });
      if (toCreate.length === 0) return 0;

      try {
        const chunkSize = 200;
        for (let i = 0; i < toCreate.length; i += chunkSize) {
          const chunk = toCreate.slice(i, i + chunkSize);
          const wb = writeBatch(db);
          chunk.forEach((item) => {
            const id = sanitizeFirestoreId(item.regNo);
            wb.set(doc(db, 'batches', batchId, 'students', id), {
              id,
              batchId,
              regNo: normalizeRegNo(item.regNo),
              name: item.name.trim(),
              email: item.email.trim().toLowerCase(),
              mobile: item.mobile.trim(),
              projectTitle: item.projectTitle.trim(),
              projectDomain: item.projectDomain.trim(),
              guideName: item.guideName.trim() || 'None',
              registrationStatus: 'Pending',
              registeredAt: null,
              active: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
          if (i + chunkSize >= toCreate.length) {
            wb.update(doc(db, 'batches', batchId), {
              studentCount: students.length + toCreate.length,
              updatedAt: serverTimestamp(),
            });
          }
          await wb.commit();
        }
        await writeAuditLog(
          'import_students',
          batchId,
          `Imported ${toCreate.length} student records`,
          `Added ${toCreate.length} students via roster import`
        );
        showToast(`Imported ${toCreate.length} students`, 'success');
        return toCreate.length;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `batches/${batchId}/students`);
      }
    },
    [showToast, students, writeAuditLog]
  );

  const seedSampleStudents: PortalContextValue['seedSampleStudents'] = useCallback(
    async (batchId) => {
      return importStudentsBatch(
        batchId,
        SAMPLE_STUDENT_ROSTER.map((s) => ({
          ...s,
          mobile: '',
        }))
      );
    },
    [importStudentsBatch]
  );

  // Review & Dynamic Form Builder
  const createReview: PortalContextValue['createReview'] = useCallback(
    async (batchId, payload) => {
      const batch = batches.find((b) => b.id === batchId);
      const nextOrder =
        reviews.length > 0 ? Math.max(...reviews.map((r) => r.order)) + 1 : 0;
      const slug = sanitizeFirestoreId(payload.title);
      const id = reviews.some((r) => r.id === slug)
        ? `${slug}_${createRandomToken(4).toLowerCase()}`
        : slug;
      const token = createRandomToken(28);
      const actorEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
      const totalMaxMarks = computeMarkingSchemeTotal(payload.markingScheme);

      try {
        const wb = writeBatch(db);
        wb.set(doc(db, 'batches', batchId, 'reviews', id), {
          id,
          batchId,
          order: nextOrder,
          title: payload.title.trim(),
          description: payload.description.trim(),
          scheduledDate: payload.scheduledDate,
          minIntervalDays: payload.minIntervalDays,
          status: 'draft',
          submissionLinkOpen: false,
          evaluationOpen: false,
          submissionLinkToken: token,
          formFields: payload.formFields,
          carryForwardFields: payload.carryForwardFields,
          markingScheme: payload.markingScheme,
          totalMaxMarks,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        wb.set(doc(db, 'linkTokens', token), {
          token,
          batchId,
          batchName: batch?.name || batchId,
          mode: 'review',
          reviewId: id,
          reviewTitle: payload.title.trim(),
          isOpen: false,
          expiresAtIso: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          createdByEmail: actorEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        wb.update(doc(db, 'batches', batchId), {
          reviewCount: reviews.length + 1,
          updatedAt: serverTimestamp(),
        });
        await wb.commit();
        await writeAuditLog('manage_review', batchId, 'Created review', payload.title.trim());
        showToast(`${payload.title.trim()} created`, 'success');
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `batches/${batchId}/reviews/${id}`);
      }
    },
    [batches, reviews, showToast, writeAuditLog]
  );

  const updateReview: PortalContextValue['updateReview'] = useCallback(
    async (batchId, reviewId, payload) => {
      const existingRev = reviews.find((r) => r.id === reviewId);
      const totalMaxMarks = computeMarkingSchemeTotal(payload.markingScheme);

      try {
        const wb = writeBatch(db);
        wb.update(doc(db, 'batches', batchId, 'reviews', reviewId), {
          title: payload.title.trim(),
          description: payload.description.trim(),
          scheduledDate: payload.scheduledDate,
          minIntervalDays: payload.minIntervalDays,
          status: payload.status,
          formFields: payload.formFields,
          carryForwardFields: payload.carryForwardFields,
          markingScheme: payload.markingScheme,
          totalMaxMarks,
          updatedAt: serverTimestamp(),
        });
        if (existingRev?.submissionLinkToken) {
          wb.update(doc(db, 'linkTokens', existingRev.submissionLinkToken), {
            reviewTitle: payload.title.trim(),
            updatedAt: serverTimestamp(),
          });
        }
        await wb.commit();
        await writeAuditLog('manage_review', batchId, 'Updated review configuration', payload.title.trim());
        showToast('Review configuration saved', 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}/reviews/${reviewId}`);
      }
    },
    [reviews, showToast, writeAuditLog]
  );

  const deleteReview: PortalContextValue['deleteReview'] = useCallback(
    async (batchId, reviewId) => {
      const target = reviews.find((r) => r.id === reviewId);
      const targetBatch = batches.find((b) => b.id === batchId);
      try {
        // Fresh database-truth queries (local state lists can be capped).
        // Deleting a review removes ONLY its marks/evaluations: student
        // submissions and uploaded files are KEPT exactly as they were
        // before evaluation was turned on.
        const [subSnap, evalSnap] = await Promise.all([
          getDocs(
            query(collection(db, 'batches', batchId, 'submissions'), where('reviewId', '==', reviewId))
          ),
          getDocs(
            query(collection(db, 'batches', batchId, 'evaluations'), where('reviewId', '==', reviewId))
          ),
        ]);
        const keptFiles = subSnap.docs.reduce((n, d) => {
          const files = (d.data() as ReviewSubmission).uploadedFiles;
          return n + (Array.isArray(files) ? files.length : 0);
        }, 0);

        const isActiveQrReview = targetBatch?.activeQrReviewId === reviewId;
        const refs = [
          doc(db, 'batches', batchId, 'reviews', reviewId),
          ...(target?.submissionLinkToken
            ? [doc(db, 'linkTokens', target.submissionLinkToken)]
            : []),
          ...evalSnap.docs.map((d) => d.ref),
        ];
        const remainingAnyEvaluationOpen = reviews
          .filter((r) => r.id !== reviewId)
          .some((r) => r.evaluationOpen === true);
        await commitDocDeletesInChunks(refs, {
          ref: doc(db, 'batches', batchId),
          data: {
            reviewCount: Math.max(0, reviews.length - 1),
            ...(isActiveQrReview
              ? {
                  activeQrReviewId: '',
                  registrationLinkOpen: false,
                  evaluationOpen: remainingAnyEvaluationOpen,
                }
              : {}),
            updatedAt: serverTimestamp(),
          },
        });

        if (isActiveQrReview && targetBatch?.registrationLinkToken) {
          try {
            await updateDoc(doc(db, 'linkTokens', targetBatch.registrationLinkToken), {
              isOpen: false,
              mode: 'registration',
              reviewId: '',
              reviewTitle: '',
              updatedAt: serverTimestamp(),
            });
          } catch (tokenErr) {
            console.warn('Unable to reset unified QR token after review deletion:', tokenErr);
          }
        }

        const counts = {
          evaluations: evalSnap.size,
          keptSubmissions: subSnap.size,
          keptFiles,
        };
        await writeAuditLog(
          'manage_review',
          batchId,
          'Deleted review and its marks (submissions/files kept)',
          `${target?.title || reviewId} · ${counts.evaluations} evaluations deleted; ${counts.keptSubmissions} submissions and ${counts.keptFiles} files kept`
        );
        showToast(
          `Review deleted. ${counts.evaluations} mark(s) permanently removed; ${counts.keptSubmissions} submissions and ${counts.keptFiles} files kept.`,
          'info'
        );
        return counts;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `batches/${batchId}/reviews/${reviewId}`);
      }
    },
    [batches, reviews, showToast, writeAuditLog]
  );

  // Per-Batch Staff Management (<= 7 slots f1..f7 inside /batches/{batchId}/staff/{slotId})
  const saveFacultyProfile: PortalContextValue['saveFacultyProfile'] = useCallback(
    async (batchId, slotId, payload) => {
      const cleanEmail = payload.email.trim().toLowerCase();
      if (
        facultyList.some(
          (f) => f.id !== slotId && f.email.trim().toLowerCase() === cleanEmail
        )
      ) {
        throw new Error('Another staff evaluator in this batch is already using this email address.');
      }

      const existingFac = facultyList.find((f) => f.id === slotId);
      const nextProfile: FacultyProfile = {
        id: slotId,
        batchId,
        name: payload.name.trim(),
        designation: payload.designation.trim() || DEFAULT_FACULTY_DESIGNATION,
        email: cleanEmail,
        department: payload.department.trim() || 'Department of Data Science',
        phone: payload.phone.trim(),
        uid: existingFac?.uid || '',
        active: payload.active,
      };

      const updatedList = existingFac
        ? facultyList.map((f) => (f.id === slotId ? nextProfile : f))
        : [...facultyList, nextProfile];
      const staffEmails = updatedList
        .filter((f) => f.active)
        .map((f) => f.email.trim().toLowerCase())
        .slice(0, MAX_FACULTY_SLOTS);
      const activeGuideNames = Array.from(
        new Set(
          updatedList
            .filter((f) => f.active)
            .map((f) => f.name.trim())
            .filter(Boolean)
        )
      ).slice(0, MAX_FACULTY_SLOTS);
      const batchToken = batches.find((b) => b.id === batchId)?.registrationLinkToken;
      const hasTokenDoc = Boolean(batchToken && linkTokens.some((t) => t.token === batchToken));

      try {
        const wb = writeBatch(db);
        if (existingFac) {
          wb.update(doc(db, 'batches', batchId, 'staff', slotId), {
            ...nextProfile,
            updatedAt: serverTimestamp(),
          });
        } else {
          wb.set(doc(db, 'batches', batchId, 'staff', slotId), {
            ...nextProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        wb.update(doc(db, 'batches', batchId), {
          staffEmails,
          activeGuideNames,
          updatedAt: serverTimestamp(),
        });
        if (hasTokenDoc && batchToken) {
          wb.update(doc(db, 'linkTokens', batchToken), {
            guideNames: activeGuideNames,
            updatedAt: serverTimestamp(),
          });
        }
        await wb.commit();

        await writeAuditLog(
          'manage_faculty',
          batchId,
          existingFac ? 'Updated batch staff profile' : 'Added batch staff profile',
          `${nextProfile.name} (${nextProfile.designation}) · ${nextProfile.email}`
        );
        showToast(`${nextProfile.name} saved to batch`, 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `batches/${batchId}/staff/${slotId}`);
      }
    },
    [batches, facultyList, linkTokens, showToast, writeAuditLog]
  );

  const deleteFacultyProfile: PortalContextValue['deleteFacultyProfile'] = useCallback(
    async (batchId, slotId) => {
      const target = facultyList.find((f) => f.id === slotId);
      const nextList = facultyList.filter((f) => f.id !== slotId);
      const staffEmails = nextList
        .filter((f) => f.active)
        .map((f) => f.email.trim().toLowerCase())
        .slice(0, MAX_FACULTY_SLOTS);
      const activeGuideNames = Array.from(
        new Set(
          nextList
            .filter((f) => f.active)
            .map((f) => f.name.trim())
            .filter(Boolean)
        )
      ).slice(0, MAX_FACULTY_SLOTS);
      const batchToken = batches.find((b) => b.id === batchId)?.registrationLinkToken;
      const hasTokenDoc = Boolean(batchToken && linkTokens.some((t) => t.token === batchToken));

      try {
        // Cascade: every evaluation this staff member recorded in this batch -
        // across all reviews and all students, drafts and submitted marks -
        // is permanently deleted together with the staff profile. The slot
        // email is matched as well so a future holder of the same slot is
        // never affected by an earlier deletion.
        const targetEmail = target?.email.trim().toLowerCase() || '';
        const evalSnap = await getDocs(
          query(
            collection(db, 'batches', batchId, 'evaluations'),
            where('facultyId', '==', slotId)
          )
        );
        const evaluationRefs = evalSnap.docs
          .filter((d) => {
            if (!targetEmail) return true;
            const data = d.data() as FacultyEvaluation;
            return (data.facultyEmail || '').trim().toLowerCase() === targetEmail;
          })
          .map((d) => d.ref);

        // Firestore batches cap at 500 operations: chunk the cascade,
        // riding the staff/batch/token updates in the first chunk.
        const CHUNK = 400;
        let isFirstChunk = true;
        for (let i = 0; i < evaluationRefs.length || isFirstChunk; i += CHUNK) {
          const wb = writeBatch(db);
          evaluationRefs.slice(i, i + CHUNK).forEach((ref) => wb.delete(ref));
          if (isFirstChunk) {
            wb.delete(doc(db, 'batches', batchId, 'staff', slotId));
            wb.update(doc(db, 'batches', batchId), {
              staffEmails,
              activeGuideNames,
              updatedAt: serverTimestamp(),
            });
            if (hasTokenDoc && batchToken) {
              wb.update(doc(db, 'linkTokens', batchToken), {
                guideNames: activeGuideNames,
                updatedAt: serverTimestamp(),
              });
            }
            isFirstChunk = false;
          }
          await wb.commit();
          if (evaluationRefs.length === 0) break;
        }

        const deletedCount = evaluationRefs.length;
        await writeAuditLog(
          'manage_faculty',
          batchId,
          'Removed batch staff profile and all their evaluation marks',
          `${target ? `${target.name} · ${target.email}` : slotId} · deleted ${deletedCount} evaluation record(s) across all reviews/students`
        );
        showToast(
          deletedCount > 0
            ? `Staff removed. ${deletedCount} evaluation mark${deletedCount === 1 ? '' : 's'} permanently deleted.`
            : 'Staff profile removed from batch',
          'info'
        );
        return deletedCount;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `batches/${batchId}/staff/${slotId}`);
      }
    },
    [batches, facultyList, linkTokens, showToast, writeAuditLog]
  );

  // Faculty Evaluation Save / Submit / Reopen
  const persistEvaluation = useCallback(
    async (
      status: 'Draft' | 'Submitted',
      params: {
        batchId: string;
        reviewId: string;
        studentId: string;
        criterionScores: Record<string, number>;
        remarks: string;
      }
    ) => {
      const review = reviews.find((r) => r.id === params.reviewId);
      if (!review) throw new Error('Target review not found.');
      if (!isAdminAccount && !review.evaluationOpen) {
        throw new Error(`Evaluation is currently turned OFF for ${review.title}.`);
      }
      if (
        !isAdminAccount &&
        !submissions.some(
          (s) => s.reviewId === params.reviewId && s.studentId === params.studentId
        )
      ) {
        throw new Error(
          `No submission from this student for ${review.title} — marked Absent, evaluation is not allowed.`
        );
      }

      const faculty = matchedFaculty;
      if (!faculty) throw new Error('Active batch staff profile is required.');

      const evalId = `${params.reviewId}_${params.studentId}_${faculty.id}`;
      const existingEval = evaluations.find((e) => e.id === evalId);
      const totalMarks = computeEvaluationTotal(params.criterionScores, review.markingScheme);
      const maxMarks = computeMarkingSchemeTotal(review.markingScheme);

      try {
        if (existingEval) {
          await updateDoc(doc(db, 'batches', params.batchId, 'evaluations', evalId), {
            status,
            criterionScores: params.criterionScores,
            totalMarks,
            maxMarks,
            remarks: params.remarks.trim(),
            facultyName: faculty.name,
            updatedAt: serverTimestamp(),
            submittedAt: status === 'Submitted' ? serverTimestamp() : existingEval.submittedAt,
          });
        } else {
          await setDoc(doc(db, 'batches', params.batchId, 'evaluations', evalId), {
            id: evalId,
            batchId: params.batchId,
            reviewId: params.reviewId,
            studentId: params.studentId,
            facultyId: faculty.id,
            facultyEmail: faculty.email.trim().toLowerCase(),
            facultyName: faculty.name,
            status,
            criterionScores: params.criterionScores,
            totalMarks,
            maxMarks,
            remarks: params.remarks.trim(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            submittedAt: status === 'Submitted' ? serverTimestamp() : null,
          });
        }
        // Fire-and-forget, and admin-only: auditLogs creation is admin-only in
        // firestore.rules, so awaiting a staff audit write added a doomed
        // round-trip to every single save on slow connections.
        if (isAdminAccount) {
          void writeAuditLog(
            status === 'Submitted' ? 'submit_evaluation' : 'save_evaluation_draft',
            params.batchId,
            `${status} evaluation for ${params.studentId}`,
            `${review.title} · ${totalMarks}/${maxMarks}`
          );
        }
        showToast(
          status === 'Submitted' ? 'Evaluation submitted' : 'Draft saved',
          'success'
        );
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `batches/${params.batchId}/evaluations/${evalId}`
        );
      }
    },
    [batches, evaluations, isAdminAccount, matchedFaculty, reviews, showToast, submissions, writeAuditLog]
  );

  const saveEvaluationDraft: PortalContextValue['saveEvaluationDraft'] = useCallback(
    (params) => persistEvaluation('Draft', params),
    [persistEvaluation]
  );

  const submitEvaluation: PortalContextValue['submitEvaluation'] = useCallback(
    (params) => persistEvaluation('Submitted', params),
    [persistEvaluation]
  );

  const reopenEvaluation: PortalContextValue['reopenEvaluation'] = useCallback(
    async (batchId, evalId, reason) => {
      try {
        await updateDoc(doc(db, 'batches', batchId, 'evaluations', evalId), {
          status: 'Draft',
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('reopen_evaluation', batchId, reason, evalId);
        showToast('Evaluation reopened for staff revision', 'info');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}/evaluations/${evalId}`);
      }
    },
    [showToast, writeAuditLog]
  );

  const updatePortalConfig: PortalContextValue['updatePortalConfig'] = useCallback(
    async (payload) => {
      try {
        await updateDoc(doc(db, 'portalConfig', 'public'), {
          portalTitle: payload.portalTitle.trim(),
          departmentName: payload.departmentName.trim(),
          institutionName: payload.institutionName.trim(),
          description: payload.description.trim(),
          academicTermLabel: payload.academicTermLabel.trim(),
          updatedAt: serverTimestamp(),
        });
        showToast('Portal details updated', 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'portalConfig/public');
      }
    },
    [showToast]
  );

  const logExportAudit = useCallback(
    async (batchId: string, details: string) => {
      await writeAuditLog('export_report', batchId, 'Exported filtered evaluation sheet', details);
    },
    [writeAuditLog]
  );

  const authLoading = !authReady || (Boolean(firebaseUser) && !roleChecked);

  const value: PortalContextValue = useMemo(
    () => ({
      firebaseUser,
      authLoading,
      authReady,
      isOnline,
      authRole,
      isAdminAccount,
      adminEmail,
      pendingAdminInviteEmail,
      adminAccessLoading,
      sendAdminInvite,
      cancelAdminInvite,
      matchedFaculty,
      activeWorkspaceRole,
      setWorkspaceRoleOverride,
      loginError,
      clearLoginError,
      signInWithGoogle,
      signInWithPassword,
      signOutAccount,
      publicConfig,
      batches,
      batchesLoading,
      activeBatchId,
      activeBatch,
      selectBatch,
      facultyList,
      students,
      reviews,
      submissions,
      evaluations,
      linkTokens,
      auditLogs,
      batchDataLoading,
      activeView,
      navigate,
      goBack,
      selectedReviewId,
      setSelectedReviewId,
      selectedStudentId,
      setSelectedStudentId,
      showToast,
      dismissToast,
      createBatch,
      updateBatch,
      deleteBatch,
      toggleReviewEvaluationOpen,
      toggleBatchAdminSession,
      configureBatchQrLink,
      toggleBatchRegistrationLink,
      toggleReviewSubmissionLink,
      createStudent,
      updateStudent,
      deleteStudent,
      importStudentsBatch,
      seedSampleStudents,
      createReview,
      updateReview,
      deleteReview,
      saveFacultyProfile,
      deleteFacultyProfile,
      saveEvaluationDraft,
      submitEvaluation,
      reopenEvaluation,
      updatePortalConfig,
      logExportAudit,
    }),
    [
      firebaseUser,
      authLoading,
      authReady,
      isOnline,
      authRole,
      isAdminAccount,
      adminEmail,
      pendingAdminInviteEmail,
      adminAccessLoading,
      sendAdminInvite,
      cancelAdminInvite,
      matchedFaculty,
      activeWorkspaceRole,
      loginError,
      clearLoginError,
      signInWithGoogle,
      signInWithPassword,
      signOutAccount,
      publicConfig,
      batches,
      batchesLoading,
      activeBatchId,
      activeBatch,
      selectBatch,
      facultyList,
      students,
      reviews,
      submissions,
      evaluations,
      linkTokens,
      auditLogs,
      batchDataLoading,
      activeView,
      navigate,
      goBack,
      selectedReviewId,
      selectedStudentId,
      showToast,
      dismissToast,
      createBatch,
      updateBatch,
      deleteBatch,
      toggleReviewEvaluationOpen,
      toggleBatchAdminSession,
      configureBatchQrLink,
      toggleBatchRegistrationLink,
      toggleReviewSubmissionLink,
      createStudent,
      updateStudent,
      deleteStudent,
      importStudentsBatch,
      seedSampleStudents,
      createReview,
      updateReview,
      deleteReview,
      saveFacultyProfile,
      deleteFacultyProfile,
      saveEvaluationDraft,
      submitEvaluation,
      reopenEvaluation,
      updatePortalConfig,
      logExportAudit,
    ]
  );

  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
}

export function PortalProvider({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <PortalProviderInner>{children}</PortalProviderInner>
    </ToastProvider>
  );
}

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) {
    throw new Error('usePortal must be used inside PortalProvider');
  }
  return ctx;
}
