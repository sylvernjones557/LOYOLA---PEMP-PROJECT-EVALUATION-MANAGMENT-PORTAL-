import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthError,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import { LoaderOne } from '../components/ui/unique-loader-components';
import {
  ALLOWED_UPLOAD_FORMATS,
  MAX_UPLOAD_MB,
  UPLOAD_FORMAT_ACCEPT_STRING,
} from '../data/defaults';
import {
  auth,
  db,
  formatFirebaseError,
  googleProvider,
  isOfflineError,
} from '../firebase';
import { downloadStoredDocument, uploadReviewDocumentToServer } from '../utils/storageClient';
import { ThemeToggle } from '../components/ThemeToggle';
import { displayRegNo, exampleEmailForBatch } from '../utils/regNo';
import { formatSubmissionTime } from '../utils/scoring';
import { useToast } from '../context/PortalContext';
import {
  buildPriorEntries,
  extractProjectMetadataFromAnswers,
  findPriorFile,
  findPriorValue,
  projectSnapshot,
  reviewMeta,
} from '../utils/carryForward';
import {
  AllowedUploadFormat,
  LinkToken,
  Review,
  ReviewSubmission,
  Student,
  UploadedFileMeta,
} from '../types/portal';

interface TemporaryStudentIntakeViewProps {
  token: string;
  onExit: () => void;
}

const TOKEN_REGEX = /^[a-zA-Z0-9_-]{20,64}$/;

type IntakePhase =
  | { kind: 'loading' }
  | { kind: 'closed'; title: string; message: string; canRetry?: boolean }
  | { kind: 'auth_required'; linkDoc: LinkToken }
  | { kind: 'unauthorized_student'; linkDoc: LinkToken; signedEmail: string }
  | {
      kind: 'already_registered';
      linkDoc: LinkToken;
      student: Student;
    }
  | {
      kind: 'already_submitted';
      linkDoc: LinkToken;
      student: Student;
      review: Review;
      submission: ReviewSubmission;
    }
  | {
      kind: 'ready_registration';
      linkDoc: LinkToken;
      student: Student;
      /** Set when registration is forced before a later review: after
       *  registering, the student must reopen this review's QR to submit. */
      returnReviewTitle?: string;
      returnReviewId?: string;
    }
  | {
      kind: 'ready_onboarding_for_review';
      linkDoc: LinkToken;
      student: Student;
      review: Review;
      priorSubmissions: ReviewSubmission[];
      priorReviews: Review[];
      existingSubmission: ReviewSubmission | null;
    }
  | {
      kind: 'ready_review';
      linkDoc: LinkToken;
      student: Student;
      review: Review;
      priorSubmissions: ReviewSubmission[];
      priorReviews: Review[];
      existingSubmission: ReviewSubmission | null;
    }
  | { kind: 'submitted'; title: string; subtitle: string; regNo: string; studentName: string };

function extractExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function TemporaryStudentIntakeView({
  token,
  onExit,
}: TemporaryStudentIntakeViewProps) {
  const [phase, setPhase] = useState<IntakePhase>({ kind: 'loading' });
  const [authBusy, setAuthBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showCloseNotice, setShowCloseNotice] = useState(false);
  const { showToast } = useToast();

  // First-time onboarding editable fields (Name & RegNo are locked)
  const [mobile, setMobile] = useState('');
  const [guideName, setGuideName] = useState('None');

  // Dynamic review answers + uploaded files
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileMeta[]>([]);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  // Per-field toggle: show the uploader even when an earlier review already supplied the file.
  const [revealUpload, setRevealUpload] = useState<Record<string, boolean>>({});
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const uploadControllersRef = useRef<Record<string, AbortController>>({});

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      Object.values(uploadControllersRef.current).forEach((ctrl) => ctrl.abort());
    };
  }, []);

  const resolveLinkSession = async () => {
    const cleanToken = token.trim();
    if (!TOKEN_REGEX.test(cleanToken)) {
      setPhase({
        kind: 'closed',
        title: 'Invalid Link',
        message: 'This QR or submission link is malformed. Ask your faculty coordinator for an active link.',
      });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setPhase({
        kind: 'closed',
        title: 'No Internet Connection',
        message: 'Reconnect to Wi-Fi or mobile data, then tap Retry to open this form.',
        canRetry: true,
      });
      return;
    }

    setPhase({ kind: 'loading' });
    setFormError(null);

    try {
      await auth.authStateReady();
      const linkSnap = await getDoc(doc(db, 'linkTokens', cleanToken));
      if (!linkSnap.exists()) {
        setPhase({
          kind: 'closed',
          title: 'Link Not Found',
          message: 'This temporary link does not exist or has been replaced by your coordinator.',
        });
        return;
      }

      const linkDoc = linkSnap.data() as LinkToken;
      if (!linkDoc.isOpen) {
        setPhase({
          kind: 'closed',
          title: 'Submission Window Closed',
          message:
            'This temporary link is currently turned OFF by the Department Administrator.',
        });
        return;
      }

      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
        setPhase({ kind: 'auth_required', linkDoc });
        return;
      }

      const signedEmail = currentUser.email.trim().toLowerCase();
      const studentSnap = await getDocs(
        query(
          collection(db, 'batches', linkDoc.batchId, 'students'),
          where('email', '==', signedEmail),
          limit(1)
        )
      );

      if (studentSnap.empty) {
        setPhase({ kind: 'unauthorized_student', linkDoc, signedEmail });
        return;
      }

      const student = studentSnap.docs[0].data() as Student;
      if (!student.active) {
        setPhase({ kind: 'unauthorized_student', linkDoc, signedEmail });
        return;
      }

      const allowedGuides = Array.from(
        new Set((linkDoc.guideNames ?? []).map((g) => g.trim()).filter(Boolean))
      );
      const initialGuide =
        student.guideName && allowedGuides.includes(student.guideName.trim())
          ? student.guideName.trim()
          : 'None';

      if (linkDoc.mode === 'registration') {
        if (student.registrationStatus === 'Registered') {
          setPhase({ kind: 'already_registered', linkDoc, student });
          return;
        }
        setMobile(student.mobile || '');
        setGuideName(initialGuide);
        setPhase({ kind: 'ready_registration', linkDoc, student });
        return;
      }

      // Mode: review submission
      const reviewSnap = await getDoc(
        doc(db, 'batches', linkDoc.batchId, 'reviews', linkDoc.reviewId)
      );
      if (!reviewSnap.exists()) {
        setPhase({
          kind: 'closed',
          title: 'Review Unavailable',
          message: 'The linked review configuration could not be found.',
        });
        return;
      }

      const review = reviewSnap.data() as Review;
      if (!review.submissionLinkOpen) {
        setPhase({
          kind: 'closed',
          title: 'Review Submission Closed',
          message: `Submissions for ${review.title} are currently turned OFF by the Administrator.`,
        });
        return;
      }

      const priorSubsSnap = await getDocs(
        query(
          collection(db, 'batches', linkDoc.batchId, 'submissions'),
          where('studentEmail', '==', signedEmail),
          limit(50)
        )
      );
      const allSubs = priorSubsSnap.docs.map((d) => d.data() as ReviewSubmission);
      const existingSubmission =
        allSubs.find((s) => s.reviewId === review.id) ?? null;
      const priorSubmissions = allSubs.filter((s) => s.reviewId !== review.id);

      // One-time submission lock: this student already submitted this review
      // (registration + form confirmed earlier). Show their locked record
      // read-only instead of an editable form - re-submitting/re-editing is
      // also denied server-side by Firestore rules (create-only for students).
      if (existingSubmission) {
        setPhase({
          kind: 'already_submitted',
          linkDoc,
          student,
          review,
          submission: existingSubmission,
        });
        return;
      }

      // Best-effort: read the earlier review documents so carried-forward values
      // can be labelled with their review name. Closed reviews may be denied by
      // the rules; the submission snapshot is used as a fallback in that case.
      const priorReviews: Review[] = [];
      await Promise.all(
        Array.from(new Set(priorSubmissions.map((s) => s.reviewId))).map(async (rid) => {
          try {
            const revSnap = await getDoc(
              doc(db, 'batches', linkDoc.batchId, 'reviews', rid)
            );
            if (revSnap.exists()) priorReviews.push(revSnap.data() as Review);
          } catch {
            /* ignore - labels fall back to the submission snapshot */
          }
        })
      );

      // No existing submission reaches this point (locked above), so the
      // form always starts empty for a first-time submission.
      setAnswers({});
      setUploadedFiles([]);

      // Registration safety gate:
      // - First/only review in the batch: a Pending student registers and
      //   submits the review in one flow (inlineRegistrationAllowed is
      //   stamped on the QR token by the admin when the QR is activated;
      //   legacy tokens without the stamp fall back to order === 0).
      // - Later reviews (3rd/4th/5th...) in a multi-review batch: a Pending
      //   student is FORCED to complete batch registration first. The review
      //   form is never shown in this session — after registering they must
      //   reopen this review's QR, which then unlocks the form.
      const inlineRegistrationAllowed =
        linkDoc.inlineRegistrationAllowed ?? review.order === 0;
      if (student.registrationStatus === 'Pending' && !inlineRegistrationAllowed) {
        setMobile(student.mobile || '');
        setGuideName(initialGuide);
        setPhase({
          kind: 'ready_registration',
          linkDoc,
          student,
          returnReviewTitle: review.title,
          returnReviewId: review.id,
        });
        return;
      }

      if (student.registrationStatus === 'Pending') {
        setMobile(student.mobile || '');
        setGuideName(initialGuide);
        setPhase({
          kind: 'ready_onboarding_for_review',
          linkDoc,
          student,
          review,
          priorSubmissions,
          priorReviews,
          existingSubmission,
        });
        return;
      }

      setPhase({
        kind: 'ready_review',
        linkDoc,
        student,
        review,
        priorSubmissions,
        priorReviews,
        existingSubmission,
      });
    } catch (err) {
      const offline = isOfflineError(err);
      setPhase({
        kind: 'closed',
        title: offline ? 'Connection Lost' : 'Link Closed or Restricted',
        message: offline
          ? 'Could not reach the portal server. Check your internet connection and tap Retry.'
          : formatFirebaseError(err, 'Unable to verify this temporary link right now.'),
        canRetry: offline,
      });
    }
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await getRedirectResult(auth);
      } catch (err) {
        const code = (err as AuthError)?.code ?? '';
        if (active && code && code !== 'auth/popup-closed-by-user') {
          setFormError(formatFirebaseError(err, 'Google sign-in failed.'));
        }
      }
      if (active) {
        await resolveLinkSession();
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleGoogleSignIn = async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFormError('You appear to be offline. Reconnect before signing in.');
      return;
    }
    setAuthBusy(true);
    setFormError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      await resolveLinkSession();
    } catch (err) {
      const code = (err as AuthError)?.code ?? '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setFormError(
            formatFirebaseError(
              redirectErr,
              'Popup was blocked. Allow popups in your browser and retry.'
            )
          );
          return;
        }
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setFormError(formatFirebaseError(err, 'Google sign-in failed.'));
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setFormError(null);
    await signOut(auth);
    await handleGoogleSignIn();
  };

  const handleRegistrationSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      phase.kind !== 'ready_registration' &&
      phase.kind !== 'ready_onboarding_for_review'
    ) {
      return;
    }
    setFormError(null);

    if (!mobile.trim() || mobile.trim().length < 10) {
      setFormError('Enter a valid 10-digit mobile contact number.');
      return;
    }

    const allowedGuides = Array.from(
      new Set((phase.linkDoc.guideNames ?? []).map((g) => g.trim()).filter(Boolean))
    );
    const selectedGuide =
      guideName && allowedGuides.includes(guideName.trim())
        ? guideName.trim()
        : 'None';

    setSubmitBusy(true);
    try {
      await updateDoc(
        doc(db, 'batches', phase.linkDoc.batchId, 'students', phase.student.id),
        {
          mobile: mobile.trim(),
          guideName: selectedGuide,
          registrationStatus: 'Registered',
          registeredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );

      if (phase.kind === 'ready_onboarding_for_review') {
        const updatedStudent: Student = {
          ...phase.student,
          mobile: mobile.trim(),
          guideName: selectedGuide,
          registrationStatus: 'Registered',
        };
        setPhase({
          kind: 'ready_review',
          linkDoc: phase.linkDoc,
          student: updatedStudent,
          review: phase.review,
          priorSubmissions: phase.priorSubmissions,
          priorReviews: phase.priorReviews,
          existingSubmission: phase.existingSubmission,
        });
      } else {
        showToast('Registration saved successfully.', 'success');
        setPhase({
          kind: 'submitted',
          title: 'Batch Registration Recorded',
          subtitle: phase.returnReviewTitle
            ? `Registration recorded. Please reopen the ${phase.returnReviewTitle} QR to submit your review form.`
            : `Your verified Loyola profile for ${phase.linkDoc.batchName} is confirmed.`,
          regNo: phase.student.regNo,
          studentName: phase.student.name,
        });
      }
    } catch (err) {
      console.error('Student registration save error:', err);
      setFormError(
        formatFirebaseError(
          err,
          'Unable to save registration details right now. Please try again.'
        )
      );
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleFileUpload = async (
    fieldId: string,
    fieldLabel: string,
    acceptedFormats: AllowedUploadFormat[],
    maxSizeMb: number,
    file: File | null
  ) => {
    if (!file || phase.kind !== 'ready_review') return;
    setFormError(null);

    const ext = extractExtension(file.name) as AllowedUploadFormat;
    const allowed = acceptedFormats.length > 0 ? acceptedFormats : [...ALLOWED_UPLOAD_FORMATS];
    if (!allowed.includes(ext)) {
      setFormError(
        `Unsupported file format ".${ext}". Allowed formats: ${allowed.join(', ').toUpperCase()}.`
      );
      return;
    }

    const maxBytes = Math.min(maxSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB) * 1024 * 1024;
    if (file.size > maxBytes) {
      setFormError(
        `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The maximum size is ${Math.min(
          maxSizeMb || MAX_UPLOAD_MB,
          MAX_UPLOAD_MB
        )} MB.`
      );
      return;
    }

    const controller = new AbortController();
    uploadControllersRef.current[fieldId]?.abort();
    uploadControllersRef.current[fieldId] = controller;

    try {
      setUploadProgress((prev) => ({ ...prev, [fieldId]: 0 }));
      const { storagePath, downloadUrl } = await uploadReviewDocumentToServer({
        file,
        batchId: phase.linkDoc.batchId,
        reviewId: phase.review.id,
        studentId: phase.student.id,
        signal: controller.signal,
        onProgress: (pct) => {
          setUploadProgress((prev) => ({ ...prev, [fieldId]: pct }));
        },
      });

      const fileMeta: UploadedFileMeta = {
        fieldId,
        fieldLabel,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || ext,
        storagePath,
        downloadUrl,
        uploadedAtIso: new Date().toISOString(),
      };

      setUploadedFiles((prev) => [
        ...prev.filter((item) => item.fieldId !== fieldId),
        fileMeta,
      ]);
      setRevealUpload((prev) => ({ ...prev, [fieldId]: false }));
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Document upload failed. Check your connection and try again.'
      );
    } finally {
      delete uploadControllersRef.current[fieldId];
      setUploadProgress((prev) => {
        const next = { ...prev };
        delete next[fieldId];
        return next;
      });
    }
  };

  const cancelFileUpload = (fieldId: string) => {
    uploadControllersRef.current[fieldId]?.abort();
    delete uploadControllersRef.current[fieldId];
    setUploadProgress((prev) => {
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (phase.kind !== 'ready_review') return;
    if (phase.existingSubmission) {
      // Defense in depth: the load flow already routes submitted students to
      // the locked already-submitted screen, and Firestore rules deny
      // student updates - a submission can only ever be created once.
      setFormError('This review form was already submitted and cannot be edited or submitted again.');
      return;
    }
    setFormError(null);

    // Validate required fields
    for (const field of phase.review.formFields) {
      if (field.type === 'heading' || !field.required) continue;
      if (field.type === 'file') {
        const uploadedNow = uploadedFiles.some((f) => f.fieldId === field.id);
        const carriedFromEarlier = Boolean(findPriorFile(field, priorEntries)?.file);
        if (!uploadedNow && !carriedFromEarlier) {
          setFormError(`Please upload the required document for "${field.label}".`);
          return;
        }
      } else {
        const val = answers[field.id];
        if (val === undefined || val === null || String(val).trim() === '') {
          setFormError(`Please complete the required field "${field.label}".`);
          return;
        }
      }
    }

    setSubmitBusy(true);
    const submissionId = `${phase.review.id}_${phase.student.id}`;
    const docRef = doc(db, 'batches', phase.linkDoc.batchId, 'submissions', submissionId);

    // Label snapshot so later reviews can match these answers by meaning even
    // when the review builder used different field ids.
    const answerLabels: Record<string, string> = {};
    for (const field of phase.review.formFields) {
      if (field.type === 'heading' || field.type === 'file') continue;
      answerLabels[field.id] = field.label;
    }

    try {
      {
        await setDoc(docRef, {
          id: submissionId,
          batchId: phase.linkDoc.batchId,
          reviewId: phase.review.id,
          studentId: phase.student.id,
          regNo: phase.student.regNo,
          studentName: phase.student.name,
          studentEmail: phase.student.email.trim().toLowerCase(),
          answers,
          answerLabels,
          uploadedFiles,
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const syncedMeta = extractProjectMetadataFromAnswers(
        phase.review.formFields,
        answers
      );
      const studentMetaPatch: Record<string, unknown> = {};
      if (
        syncedMeta.projectTitle &&
        syncedMeta.projectTitle !== phase.student.projectTitle
      ) {
        studentMetaPatch.projectTitle = syncedMeta.projectTitle;
      }
      if (
        syncedMeta.projectDomain &&
        syncedMeta.projectDomain !== phase.student.projectDomain
      ) {
        studentMetaPatch.projectDomain = syncedMeta.projectDomain;
      }
      if (Object.keys(studentMetaPatch).length > 0) {
        try {
          await updateDoc(
            doc(db, 'batches', phase.linkDoc.batchId, 'students', phase.student.id),
            {
              ...studentMetaPatch,
              updatedAt: serverTimestamp(),
            }
          );
        } catch (syncErr) {
          console.warn('Non-blocking student project metadata sync failed:', syncErr);
        }
      }

      showToast('Submitted successfully. Thank you!', 'success');
      setPhase({
        kind: 'submitted',
        title: `${phase.review.title} Submission Saved`,
        subtitle: `Your responses and documents for ${phase.linkDoc.batchName} have been recorded for faculty evaluation.`,
        regNo: phase.student.regNo,
        studentName: phase.student.name,
      });
    } catch (err) {
      console.error('Review submission save error:', err);
      setFormError(
        formatFirebaseError(
          err,
          'Unable to submit your review right now. Check your connection and try again.'
        )
      );
    } finally {
      setSubmitBusy(false);
    }
  };

  const carriedForwardValues = useMemo(() => {
    if (phase.kind !== 'ready_review') return [];
    return phase.review.carryForwardFields.map((refItem) => {
      const priorSub = phase.priorSubmissions.find(
        (s) => s.reviewId === refItem.sourceReviewId
      );
      const rawAnswer = priorSub?.answers?.[refItem.fieldId];
      const priorFile = priorSub?.uploadedFiles?.find(
        (f) => f.fieldId === refItem.fieldId
      );
      return {
        ...refItem,
        value:
          rawAnswer !== undefined && String(rawAnswer).trim() !== ''
            ? String(rawAnswer)
            : priorFile
            ? `Uploaded file: ${priorFile.fileName}`
            : 'Not submitted in previous review',
        fileMeta: priorFile,
      };
    });
  }, [phase]);

  // ---- Cross-review carry-forward ------------------------------------------
  const priorMeta = useMemo(
    () => reviewMeta(phase.kind === 'ready_review' ? phase.priorReviews : []),
    [phase]
  );

  const priorEntries = useMemo(
    () =>
      phase.kind === 'ready_review'
        ? buildPriorEntries(phase.priorSubmissions, priorMeta.titleById, priorMeta.orderById)
        : [],
    [phase, priorMeta]
  );

  const projectInfo = useMemo(
    () =>
      projectSnapshot(
        priorEntries,
        phase.kind === 'ready_review' ? phase.student : null
      ),
    [priorEntries, phase]
  );

  // Field id -> review title the value was carried from.
  const prefillSources = useMemo(() => {
    const map: Record<string, string> = {};
    if (phase.kind !== 'ready_review' || phase.existingSubmission) return map;
    for (const field of phase.review.formFields) {
      if (field.type === 'heading' || field.type === 'file') continue;
      const prior = findPriorValue(field, priorEntries);
      if (prior?.value) map[field.id] = prior.reviewTitle;
    }
    return map;
  }, [phase, priorEntries]);

  // Prefill empty fields from earlier reviews without touching a saved draft.
  useEffect(() => {
    if (phase.kind !== 'ready_review') return;
    if (phase.existingSubmission) return;
    setAnswers((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const field of phase.review.formFields) {
        if (field.type === 'heading' || field.type === 'file') continue;
        const current = next[field.id];
        if (current !== undefined && String(current).trim() !== '') continue;
        const prior = findPriorValue(field, priorEntries);
        if (prior?.value) {
          next[field.id] = prior.value;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [phase, priorEntries]);

  return (
    <div
      className="min-h-screen bg-background text-on-background flex flex-col"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 75% 40% at 50% -10%, rgba(10, 132, 255, 0.14), transparent 70%)',
      }}
    >
      <header className="relative sticky top-0 z-20 h-[56px] apple-chrome-bar border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-center">
        <span className="text-[12.5px] font-semibold tracking-[0.04em] uppercase text-text-secondary">
          LOYOLA PEMP · Data Science
        </span>
        <div className="absolute right-3 sm:right-4 top-1/2 -translate-y-1/2">
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-2xl flex flex-col gap-4">
          {!isOnline && (
            <div
              role="status"
              className="rounded-[14px] bg-warning/15 border border-warning/35 px-4 py-3 flex items-center gap-2.5 text-[13px] text-warning"
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>You are offline. Reconnect before uploading files or submitting.</span>
            </div>
          )}

          {phase.kind === 'loading' && (
            <div className="apple-card rounded-[22px] p-8 flex flex-col items-center justify-center gap-4">
              <LoaderOne />
              <span className="text-[14px] text-text-secondary">
                Verifying temporary submission window...
              </span>
            </div>
          )}

          {phase.kind === 'closed' && (
            <div className="apple-card rounded-[22px] p-7 sm:p-8 flex flex-col gap-4 border border-danger/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-danger/15 border border-danger/30 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5 text-danger" />
                </div>
                <div>
                  <h1 className="text-[20px] font-semibold text-on-surface">
                    {phase.title}
                  </h1>
                  <p className="text-[13.5px] text-text-secondary mt-0.5">
                    {phase.message}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                {phase.canRetry && (
                  <button
                    type="button"
                    onClick={() => void resolveLinkSession()}
                    className="apple-btn-primary min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Retry Connection</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExit}
                  className="apple-btn-secondary min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-medium"
                >
                  Return to Portal Home
                </button>
              </div>
            </div>
          )}

          {phase.kind === 'auth_required' && (
            <div className="apple-card rounded-[22px] p-7 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#0A84FF]">
                  {phase.linkDoc.batchName}
                  {phase.linkDoc.reviewTitle ? ` · ${phase.linkDoc.reviewTitle}` : ' · Student Registration'}
                </span>
                <h1 className="text-[22px] font-semibold text-on-surface tracking-[-0.02em]">
                  Sign in with your Loyola College Google Account
                </h1>
                <p className="text-[14px] text-text-secondary leading-relaxed">
                  Only students listed on the authorized batch roster (such as{' '}
                  <span className="font-mono text-on-surface">
                    {exampleEmailForBatch({
                      name: phase.linkDoc.batchName,
                      id: phase.linkDoc.batchId,
                    })}
                  </span>
                  ) can access this form. Your name and department registration number will be prefilled automatically.
                </p>
              </div>

              {formError && (
                <div className="rounded-[12px] bg-danger/10 border border-danger/30 p-3.5 text-[13px] text-danger">
                  {formError}
                </div>
              )}

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleSignIn()}
                className="apple-btn-primary min-h-[46px] px-5 rounded-[12px] text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {authBusy ? (
                  <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Continue with Loyola Google Account</span>
              </button>
            </div>
          )}

          {phase.kind === 'unauthorized_student' && (
            <div className="apple-card rounded-[22px] p-7 sm:p-8 flex flex-col gap-4 border border-warning/30">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                <div className="flex flex-col gap-1">
                  <h1 className="text-[19px] font-semibold text-on-surface">
                    Email Not Found in Authorized Roster
                  </h1>
                  <p className="text-[13.5px] text-text-secondary leading-relaxed">
                    You signed in as <span className="font-mono text-on-surface">{phase.signedEmail}</span>, which is not listed as an active student in <strong className="text-on-surface">{phase.linkDoc.batchName}</strong>. Please switch to your official <span className="font-mono">@loyolacollege.edu</span> account or contact the Department Admin.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handleSwitchAccount()}
                  className="apple-btn-primary min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-semibold"
                >
                  Switch Google Account
                </button>
              </div>
            </div>
          )}

          {phase.kind === 'already_submitted' && (
            <div className="apple-card rounded-[22px] p-6 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-success shrink-0 mt-0.5" />
                  <div>
                    <h1 className="text-[20px] font-semibold text-on-surface">
                      Review Already Submitted
                    </h1>
                    <p className="text-[13.5px] text-text-secondary mt-0.5">
                      You already submitted {phase.review.title} for {phase.linkDoc.batchName} on{' '}
                      {formatSubmissionTime(phase.submission.submittedAt)}. This form is locked
                      and cannot be edited or submitted again. Contact the Department Admin if
                      something needs correction.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSwitchAccount()}
                  className="inline-flex items-center gap-1.5 text-[12.5px] text-text-secondary hover:text-on-surface"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
              </div>

              <div className="apple-surface-inset rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Department Reg. No.</span>
                  <span className="font-mono text-on-surface font-medium">
                    {displayRegNo(phase.student.regNo)}
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Student Name</span>
                  <span className="text-on-surface font-medium">{phase.student.name}</span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Submitted Date & Time</span>
                  <span className="text-on-surface font-medium">
                    {formatSubmissionTime(phase.submission.submittedAt)}
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Review</span>
                  <span className="text-on-surface font-medium">{phase.review.title}</span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 text-[12.5px]">
                <span className="text-[12.5px] font-semibold text-on-surface">Your Submitted Answers (Read-Only)</span>
                {Object.entries(phase.submission.answers ?? {}).map(([fid, val]) => (
                  <div key={fid} className="flex flex-col">
                    <span className="text-text-secondary">
                      {phase.submission.answerLabels?.[fid] ??
                        phase.review.formFields.find((f) => f.id === fid)?.label ??
                        fid}
                    </span>
                    <span className="text-on-surface break-words whitespace-pre-wrap">
                      {String(val ?? '—')}
                    </span>
                  </div>
                ))}
                {phase.submission.uploadedFiles.length > 0 && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    {phase.submission.uploadedFiles.map((file) => (
                      <button
                        key={file.storagePath}
                        type="button"
                        onClick={() => {
                          void downloadStoredDocument(file).catch((err) =>
                            setFormError(
                              err instanceof Error ? err.message : 'Unable to download file'
                            )
                          );
                        }}
                        title={`Download ${file.fileName}`}
                        className="inline-flex items-center gap-1.5 max-w-full text-left text-[#0A84FF] hover:underline"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="flex flex-col min-w-0">
                          <span className="truncate">{file.fileName}</span>
                          <span className="text-[11px] text-text-secondary">{file.fieldLabel}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onExit}
                  className="apple-btn-secondary min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-medium"
                >
                  Return to Portal Home
                </button>
              </div>
            </div>
          )}

          {phase.kind === 'already_registered' && (
            <div className="apple-card rounded-[22px] p-6 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-success shrink-0 mt-0.5" />
                  <div>
                    <h1 className="text-[20px] font-semibold text-on-surface">
                      Batch Registration Already Verified
                    </h1>
                    <p className="text-[13.5px] text-text-secondary mt-0.5">
                      Your profile for {phase.linkDoc.batchName} is locked and ready for upcoming reviews.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSwitchAccount()}
                  className="inline-flex items-center gap-1.5 text-[12.5px] text-text-secondary hover:text-on-surface"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
              </div>

              <div className="apple-surface-inset rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Department Reg. No.</span>
                  <span className="font-mono text-on-surface font-medium">
                    {displayRegNo(phase.student.regNo)}
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Student Name</span>
                  <span className="text-on-surface font-medium">{phase.student.name}</span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Mobile Number</span>
                  <span className="font-mono text-on-surface">{phase.student.mobile || '—'}</span>
                </div>
                <div>
                  <span className="text-[11.5px] text-text-secondary block">Assigned Guide</span>
                  <span className="text-on-surface font-medium">
                    {phase.student.guideName || 'None'}
                  </span>
                </div>
              </div>

              <p className="text-[12.5px] text-text-secondary">
                Need to update your mobile number or guide? Contact the Department Admin.
              </p>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onExit}
                  className="apple-btn-secondary min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-medium"
                >
                  Return to Portal Home
                </button>
              </div>
            </div>
          )}

          {(phase.kind === 'ready_registration' ||
            phase.kind === 'ready_onboarding_for_review') && (() => {
            const guideOptions = Array.from(
              new Set((phase.linkDoc.guideNames ?? []).map((g) => g.trim()).filter(Boolean))
            );
            const isReviewStep = phase.kind === 'ready_onboarding_for_review';
            const returnReviewTitle =
              phase.kind === 'ready_registration' ? phase.returnReviewTitle : undefined;
            return (
              <form
                onSubmit={(e) => void handleRegistrationSubmit(e)}
                className="apple-card rounded-[22px] p-6 sm:p-8 flex flex-col gap-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div>
                    <span className="text-[12px] font-medium text-[#0A84FF]">
                      {phase.linkDoc.batchName}
                      {isReviewStep
                        ? ` · Step 1 of 2: Profile Verification → ${phase.review.title}`
                        : returnReviewTitle
                        ? ` · Step 1: Registration First → ${returnReviewTitle}`
                        : ' · Student Registration'}
                    </span>
                    <h1 className="text-[22px] font-semibold text-on-surface mt-1">
                      Confirm Student Profile
                    </h1>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSwitchAccount()}
                    className="inline-flex items-center gap-1.5 text-[12.5px] text-text-secondary hover:text-on-surface"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Switch Account</span>
                  </button>
                </div>

                {returnReviewTitle && (
                  <div
                    role="status"
                    className="rounded-[12px] bg-warning/10 border border-warning/30 px-4 py-3 text-[13px] text-warning flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Registration required before this review.</strong> Complete your
                      batch registration below first. After registering, reopen the{' '}
                      <strong>{returnReviewTitle}</strong> QR to submit your review form.
                    </span>
                  </div>
                )}

                {/* Locked Identity Fields */}
                <div className="apple-surface-inset rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-medium text-text-secondary flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Department Reg. No. (Locked)</span>
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={displayRegNo(phase.student.regNo)}
                      className="w-full rounded-[10px] bg-black/40 border border-white/[0.08] px-3.5 py-2.5 text-[14px] font-mono text-on-surface cursor-not-allowed"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] font-medium text-text-secondary flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Student Name (Locked)</span>
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={phase.student.name}
                      className="w-full rounded-[10px] bg-black/40 border border-white/[0.08] px-3.5 py-2.5 text-[14px] text-on-surface cursor-not-allowed"
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <span className="text-[11.5px] text-text-secondary">
                      Verified Email: <span className="font-mono text-on-surface">{phase.student.email}</span> · Spelling corrections can only be made by the Department Admin.
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-on-surface">
                      Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="e.g., 9876543210"
                      className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-on-surface">
                      Project Guide / Mentor
                    </label>
                    <select
                      value={guideOptions.includes(guideName) ? guideName : 'None'}
                      onChange={(e) => setGuideName(e.target.value)}
                      className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                    >
                      <option value="None">None</option>
                      {guideOptions.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] text-text-secondary">
                      {guideOptions.length === 0
                        ? 'No staff assigned to this batch yet — assigned to None. Admin can update later.'
                        : 'Select your assigned faculty guide or leave as None.'}
                    </span>
                  </div>
                </div>

                {formError && (
                  <div className="rounded-[12px] bg-danger/10 border border-danger/30 p-3.5 text-[13px] text-danger">
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitBusy}
                  className="apple-btn-primary min-h-[46px] px-5 rounded-[12px] text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitBusy && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
                  <span>
                    {isReviewStep
                      ? `Verify Profile & Continue to ${phase.review.title}`
                      : returnReviewTitle
                      ? 'Complete Registration First'
                      : 'Complete Batch Registration'}
                  </span>
                </button>
              </form>
            );
          })()}

          {phase.kind === 'ready_review' && (
            <form
              onSubmit={(e) => void handleReviewSubmit(e)}
              className="apple-card rounded-[22px] p-6 sm:p-8 flex flex-col gap-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <span className="text-[12px] font-medium text-[#0A84FF]">
                    {phase.linkDoc.batchName} · {phase.review.title}
                  </span>
                  <h1 className="text-[22px] font-semibold text-on-surface mt-1">
                    Review Submission Form
                  </h1>
                  {phase.review.description && (
                    <p className="text-[13.5px] text-text-secondary mt-1">
                      {phase.review.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSwitchAccount()}
                  className="inline-flex items-center gap-1.5 text-[12.5px] text-text-secondary hover:text-on-surface"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
              </div>

              {/* Locked Identity Fields */}
              <div className="apple-surface-inset rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-text-secondary flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                    <span>Department Reg. No. (Locked)</span>
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={displayRegNo(phase.student.regNo)}
                    className="w-full rounded-[10px] bg-black/40 border border-white/[0.08] px-3.5 py-2.5 text-[14px] font-mono text-on-surface cursor-not-allowed"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-text-secondary flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                    <span>Student Name (Locked)</span>
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={phase.student.name}
                    className="w-full rounded-[10px] bg-black/40 border border-white/[0.08] px-3.5 py-2.5 text-[14px] text-on-surface cursor-not-allowed"
                  />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-text-secondary">
                  <span>
                    Assigned Guide:{' '}
                    <strong className="text-on-surface">
                      {phase.student.guideName || 'None'}
                    </strong>
                  </span>
                  <span className="font-mono">{phase.student.email}</span>
                </div>
              </div>

              {/* Project identity carried from earlier reviews */}
              {phase.priorSubmissions.length > 0 &&
                (projectInfo.title || projectInfo.description) && (
                  <div className="rounded-[16px] border border-[#0A84FF]/25 bg-[#0A84FF]/[0.06] p-4 sm:p-5 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                      <h2 className="text-[14px] font-semibold text-on-surface">
                        Project Details
                      </h2>
                      {projectInfo.titleSource && (
                        <span className="text-[11.5px] text-text-secondary">
                          carried from {projectInfo.titleSource}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-2.5">
                      <div>
                        <span className="text-[11.5px] text-text-secondary">Project Title</span>
                        <p className="text-[13.5px] text-on-surface">
                          {projectInfo.title || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11.5px] text-text-secondary">Description</span>
                        <p className="text-[13.5px] text-on-surface whitespace-pre-wrap">
                          {projectInfo.description || '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

              {/* Carried-Forward Previous Review Information (Read-Only) */}
              {carriedForwardValues.length > 0 && (
                <div className="flex flex-col gap-3 rounded-[16px] bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#0A84FF]" />
                    <h2 className="text-[14px] font-semibold text-on-surface">
                      Previous Review Record (Read-Only)
                    </h2>
                  </div>
                  <div className="flex flex-col gap-3">
                    {carriedForwardValues.map((item) => (
                      <div
                        key={`${item.sourceReviewId}_${item.fieldId}`}
                        className="flex flex-col gap-1 border-t border-white/[0.06] pt-2.5 first:border-t-0 first:pt-0"
                      >
                        <span className="text-[12px] text-text-secondary">
                          {item.sourceReviewTitle} · {item.label}
                        </span>
                        <p className="text-[13.5px] text-on-surface whitespace-pre-wrap">
                          {item.value}
                        </p>
                        {item.fileMeta && (
                          <button
                            type="button"
                            onClick={() => {
                              void downloadStoredDocument(item.fileMeta!).catch((err) =>
                                setFormError(
                                  err instanceof Error ? err.message : 'Unable to download document.'
                                )
                              );
                            }}
                            className="text-[12.5px] text-[#0A84FF] hover:underline inline-flex items-center gap-1 self-start"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Download previously submitted document</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Dynamic Review Fields */}
              <div className="flex flex-col gap-5">
                {phase.review.formFields.map((field) => {
                  if (field.type === 'heading') {
                    return (
                      <div
                        key={field.id}
                        className="pt-2 border-t border-white/[0.08] first:border-t-0 first:pt-0"
                      >
                        <h3 className="text-[16px] font-semibold text-on-surface">
                          {field.label}
                        </h3>
                        {field.helperText && (
                          <p className="text-[12.5px] text-text-secondary mt-0.5">
                            {field.helperText}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (field.type === 'file') {
                    const uploaded = uploadedFiles.find((f) => f.fieldId === field.id);
                    const priorFile = findPriorFile(field, priorEntries);
                    const pct = uploadProgress[field.id];
                    const formats = field.acceptedFormats?.length
                      ? field.acceptedFormats
                      : [...ALLOWED_UPLOAD_FORMATS];

                    return (
                      <div key={field.id} className="flex flex-col gap-2">
                        <label className="text-[13.5px] font-medium text-on-surface">
                          {field.label}
                          {field.required && <span className="text-danger ml-1">*</span>}
                        </label>
                        {field.helperText && (
                          <p className="text-[12px] text-text-secondary">{field.helperText}</p>
                        )}

                        {uploaded ? (
                          <div className="rounded-[12px] bg-white/[0.04] border border-white/[0.1] p-3.5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void downloadStoredDocument(uploaded).catch((err) =>
                                      setFormError(
                                        err instanceof Error ? err.message : 'Unable to download document.'
                                      )
                                    );
                                  }}
                                  className="text-[13.5px] font-medium text-on-surface hover:text-[#0A84FF] truncate block text-left"
                                >
                                  {uploaded.fileName}
                                </button>
                                <span className="text-[11.5px] text-text-secondary font-mono">
                                  {(uploaded.fileSize / (1024 * 1024)).toFixed(2)} MB
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setUploadedFiles((prev) =>
                                  prev.filter((f) => f.fieldId !== field.id)
                                )
                              }
                              className="p-2 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.06]"
                              aria-label="Remove uploaded file"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ) : priorFile && !revealUpload[field.id] ? (
                          <div className="rounded-[12px] border border-success/30 bg-success/10 p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                              <div className="min-w-0">
                                <span className="block text-[12.5px] font-medium text-success">
                                  Submitted in {priorFile.reviewTitle}
                                </span>
                                <span className="block text-[12.5px] text-on-surface truncate">
                                  {priorFile.file!.fileName}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 sm:ml-auto shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  void downloadStoredDocument(priorFile.file!).catch((err) =>
                                    setFormError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to download document.'
                                    )
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-[8px] bg-white/[0.06] px-2.5 py-1.5 text-[12px] text-[#0A84FF] hover:bg-white/[0.1]"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Download</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealUpload((prev) => ({ ...prev, [field.id]: true }))
                                }
                                className="rounded-[8px] px-2.5 py-1.5 text-[12px] text-text-secondary hover:text-on-surface"
                              >
                                Replace
                              </button>
                            </div>
                          </div>
                        ) : pct !== undefined ? (
                          <div className="rounded-[14px] border border-[#0A84FF]/35 bg-black/30 p-5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Loader2 className="w-5 h-5 text-[#0A84FF] motion-safe:animate-spin shrink-0" />
                              <div className="min-w-0">
                                <span className="block text-[13.5px] font-medium text-on-surface">
                                  Uploading document... {pct}%
                                </span>
                                <span className="block text-[12px] text-text-secondary">
                                  Keep this tab open until upload finishes
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => cancelFileUpload(field.id)}
                              className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12px] font-medium inline-flex items-center gap-1 shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2">
                            <label className="cursor-pointer rounded-[14px] border border-dashed border-white/[0.18] hover:border-[#0A84FF]/60 bg-black/30 p-5 flex flex-col items-center justify-center gap-2 text-center transition-colors">
                              <UploadCloud className="w-6 h-6 text-[#0A84FF]" />
                              <span className="text-[13.5px] font-medium text-on-surface">
                                {`Click to upload (${formats.join(', ').toUpperCase()})`}
                              </span>
                              <span className="text-[12px] text-text-secondary">
                                Max size {Math.min(field.maxFileSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB)} MB
                              </span>
                              <input
                                type="file"
                                accept={UPLOAD_FORMAT_ACCEPT_STRING}
                                className="sr-only"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  e.currentTarget.value = '';
                                  void handleFileUpload(
                                    field.id,
                                    field.label,
                                    formats,
                                    Math.min(field.maxFileSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB),
                                    file
                                  );
                                }}
                              />
                            </label>
                            {priorFile && revealUpload[field.id] && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealUpload((prev) => ({ ...prev, [field.id]: false }))
                                }
                                className="self-end text-[12px] text-text-secondary hover:text-on-surface"
                              >
                                Cancel Replace (keep {priorFile.file?.fileName})
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div key={field.id} className="flex flex-col gap-1.5">
                      <label className="text-[13.5px] font-medium text-on-surface">
                        {field.label}
                        {field.required && <span className="text-danger ml-1">*</span>}
                      </label>
                      {field.helperText && (
                        <p className="text-[12px] text-text-secondary">{field.helperText}</p>
                      )}
                      {prefillSources[field.id] && (
                        <p className="text-[11.5px] text-[#0A84FF] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>Prefilled from {prefillSources[field.id]}</span>
                        </p>
                      )}

                      {field.type === 'textarea' ? (
                        <textarea
                          rows={4}
                          required={field.required}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) =>
                            setAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))
                          }
                          placeholder={field.placeholder || ''}
                          className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                        />
                      ) : field.type === 'select' ? (
                        <select
                          required={field.required}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) =>
                            setAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))
                          }
                          className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                        >
                          <option value="">Select an option</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={
                            field.type === 'number'
                              ? 'number'
                              : field.type === 'url'
                              ? 'url'
                              : field.type === 'date'
                              ? 'date'
                              : 'text'
                          }
                          required={field.required}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [field.id]:
                                field.type === 'number'
                                  ? e.target.value === ''
                                    ? ''
                                    : Number(e.target.value)
                                  : e.target.value,
                            }))
                          }
                          placeholder={field.placeholder || ''}
                          className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {formError && (
                <div className="rounded-[12px] bg-danger/10 border border-danger/30 p-3.5 text-[13px] text-danger">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitBusy || Object.keys(uploadProgress).length > 0}
                className="apple-btn-primary min-h-[46px] px-5 rounded-[12px] text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitBusy && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
                <span>
                  {phase.existingSubmission ? 'Update Review Submission' : 'Submit Review Form'}
                </span>
              </button>
            </form>
          )}

          {phase.kind === 'submitted' && (
            <div className="apple-card rounded-[22px] p-7 sm:p-8 flex flex-col gap-5 border border-success/30">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-success shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-[21px] font-semibold text-on-surface">
                    {phase.title}
                  </h1>
                  <p className="text-[14px] text-text-secondary mt-1 leading-relaxed">
                    {phase.subtitle}
                  </p>
                </div>
              </div>

              <div className="apple-surface-inset rounded-[14px] p-4 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <span className="text-text-secondary">
                  Student: <strong className="text-on-surface">{phase.studentName}</strong>
                </span>
                <span className="font-mono text-[#0A84FF]">{displayRegNo(phase.regNo)}</span>
              </div>

              {showCloseNotice ? (
                <div className="rounded-[12px] bg-success/10 border border-success/30 px-4 py-3.5 text-[13.5px] text-success text-center">
                  Thank you! Your response has been recorded successfully. You may now close
                  this tab / browser.
                </div>
              ) : (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCloseNotice(true);
                      try {
                        window.close();
                      } catch {
                        // Browsers only close script-opened windows; the
                        // notice above then tells the student to close manually.
                      }
                    }}
                    className="apple-btn-primary min-h-[42px] px-5 rounded-[11px] text-[13.5px] font-semibold inline-flex items-center gap-2"
                  >
                    <X className="w-4 h-4" />
                    <span>Close</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
