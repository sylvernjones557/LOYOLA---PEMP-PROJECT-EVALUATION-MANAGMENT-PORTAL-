import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Lock,
  Save,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';
import {
  computeEvaluationTotal,
  computeMarkingSchemeTotal,
  formatScore,
  formatSubmissionTime,
} from '../utils/scoring';
import { displayRegNo, regNoMatches } from '../utils/regNo';
import { downloadStoredDocument } from '../utils/storageClient';
import { collectStudentDocuments, reviewMeta } from '../utils/carryForward';
import { isGuideStudent } from '../utils/guideStudents';

export function FacultyEvaluateView() {
  const {
    activeBatch,
    matchedFaculty,
    students,
    reviews,
    submissions,
    evaluations,
    selectedReviewId,
    setSelectedReviewId,
    selectedStudentId,
    setSelectedStudentId,
    saveEvaluationDraft,
    submitEvaluation,
    showToast,
  } = usePortal();

  const [search, setSearch] = useState('');
  const [guideOnlyList, setGuideOnlyList] = useState(false);
  const [criterionScores, setCriterionScores] = useState<Record<string, number>>({});
  const [remarks, setRemarks] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  const activeStudents = useMemo(
    () => students.filter((s) => s.active),
    [students]
  );

  const selectedReview = useMemo(
    () => reviews.find((r) => r.id === selectedReviewId) ?? reviews[0] ?? null,
    [reviews, selectedReviewId]
  );

  const selectedStudent = useMemo(() => {
    if (selectedStudentId) {
      const found = activeStudents.find((s) => s.id === selectedStudentId);
      if (found) return found;
    }
    return activeStudents[0] ?? null;
  }, [activeStudents, selectedStudentId]);

  const guideStudentCount = useMemo(
    () => activeStudents.filter((s) => isGuideStudent(s, matchedFaculty?.name)).length,
    [activeStudents, matchedFaculty]
  );

  const filteredStudents = useMemo(() => {
    const scoped = guideOnlyList
      ? activeStudents.filter((s) => isGuideStudent(s, matchedFaculty?.name))
      : activeStudents;
    const q = search.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (s) =>
        regNoMatches(s.regNo, q) ||
        s.name.toLowerCase().includes(q) ||
        s.projectTitle.toLowerCase().includes(q)
    );
  }, [activeStudents, guideOnlyList, matchedFaculty, search]);

  const currentSubmission = useMemo(() => {
    if (!selectedReview || !selectedStudent) return null;
    return (
      submissions.find(
        (s) => s.reviewId === selectedReview.id && s.studentId === selectedStudent.id
      ) ?? null
    );
  }, [selectedReview, selectedStudent, submissions]);

  // Every document this student submitted, across every review of the batch.
  const studentDocs = useMemo(() => {
    if (!selectedStudent) return [];
    const meta = reviewMeta(reviews);
    return collectStudentDocuments(
      submissions,
      selectedStudent.id,
      meta.titleById,
      meta.orderById
    );
  }, [selectedStudent, submissions, reviews]);

  const myEvalsByStudent = useMemo(() => {
    const map = new Map<string, (typeof evaluations)[number]>();
    if (!selectedReview || !matchedFaculty) return map;
    for (const ev of evaluations) {
      if (ev.reviewId === selectedReview.id && ev.facultyId === matchedFaculty.id) {
        map.set(ev.studentId, ev);
      }
    }
    return map;
  }, [evaluations, matchedFaculty, selectedReview]);

  const submittedStudentSet = useMemo(() => {
    const set = new Set<string>();
    if (!selectedReview) return set;
    for (const s of submissions) {
      if (s.reviewId === selectedReview.id) set.add(s.studentId);
    }
    return set;
  }, [selectedReview, submissions]);

  const existingEvaluation = useMemo(() => {
    if (!selectedStudent) return null;
    return myEvalsByStudent.get(selectedStudent.id) ?? null;
  }, [myEvalsByStudent, selectedStudent]);

  // Hydrate grading controls whenever student / review / saved record changes
  useEffect(() => {
    if (!selectedReview) {
      setCriterionScores({});
      setRemarks('');
      return;
    }
    const baseScores: Record<string, number> = {};
    for (const crit of selectedReview.markingScheme) {
      baseScores[crit.id] = existingEvaluation?.criterionScores?.[crit.id] ?? 0;
    }
    setCriterionScores(baseScores);
    setRemarks(existingEvaluation?.remarks ?? '');
  }, [existingEvaluation, selectedReview, selectedStudent?.id]);

  // Carried-forward read-only answers from prior reviews for this student
  const carriedForwardItems = useMemo(() => {
    if (!selectedReview || !selectedStudent) return [];
    return (selectedReview.carryForwardFields ?? []).map((refItem) => {
      const priorSub = submissions.find(
        (s) =>
          s.reviewId === refItem.sourceReviewId && s.studentId === selectedStudent.id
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
            ? priorFile.fileName
            : 'No response recorded',
        fileMeta: priorFile,
      };
    });
  }, [selectedReview, selectedStudent, submissions]);

  // Full record of every earlier review this student submitted (applies when
  // the selected review is order > 0): every question + reply from those
  // reviews and their downloadable documents - not only the fields that
  // were configured for carry-forward into the current review.
  const previousReviewRecords = useMemo(() => {
    if (!selectedReview || !selectedStudent) return [];
    const reviewById = new Map(reviews.map((r) => [r.id, r]));
    return submissions
      .filter(
        (s) =>
          s.studentId === selectedStudent.id &&
          s.reviewId !== selectedReview.id &&
          (reviewById.get(s.reviewId)?.order ?? 0) < selectedReview.order
      )
      .sort(
        (a, b) =>
          (reviewById.get(a.reviewId)?.order ?? 0) -
          (reviewById.get(b.reviewId)?.order ?? 0)
      )
      .map((sub) => {
        const rev = reviewById.get(sub.reviewId);
        const knownFieldIds = new Set((rev?.formFields ?? []).map((f) => f.id));
        const qa: Array<{ key: string; label: string; value: string }> = [];
        const pushQa = (key: string, label: string, ans: unknown) => {
          qa.push({
            key,
            label,
            value:
              ans !== undefined && ans !== null && String(ans).trim() !== ''
                ? String(ans)
                : '—',
          });
        };
        for (const f of rev?.formFields ?? []) {
          if (f.type === 'heading' || f.type === 'file') continue;
          pushQa(f.id, sub.answerLabels?.[f.id] ?? f.label, sub.answers?.[f.id]);
        }
        for (const [fid, ans] of Object.entries(sub.answers ?? {})) {
          if (knownFieldIds.has(fid)) continue;
          pushQa(fid, sub.answerLabels?.[fid] ?? fid, ans);
        }
        return { sub, title: rev?.title ?? sub.reviewId, qa };
      });
  }, [selectedReview, selectedStudent, submissions, reviews]);

  // Compact previous-performance summary so staff can recognise the student
  // in later reviews: what they submitted earlier and my own marks per
  // earlier review (staff evaluation lists only contain own evaluations).
  const previousSummary = useMemo(() => {
    if (!selectedReview || !selectedStudent) return [];
    return reviews
      .filter((r) => r.order < selectedReview.order)
      .sort((a, b) => a.order - b.order)
      .map((rev) => {
        const sub = submissions.find(
          (s) => s.reviewId === rev.id && s.studentId === selectedStudent.id
        );
        const myEval = evaluations.find(
          (e) =>
            e.reviewId === rev.id &&
            e.studentId === selectedStudent.id &&
            (!matchedFaculty || e.facultyId === matchedFaculty.id)
        );
        return {
          review: rev,
          submitted: Boolean(sub),
          submittedAt: sub?.submittedAt,
          fileCount: sub?.uploadedFiles.length ?? 0,
          myMarks: myEval ? myEval.totalMarks : null,
        };
      })
      .filter((row) => row.submitted || row.myMarks !== null);
  }, [selectedReview, selectedStudent, reviews, submissions, evaluations, matchedFaculty]);

  if (!activeBatch) {
    return (
      <div className="staff-console">
        <div className="staff-panel p-8 text-center text-[13px] text-[var(--sc-muted)]">
          Select a batch to evaluate students.
        </div>
      </div>
    );
  }

  if (!selectedReview) {
    return (
      <div className="staff-console">
        <div className="staff-panel p-8 text-center text-[13px] text-[var(--sc-muted)]">
          No reviews configured for {activeBatch.name}.
        </div>
      </div>
    );
  }

  const maxMarks = computeMarkingSchemeTotal(selectedReview.markingScheme);
  const liveTotal = computeEvaluationTotal(criterionScores, selectedReview.markingScheme);
  const isSubmittedLocked = existingEvaluation?.status === 'Submitted';
  const evaluationPaused = !selectedReview.evaluationOpen;
  // Absent = evaluation started for this review and the student has no
  // submission. Absent students must never be evaluated.
  const evaluationStarted =
    selectedReview.evaluationOpen === true ||
    evaluations.some((e) => e.reviewId === selectedReview.id);
  const studentAbsent = evaluationStarted && !currentSubmission;
  const isHalfRegistered = selectedStudent?.registrationStatus === 'Pending';
  const gradingLocked = isSubmittedLocked || evaluationPaused || studentAbsent;

  const handleScoreChange = (critId: string, maxVal: number, raw: number) => {
    if (gradingLocked) return;
    const clamped = Math.max(0, Math.min(maxVal, Number.isFinite(raw) ? raw : 0));
    const rounded = Math.round(clamped * 2) / 2;
    setCriterionScores((prev) => ({ ...prev, [critId]: rounded }));
  };

  const handleSaveDraft = async () => {
    if (!selectedStudent || gradingLocked) return;
    setSavingDraft(true);
    try {
      await saveEvaluationDraft({
        batchId: activeBatch.id,
        reviewId: selectedReview.id,
        studentId: selectedStudent.id,
        criterionScores,
        remarks,
      });
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to save draft evaluation.'), 'warning');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmitFinal = async () => {
    if (!selectedStudent || gradingLocked) return;
    setSubmitting(true);
    try {
      await submitEvaluation({
        batchId: activeBatch.id,
        reviewId: selectedReview.id,
        studentId: selectedStudent.id,
        criterionScores,
        remarks,
      });
      setConfirmSubmitOpen(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to submit evaluation.'), 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileDownload = (file: Parameters<typeof downloadStoredDocument>[0]) => {
    void downloadStoredDocument(file).catch((err) =>
      showToast(err instanceof Error ? err.message : 'Unable to download file', 'warning')
    );
  };

  const currentStudentIndex = selectedStudent
    ? activeStudents.findIndex((s) => s.id === selectedStudent.id)
    : -1;
  const prevStudent = currentStudentIndex > 0 ? activeStudents[currentStudentIndex - 1] : null;
  const nextStudent =
    currentStudentIndex >= 0 && currentStudentIndex < activeStudents.length - 1
      ? activeStudents[currentStudentIndex + 1]
      : null;

  return (
    <div className="staff-console staff-enter flex flex-col gap-5">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <p className="text-[12px] text-[var(--sc-muted)] truncate">
            {activeBatch.name}
            <span className="text-[var(--sc-dim)]"> / </span>
            {matchedFaculty?.name || 'Staff Evaluator'}
          </p>
          <h1 className="text-[22px] font-semibold tracking-[-0.01em] truncate">
            Evaluate — {selectedReview.title}
          </h1>
        </div>

        <label className="flex flex-col gap-1.5 sm:min-w-[260px]">
          <span className="staff-label">Review</span>
          <select
            aria-label="Select review"
            value={selectedReview.id}
            onChange={(e) => setSelectedReviewId(e.target.value)}
            className="staff-input"
          >
            {reviews.map((rev) => (
              <option key={rev.id} value={rev.id}>
                {rev.title} ({rev.totalMaxMarks} marks)
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Notices */}
      {evaluationPaused && (
        <div
          role="status"
          className="rounded-[8px] border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2.5 flex items-start gap-2 text-[12.5px] text-amber-300"
        >
          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Evaluation is <strong>OFF</strong> for this review. You can inspect profiles and files; mark entry is locked.
          </span>
        </div>
      )}

      {studentAbsent && (
        <div
          role="alert"
          className="rounded-[8px] border border-red-400/25 bg-red-400/[0.07] px-3.5 py-2.5 flex items-start gap-2 text-[12.5px] text-red-300"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            <strong>Marked Absent</strong> — no submission was received for {selectedReview.title}. Evaluation is not allowed for absent students.
          </span>
        </div>
      )}

      {/* Mobile student switcher */}
      {activeStudents.length > 0 && (
        <div className="lg:hidden staff-panel p-2 flex items-center gap-2">
          <button
            type="button"
            disabled={!prevStudent}
            onClick={() => prevStudent && setSelectedStudentId(prevStudent.id)}
            aria-label="Previous student"
            className="staff-btn staff-btn-secondary px-2.5 shrink-0 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            aria-label="Select student"
            value={selectedStudent?.id || ''}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="staff-input flex-1 min-w-0"
          >
            {activeStudents.map((st) => (
              <option key={st.id} value={st.id}>
                {displayRegNo(st.regNo)} — {st.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!nextStudent}
            onClick={() => nextStudent && setSelectedStudentId(nextStudent.id)}
            aria-label="Next student"
            className="staff-btn staff-btn-secondary px-2.5 shrink-0 disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Student list */}
        <aside className="hidden lg:flex lg:col-span-4 staff-panel flex-col sticky top-[76px]">
          <div className="p-3 flex flex-col gap-2 border-b border-white/[0.08]">
            <div className="flex items-center justify-between">
              <span className="staff-label">Students</span>
              <span className="text-[11.5px] font-mono text-[var(--sc-dim)]">
                {filteredStudents.length} /{' '}
                {guideOnlyList ? guideStudentCount : activeStudents.length}
              </span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--sc-dim)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter students…"
                className="staff-input staff-input-with-icon"
              />
            </div>
            {matchedFaculty && (
              <button
                type="button"
                onClick={() => setGuideOnlyList((v) => !v)}
                aria-pressed={guideOnlyList}
                className={`staff-chip self-start cursor-pointer ${
                  guideOnlyList ? 'staff-chip-accent' : 'staff-chip-neutral'
                }`}
              >
                {guideOnlyList
                  ? `Showing my guide students (${guideStudentCount})`
                  : `Show only my guide students (${guideStudentCount})`}
              </button>
            )}
          </div>

          <div className="p-1.5 flex flex-col gap-0.5 max-h-[calc(100vh-220px)] overflow-y-auto">
            {filteredStudents.map((st) => {
              const isSelected = selectedStudent?.id === st.id;
              const ev = myEvalsByStudent.get(st.id);
              const hasSub = submittedStudentSet.has(st.id);
              const absent = evaluationStarted && !hasSub;

              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStudentId(st.id)}
                  className={`staff-halo w-full text-left rounded-[6px] px-3 py-2.5 border-l-2 transition-[background-color,border-color,box-shadow] duration-200 flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-[var(--sc-accent)] bg-white/[0.07]'
                      : 'border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11.5px] font-mono text-[var(--sc-dim)]">
                        {displayRegNo(st.regNo)}
                      </span>
                      {st.registrationStatus === 'Pending' && (
                        <span className="staff-chip staff-chip-warn">Half Registration</span>
                      )}
                    </div>
                    <p className="text-[13px] font-medium truncate mt-0.5">{st.name}</p>
                    <p
                      className={`text-[11.5px] mt-0.5 ${
                        absent ? 'text-red-300' : hasSub ? 'text-emerald-300' : 'text-[var(--sc-dim)]'
                      }`}
                    >
                      {absent ? 'Absent' : hasSub ? 'Submitted' : 'No submission'}
                      {isGuideStudent(st, matchedFaculty?.name) && (
                        <span className="text-[#7DBCFF]"> · Your guide student</span>
                      )}
                    </p>
                  </div>

                  {ev ? (
                    <span className="text-[12px] font-mono tabular-nums shrink-0 text-[var(--sc-text)]">
                      {formatScore(ev.totalMarks)}
                    </span>
                  ) : absent ? (
                    <XCircle className="w-3.5 h-3.5 text-red-300 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Student record + evaluation */}
        {!selectedStudent ? (
          <div className="lg:col-span-8 staff-panel p-8 text-center text-[13px] text-[var(--sc-muted)]">
            No active students in this batch yet.
          </div>
        ) : (
          <div className="lg:col-span-8 flex flex-col gap-4">
            {/* Student record */}
            <section className="staff-panel">
              <div className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap text-[12px]">
                    <span className="font-mono font-medium text-[var(--sc-muted)]">
                      {displayRegNo(selectedStudent.regNo)}
                    </span>
                    <span className="font-mono text-[var(--sc-dim)] truncate">
                      {selectedStudent.email}
                    </span>
                    {selectedStudent.mobile && (
                      <span className="font-mono text-[var(--sc-dim)]">{selectedStudent.mobile}</span>
                    )}
                    {isHalfRegistered && (
                      <span className="staff-chip staff-chip-warn">Half Registration</span>
                    )}
                    {studentAbsent && (
                      <span className="staff-chip staff-chip-danger">Absent</span>
                    )}
                  </div>
                  <h2 className="text-[18px] font-semibold mt-1">{selectedStudent.name}</h2>
                  <p className="text-[12.5px] text-[var(--sc-muted)] mt-0.5">
                    {selectedStudent.projectTitle || 'Project title not set'}
                    {selectedStudent.projectDomain ? ` · ${selectedStudent.projectDomain}` : ''}
                    {selectedStudent.guideName ? ` · Guide: ${selectedStudent.guideName}` : ''}
                  </p>
                </div>

                {existingEvaluation && (
                  <span
                    className={`staff-chip ${
                      isSubmittedLocked ? 'staff-chip-success' : 'staff-chip-warn'
                    }`}
                  >
                    {isSubmittedLocked ? 'Marks submitted' : 'Draft saved'}
                  </span>
                )}
              </div>

              <div className="p-4 flex flex-col gap-4">
                {/* Current review submission */}
                <div className="flex flex-col gap-2.5">
                  <span className="staff-label">
                    {selectedReview.title} — student submission
                  </span>
                  {!currentSubmission ? (
                    <p className="text-[13px] text-[var(--sc-muted)]">
                      No submission received for this review.
                    </p>
                  ) : (
                    <>
                      {selectedReview.formFields.filter(
                        (f) => f.type !== 'heading' && f.type !== 'file'
                      ).length > 0 && (
                        <dl className="rounded-[8px] border border-white/[0.08] divide-y divide-white/[0.07]">
                          {selectedReview.formFields
                            .filter((f) => f.type !== 'heading' && f.type !== 'file')
                            .map((field) => {
                              const ans = currentSubmission.answers?.[field.id];
                              return (
                                <div key={field.id} className="px-3 py-2.5">
                                  <dt className="text-[11.5px] text-[var(--sc-dim)]">{field.label}</dt>
                                  <dd className="text-[13px] whitespace-pre-wrap mt-0.5">
                                    {ans !== undefined && String(ans).trim() !== '' ? String(ans) : '—'}
                                  </dd>
                                </div>
                              );
                            })}
                        </dl>
                      )}

                      {currentSubmission.uploadedFiles.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {currentSubmission.uploadedFiles.map((file) => (
                            <button
                              key={file.storagePath}
                              type="button"
                              onClick={() => handleFileDownload(file)}
                              title={`Download ${file.fileName}`}
                              className="min-h-[42px] flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-black/20 px-2.5 py-2 text-left hover:border-white/[0.2] hover:bg-white/[0.03] transition-colors"
                            >
                              <span className="min-w-0 flex items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-[var(--sc-dim)] shrink-0" />
                                <span className="min-w-0">
                                  <span className="block truncate text-[12.5px]">{file.fileName}</span>
                                  <span className="block truncate text-[11px] text-[var(--sc-dim)]">
                                    {file.fieldLabel}
                                  </span>
                                </span>
                              </span>
                              <Download className="w-3.5 h-3.5 text-[var(--sc-muted)] shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Carried-forward fields */}
                {carriedForwardItems.length > 0 && (
                  <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-2">
                    <span className="staff-label">Carried-forward from earlier reviews (read-only)</span>
                    <dl className="rounded-[8px] border border-white/[0.08] divide-y divide-white/[0.07]">
                      {carriedForwardItems.map((item) => (
                        <div key={`${item.sourceReviewId}_${item.fieldId}`} className="px-3 py-2.5">
                          <dt className="text-[11.5px] text-[var(--sc-dim)]">
                            {item.sourceReviewTitle} · {item.label}
                          </dt>
                          <dd className="text-[13px] whitespace-pre-wrap mt-0.5">{item.value}</dd>
                          {item.fileMeta && (
                            <button
                              type="button"
                              onClick={() => handleFileDownload(item.fileMeta!)}
                              className="inline-flex items-center gap-1 text-[12px] text-[#60a5fa] hover:underline mt-1"
                            >
                              <Download className="w-3 h-3" />
                              <span>Download file</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {/* Previous review summary */}
                {previousSummary.length > 0 && (
                  <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-2">
                    <span className="staff-label">Previous reviews</span>
                    <div className="rounded-[8px] border border-white/[0.08] divide-y divide-white/[0.07]">
                      {previousSummary.map((row) => (
                        <div
                          key={row.review.id}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[12.5px]"
                        >
                          <span className="font-medium">{row.review.title}</span>
                          <span className="text-[var(--sc-muted)]">
                            {row.submitted
                              ? `Submitted${row.submittedAt ? ` · ${formatSubmissionTime(row.submittedAt)}` : ''} · ${row.fileCount} file${row.fileCount === 1 ? '' : 's'}`
                              : 'Not submitted'}
                            {row.myMarks !== null
                              ? ` · My marks: ${formatScore(row.myMarks)}/${row.review.totalMaxMarks}`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Previous reviews — full record (collapsed) */}
                {previousReviewRecords.length > 0 && (
                  <details className="border-t border-white/[0.08] pt-3">
                    <summary className="cursor-pointer select-none text-[12.5px] text-[var(--sc-muted)] hover:text-white">
                      Earlier review records — answers and files ({previousReviewRecords.length})
                    </summary>
                    <div className="flex flex-col gap-3 pt-3">
                      {previousReviewRecords.map(({ sub, title, qa }) => (
                        <div
                          key={sub.id}
                          className="rounded-[8px] border border-white/[0.08] bg-black/20 p-3 flex flex-col gap-2.5"
                        >
                          <span className="text-[12.5px] font-semibold">{title}</span>
                          {qa.length > 0 && (
                            <dl className="flex flex-col gap-2">
                              {qa.map((item) => (
                                <div key={item.key}>
                                  <dt className="text-[11.5px] text-[var(--sc-dim)]">{item.label}</dt>
                                  <dd className="text-[13px] whitespace-pre-wrap break-words mt-0.5">
                                    {item.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                          {sub.uploadedFiles.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {sub.uploadedFiles.map((file) => (
                                <button
                                  key={file.storagePath}
                                  type="button"
                                  onClick={() => handleFileDownload(file)}
                                  title={`Download ${file.fileName}`}
                                  className="min-h-[42px] flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-black/20 px-2.5 py-2 text-left hover:border-white/[0.2] transition-colors"
                                >
                                  <span className="min-w-0 flex items-center gap-2">
                                    <FileText className="w-3.5 h-3.5 text-[var(--sc-dim)] shrink-0" />
                                    <span className="min-w-0">
                                      <span className="block truncate text-[12px]">{file.fileName}</span>
                                      <span className="block truncate text-[11px] text-[var(--sc-dim)]">
                                        {file.fieldLabel}
                                      </span>
                                    </span>
                                  </span>
                                  <Download className="w-3.5 h-3.5 text-[var(--sc-muted)] shrink-0" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* All documents across reviews (collapsed) */}
                {studentDocs.length > 0 && (
                  <details className="border-t border-white/[0.08] pt-3">
                    <summary className="cursor-pointer select-none text-[12.5px] text-[var(--sc-muted)] hover:text-white">
                      All submitted files across reviews ({studentDocs.length})
                    </summary>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-3">
                      {studentDocs.map((doc) => (
                        <button
                          key={`${doc.reviewId}_${doc.file.storagePath}`}
                          type="button"
                          onClick={() => handleFileDownload(doc.file)}
                          title={`Download ${doc.file.fileName} (${doc.reviewTitle})`}
                          className="min-h-[42px] flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-black/20 px-2.5 py-2 text-left hover:border-white/[0.2] transition-colors"
                        >
                          <span className="min-w-0 flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-[var(--sc-dim)] shrink-0" />
                            <span className="min-w-0">
                              <span className="block truncate text-[12px]">{doc.file.fileName}</span>
                              <span className="block truncate text-[11px] text-[var(--sc-dim)]">
                                {doc.reviewTitle} · {doc.file.fieldLabel}
                              </span>
                            </span>
                          </span>
                          <Download className="w-3.5 h-3.5 text-[var(--sc-muted)] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            </section>

            {/* Evaluation */}
            <section className="staff-panel">
              <div className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08]">
                <div>
                  <h3 className="text-[15px] font-semibold">Evaluation</h3>
                  <p className="text-[12px] text-[var(--sc-muted)] mt-0.5">
                    Scores from active staff evaluators are averaged per student. Enter 0–{maxMarks} per criterion.
                  </p>
                </div>
                <div className="text-right">
                  <span className="staff-label block">Total score</span>
                  <span className="text-[20px] font-semibold font-mono tabular-nums">
                    {formatScore(liveTotal)}
                    <span className="text-[13px] font-normal text-[var(--sc-dim)]"> / {maxMarks}</span>
                  </span>
                </div>
              </div>

              <div className="p-4 flex flex-col gap-4">
                {isSubmittedLocked && (
                  <div className="rounded-[8px] border border-emerald-400/25 bg-emerald-400/[0.07] px-3 py-2 flex items-center gap-2 text-[12.5px] text-emerald-300">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Marks submitted and locked. Contact the batch administrator if this record needs reopening.
                    </span>
                  </div>
                )}

                <div className="divide-y divide-white/[0.07]">
                  {selectedReview.markingScheme.map((crit, idx) => {
                    const val = criterionScores[crit.id] ?? 0;
                    const pct = crit.maxMarks > 0 ? (val / crit.maxMarks) * 100 : 0;

                    return (
                      <div
                        key={crit.id}
                        className="staff-halo rounded-[8px] px-2 -mx-2 py-3.5 first:pt-0 last:pb-0 flex flex-col gap-2 transition-colors duration-150 hover:bg-white/[0.02]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="font-mono text-[11.5px] text-[var(--sc-dim)] mt-0.5 shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <label className="text-[13.5px] font-medium block">
                                {crit.label}
                                {crit.shortLabel ? (
                                  <span className="text-[var(--sc-dim)] font-normal"> · {crit.shortLabel}</span>
                                ) : null}
                              </label>
                              {crit.description && (
                                <p className="text-[12px] text-[var(--sc-muted)] mt-0.5">
                                  {crit.description}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="number"
                              min={0}
                              max={crit.maxMarks}
                              step={0.5}
                              disabled={gradingLocked}
                              value={val}
                              onChange={(e) =>
                                handleScoreChange(crit.id, crit.maxMarks, Number(e.target.value))
                              }
                              aria-label={`${crit.label} score`}
                              className="staff-input w-[76px] text-right font-mono tabular-nums"
                            />
                            <span className="text-[12px] font-mono text-[var(--sc-dim)]">
                              / {crit.maxMarks}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <input
                            type="range"
                            min={0}
                            max={crit.maxMarks}
                            step={0.5}
                            disabled={gradingLocked}
                            value={val}
                            onChange={(e) =>
                              handleScoreChange(crit.id, crit.maxMarks, Number(e.target.value))
                            }
                            style={{
                              background: `linear-gradient(to right, #3b82f6 ${pct}%, rgba(255,255,255,0.12) ${pct}%)`,
                            }}
                            className="apple-slider min-w-0 flex-1 disabled:opacity-50"
                          />
                          <span className="text-[11.5px] font-mono tabular-nums text-[var(--sc-dim)] w-[38px] text-right shrink-0">
                            {Math.round(pct)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-1.5 border-t border-white/[0.08] pt-4">
                  <label className="staff-label" htmlFor="staff-remarks">
                    Remarks / feedback
                  </label>
                  <textarea
                    id="staff-remarks"
                    rows={3}
                    disabled={gradingLocked}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Constructive comments or milestone guidance…"
                    className="staff-input"
                  />
                </div>

                {!gradingLocked && (
                  <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                    <span className="text-[12px] font-mono text-[var(--sc-muted)] tabular-nums">
                      Total {formatScore(liveTotal)} / {maxMarks}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={savingDraft || submitting}
                        onClick={() => void handleSaveDraft()}
                        className="staff-btn staff-btn-secondary"
                      >
                        {savingDraft ? (
                          <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>Save draft</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingDraft || submitting}
                        onClick={() => setConfirmSubmitOpen(true)}
                        className="staff-btn staff-btn-primary"
                      >
                        {submitting ? (
                          <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>Submit marks</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Confirm final submission dialog */}
      <AppleModal
        open={confirmSubmitOpen && Boolean(selectedStudent)}
        onClose={() => {
          if (!submitting) setConfirmSubmitOpen(false);
        }}
        labelledBy="confirm-submit-eval-title"
        rimVariant="success"
      >
        {selectedStudent && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 id="confirm-submit-eval-title" className="text-[19px] font-semibold text-on-surface">
                  Submit final marks?
                </h2>
                <p className="text-[13.5px] text-text-secondary mt-1">
                  You are submitting{' '}
                  <strong className="text-on-surface">{selectedReview.title}</strong> marks for{' '}
                  <strong className="text-on-surface">{selectedStudent.name}</strong> (
                  <span className="font-mono">{displayRegNo(selectedStudent.regNo)}</span>).
                </p>
              </div>
            </div>

            <div className="rounded-[8px] border border-white/[0.1] px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-[13px] text-text-secondary">Total score</span>
              <span className="text-[19px] font-mono font-semibold tabular-nums">
                {formatScore(liveTotal)} / {maxMarks}
              </span>
            </div>

            <p className="text-[12.5px] text-text-secondary">
              Submitted marks lock automatically until reopened by a batch administrator.
            </p>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
                className="staff-btn staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitFinal()}
                className="staff-btn staff-btn-primary"
              >
                {submitting && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
                <span>Confirm and submit</span>
              </button>
            </div>
          </div>
        )}
      </AppleModal>
    </div>
  );
}
