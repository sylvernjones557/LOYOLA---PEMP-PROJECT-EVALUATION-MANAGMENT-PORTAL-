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
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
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
    goBack,
    showToast,
  } = usePortal();

  const [search, setSearch] = useState('');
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

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeStudents;
    return activeStudents.filter(
      (s) =>
        regNoMatches(s.regNo, q) ||
        s.name.toLowerCase().includes(q) ||
        s.projectTitle.toLowerCase().includes(q)
    );
  }, [activeStudents, search]);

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
      <div className="apple-card rounded-[20px] p-8 text-center text-[14px] text-text-secondary">
        Select an academic batch to start evaluating students.
      </div>
    );
  }

  if (!selectedReview) {
    return (
      <div className="apple-card rounded-[20px] p-8 text-center text-[14px] text-text-secondary">
        No reviews configured for {activeBatch.name}.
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

  const currentStudentIndex = selectedStudent
    ? activeStudents.findIndex((s) => s.id === selectedStudent.id)
    : -1;
  const prevStudent = currentStudentIndex > 0 ? activeStudents[currentStudentIndex - 1] : null;
  const nextStudent =
    currentStudentIndex >= 0 && currentStudentIndex < activeStudents.length - 1
      ? activeStudents[currentStudentIndex + 1]
      : null;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <AnimatedBackButton
            label="Back to Student Details"
            compactLabel="Back"
            onClick={goBack}
            className="self-start mb-1 min-h-[38px]"
          />
          <span className="text-[12.5px] font-medium text-[#0A84FF] truncate">
            {activeBatch.name} · {matchedFaculty?.name || 'Staff Evaluator'}
          </span>
          <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface truncate">
            Evaluate — {selectedReview.title}
          </h1>
        </div>

        <select
          aria-label="Select review"
          value={selectedReview.id}
          onChange={(e) => setSelectedReviewId(e.target.value)}
          className="w-full sm:w-auto rounded-[11px] bg-black/50 border border-white/[0.12] px-3.5 py-2.5 text-[13.5px] text-on-surface min-h-[44px]"
        >
          {reviews.map((rev) => (
            <option key={rev.id} value={rev.id}>
              {rev.title} ({rev.totalMaxMarks} marks)
            </option>
          ))}
        </select>
      </div>

      {evaluationPaused && (
        <div
          role="status"
          className="rounded-[14px] bg-warning/10 border border-warning/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-warning"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Evaluation is <strong>OFF</strong>. You can view profiles and files; mark entry is locked.
          </span>
        </div>
      )}

      {studentAbsent && (
        <div
          role="alert"
          className="rounded-[14px] bg-danger/10 border border-danger/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-danger"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Marked Absent</strong> — no submission was received for {selectedReview.title}.
            Evaluation is not allowed for absent students.
          </span>
        </div>
      )}

      {/* Mobile Student Switcher */}
      {activeStudents.length > 0 && (
        <div className="lg:hidden apple-card rounded-[16px] p-3 flex items-center gap-2">
          <button
            type="button"
            disabled={!prevStudent}
            onClick={() => prevStudent && setSelectedStudentId(prevStudent.id)}
            aria-label="Previous student"
            className="min-w-[44px] min-h-[44px] rounded-[10px] apple-btn-secondary flex items-center justify-center disabled:opacity-35 shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            aria-label="Select student"
            value={selectedStudent?.id || ''}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="flex-1 min-w-0 min-h-[44px] rounded-[10px] bg-black/50 border border-white/[0.12] px-3 text-[13.5px] text-on-surface"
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
            className="min-w-[44px] min-h-[44px] rounded-[10px] apple-btn-secondary flex items-center justify-center disabled:opacity-35 shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Desktop Left Student Selector */}
        <aside className="hidden lg:flex lg:col-span-4 apple-card rounded-[18px] p-3.5 flex-col gap-3 sticky top-[76px]">
          <div className="relative">
            <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter students..."
              className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] pl-9 pr-3 py-2 text-[13px] text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1 max-h-[65vh] overflow-y-auto pr-1">
            {filteredStudents.map((st) => {
              const isSelected = selectedStudent?.id === st.id;
              const ev = myEvalsByStudent.get(st.id);
              const hasSub = submittedStudentSet.has(st.id);

              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStudentId(st.id)}
                  className={`w-full text-left rounded-[11px] px-3 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-[#0A84FF]/15 border border-[#0A84FF]/40'
                      : 'hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-mono">
                      <span className="text-[#0A84FF]">{displayRegNo(st.regNo)}</span>
                      <span className="text-white/20">·</span>
                      <span className={hasSub ? 'text-success' : 'text-text-secondary'}>
                        {hasSub ? 'Submitted' : 'No form'}
                      </span>
                    </div>
                    <p className="text-[13.5px] font-medium text-on-surface truncate">
                      {st.name}
                    </p>
                  </div>

                  {ev && (
                    <span
                      className={`text-[12px] font-mono tabular-nums shrink-0 ${
                        ev.status === 'Submitted' ? 'text-success' : 'text-warning'
                      }`}
                    >
                      {formatScore(ev.totalMarks)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Dossier & Grading */}
        {!selectedStudent ? (
          <div className="lg:col-span-8 apple-card rounded-[20px] p-8 text-center text-[14px] text-text-secondary">
            No active students in this batch yet.
          </div>
        ) : (
          <div className="lg:col-span-8 flex flex-col gap-5">
            {/* Student Identity + Submission Dossier */}
            <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
                <div>
                  <div className="flex items-center gap-2 text-[12.5px] font-mono flex-wrap">
                    <span className="text-[#0A84FF]">{displayRegNo(selectedStudent.regNo)}</span>
                    <span className="text-white/20">·</span>
                    <span className="text-text-secondary">{selectedStudent.email}</span>
                    {selectedStudent.mobile && (
                      <>
                        <span className="text-white/20">·</span>
                        <span className="text-text-secondary">{selectedStudent.mobile}</span>
                      </>
                    )}
                    {isHalfRegistered && (
                      <span className="inline-flex items-center rounded-full bg-warning/15 border border-warning/35 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-warning">
                        Half Registration
                      </span>
                    )}
                  </div>
                  <h2 className="text-[20px] font-semibold text-on-surface mt-0.5">
                    {selectedStudent.name}
                  </h2>
                  <p className="text-[13.5px] text-text-secondary mt-0.5">
                    {selectedStudent.projectTitle || 'Project title pending'}
                    {selectedStudent.projectDomain ? ` · ${selectedStudent.projectDomain}` : ''}
                    {selectedStudent.guideName ? ` · Guide: ${selectedStudent.guideName}` : ''}
                  </p>
                </div>

                {existingEvaluation && (
                  <span
                    className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${
                      isSubmittedLocked ? 'text-success' : 'text-warning'
                    }`}
                  >
                    {isSubmittedLocked ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{existingEvaluation.status}</span>
                  </span>
                )}
              </div>

              {/* Carried Forward Previous Review Fields */}
              {carriedForwardItems.length > 0 && (
                <div className="apple-surface-inset rounded-[14px] p-4 flex flex-col gap-2.5">
                  <div className="flex items-center gap-2 text-[12.5px] font-semibold text-on-surface">
                    <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                    <span>Carried-Forward Previous Review Record (Read-Only)</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5">
                    {carriedForwardItems.map((item) => (
                      <div
                        key={`${item.sourceReviewId}_${item.fieldId}`}
                        className="border-t border-white/[0.06] pt-2 first:border-t-0 first:pt-0"
                      >
                        <span className="text-[11.5px] text-text-secondary">
                          {item.sourceReviewTitle} · {item.label}
                        </span>
                        <p className="text-[13px] text-on-surface whitespace-pre-wrap mt-0.5">
                          {item.value}
                        </p>
                        {item.fileMeta && (
                          <button
                            type="button"
                            onClick={() => {
                              void downloadStoredDocument(item.fileMeta!).catch((err) =>
                                showToast(
                                  err instanceof Error ? err.message : 'Unable to download file',
                                  'warning'
                                )
                              );
                            }}
                            title="Download this file to your device"
                            className="inline-flex items-center gap-1 text-[12px] text-[#0A84FF] hover:underline mt-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download carried-forward file</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Previous review summary (recognise the student in later reviews) */}
              {previousSummary.length > 0 && (
                <div className="apple-surface-inset rounded-[14px] p-4 flex flex-col gap-2">
                  <span className="text-[12.5px] font-semibold text-on-surface">
                    Previous Review Summary
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {previousSummary.map((row) => (
                      <div
                        key={row.review.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[12.5px]"
                      >
                        <span className="font-medium text-on-surface">{row.review.title}</span>
                        <span className="text-text-secondary">
                          {row.submitted
                            ? `Submitted${row.submittedAt ? ` · ${formatSubmissionTime(row.submittedAt)}` : ''} · ${row.fileCount} document${row.fileCount === 1 ? '' : 's'}`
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

              {/* Previous Reviews: full student record (reviews before this one) */}
              {previousReviewRecords.length > 0 && (
                <div className="flex flex-col gap-3">
                  <span className="text-[12.5px] font-medium text-text-secondary">
                    Previous Reviews — Full Student Record
                  </span>
                  {previousReviewRecords.map(({ sub, title, qa }) => (
                    <div
                      key={sub.id}
                      className="apple-surface-inset rounded-[14px] p-4 flex flex-col gap-2.5"
                    >
                      <span className="text-[13px] font-semibold text-on-surface">{title}</span>
                      {qa.map((item) => (
                        <div key={item.key} className="flex flex-col">
                          <span className="text-[11.5px] text-text-secondary">{item.label}</span>
                          <p className="text-[13px] text-on-surface whitespace-pre-wrap break-words mt-0.5">
                            {item.value}
                          </p>
                        </div>
                      ))}
                      {sub.uploadedFiles.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {sub.uploadedFiles.map((file) => (
                            <button
                              key={file.storagePath}
                              type="button"
                              onClick={() => {
                                void downloadStoredDocument(file).catch((err) =>
                                  showToast(
                                    err instanceof Error ? err.message : 'Unable to download file',
                                    'warning'
                                  )
                                );
                              }}
                              title={`Download ${file.fileName} to your device`}
                              className="apple-surface-inset rounded-[12px] p-3 hover:border-[#0A84FF]/40 transition-colors flex items-center justify-between gap-2 text-left"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-[12.5px] font-medium text-on-surface truncate">
                                    {file.fileName}
                                  </p>
                                  <span className="block truncate text-[11px] text-text-secondary">
                                    {file.fieldLabel}
                                  </span>
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0A84FF] shrink-0">
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Download</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Current Review Submission */}
              {!currentSubmission ? (
                <div className="apple-surface-inset rounded-[14px] p-4 text-[13px] text-text-secondary">
                  Student has not submitted the {selectedReview.title} form yet.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <span className="text-[13px] font-semibold text-on-surface">
                    {selectedReview.title} Student Submission
                  </span>
                  <div className="flex flex-col gap-2.5">
                    {selectedReview.formFields
                      .filter((f) => f.type !== 'heading' && f.type !== 'file')
                      .map((field) => {
                        const ans = currentSubmission.answers?.[field.id];
                        return (
                          <div
                            key={field.id}
                            className="apple-surface-inset rounded-[12px] px-3.5 py-2.5"
                          >
                            <span className="text-[11.5px] text-text-secondary">
                              {field.label}
                            </span>
                            <p className="text-[13.5px] text-on-surface whitespace-pre-wrap mt-0.5">
                              {ans !== undefined && String(ans).trim() !== ''
                                ? String(ans)
                                : '—'}
                            </p>
                          </div>
                        );
                      })}
                  </div>

                  {currentSubmission.uploadedFiles.length > 0 && (
                    <div className="flex flex-col gap-2 pt-1">
                      <span className="text-[12.5px] font-medium text-text-secondary">
                        Uploaded Documents (PPT / PDF / DOC)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {currentSubmission.uploadedFiles.map((file) => (
                          <button
                            key={file.storagePath}
                            type="button"
                            onClick={() => {
                              void downloadStoredDocument(file).catch((err) =>
                                showToast(
                                  err instanceof Error ? err.message : 'Unable to download file',
                                  'warning'
                                )
                              );
                            }}
                            title={`Download ${file.fileName} to your device`}
                            className="apple-surface-inset rounded-[12px] p-3 hover:border-[#0A84FF]/40 transition-colors flex items-center justify-between gap-2 text-left"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-[13px] font-medium text-on-surface truncate">
                                  {file.fileName}
                                </p>
                                <span className="text-[11px] text-text-secondary">
                                  {file.fieldLabel}
                                </span>
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0A84FF] shrink-0">
                              <Download className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Download</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Every document this student submitted, across all reviews */}
              {studentDocs.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-[12.5px] font-medium text-text-secondary">
                    All submitted documents across reviews ({studentDocs.length})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {studentDocs.map((doc) => (
                      <button
                        key={`${doc.reviewId}_${doc.file.storagePath}`}
                        type="button"
                        onClick={() => {
                          void downloadStoredDocument(doc.file).catch((err) =>
                            showToast(
                              err instanceof Error ? err.message : 'Unable to download file',
                              'warning'
                            )
                          );
                        }}
                        title={`Download ${doc.file.fileName} (${doc.reviewTitle})`}
                        className="apple-surface-inset rounded-[12px] p-3 hover:border-[#0A84FF]/40 transition-colors flex items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[12.5px] font-medium text-on-surface truncate">
                              {doc.file.fileName}
                            </p>
                            <span className="block truncate text-[11px] text-text-secondary">
                              {doc.reviewTitle} · {doc.file.fieldLabel}
                            </span>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#0A84FF] shrink-0">
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Download</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Criterion Grading Card */}
            <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
                <div>
                  <h3 className="text-[17px] font-semibold text-on-surface">
                    Rubric Evaluation
                  </h3>
                  <span className="text-[12.5px] text-text-secondary">
                    Scores from active staff evaluators are averaged per student.
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11.5px] text-text-secondary block">Total Score</span>
                  <span className="text-[24px] font-semibold font-mono tabular-nums text-[#0A84FF]">
                    {formatScore(liveTotal)}
                  </span>
                  <span className="text-[14px] font-mono text-text-secondary">
                    {' '}
                    / {maxMarks}
                  </span>
                </div>
              </div>

              {isSubmittedLocked && (
                <div className="rounded-[12px] bg-success/10 border border-success/30 px-4 py-3 text-[13px] text-success flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    Final evaluation submitted and locked. Contact the Batch Administrator if you need this record reopened.
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-4">
                {selectedReview.markingScheme.map((crit, idx) => {
                  const val = criterionScores[crit.id] ?? 0;
                  const pct = crit.maxMarks > 0 ? (val / crit.maxMarks) * 100 : 0;

                  return (
                    <div
                      key={crit.id}
                      style={{ animationDelay: `${idx * 70}ms` }}
                      className="criterion-card-enter group relative overflow-hidden rounded-[16px] border border-white/[0.09] bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-transparent p-4 flex flex-col gap-2.5 shadow-[0_10px_36px_rgba(0,0,0,0.35)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#0A84FF]/45 hover:shadow-[0_16px_44px_rgba(10,132,255,0.16)] motion-reduce:transition-none motion-reduce:hover:-translate-y-0"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#0A84FF]/60 to-transparent opacity-70"
                      />
                      <div className="flex flex-col gap-1.5 min-w-0">
                          <span className="inline-flex self-start items-center gap-1.5 rounded-full bg-[#0A84FF]/12 border border-[#0A84FF]/30 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#7DBCFF]">
                            Criterion {idx + 1}
                            {crit.shortLabel ? ` · ${crit.shortLabel}` : ''}
                          </span>
                          <label className="text-[14px] font-semibold text-on-surface">
                            {crit.label}
                          </label>
                          {crit.description && (
                            <p className="text-[12px] text-text-secondary mt-0.5">
                              {crit.description}
                            </p>
                          )}
                        </div>

                      <div className="mt-1 flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={crit.maxMarks}
                          step={0.5}
                          disabled={gradingLocked}
                          value={val}
                          onChange={(e) =>
                            handleScoreChange(
                              crit.id,
                              crit.maxMarks,
                              Number(e.target.value)
                            )
                          }
                          style={{
                            background: `linear-gradient(to right, #0A84FF ${pct}%, rgba(255,255,255,0.14) ${pct}%)`,
                          }}
                          className="apple-slider min-w-0 flex-1 disabled:opacity-50"
                        />
                        <input
                          type="number"
                          min={0}
                          max={crit.maxMarks}
                          step={0.5}
                          disabled={gradingLocked}
                          value={val}
                          onChange={(e) =>
                            handleScoreChange(
                              crit.id,
                              crit.maxMarks,
                              Number(e.target.value)
                            )
                          }
                          aria-label={`${crit.label} score`}
                          className="w-20 shrink-0 text-right rounded-[9px] bg-black/50 border border-white/[0.14] px-2.5 py-1.5 text-[14px] font-mono tabular-nums text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20 disabled:opacity-60"
                        />
                        <div className="flex flex-col shrink-0 gap-1">
                          <span className="text-[12.5px] font-mono text-text-secondary">
                            / {crit.maxMarks}
                          </span>
                          <span className="self-start rounded-full bg-white/[0.06] border border-white/[0.1] px-2 py-0.5 text-[11px] font-mono font-semibold tabular-nums text-[#7DBCFF]">
                            {Math.round(pct)}%
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-on-surface">
                  Staff Remarks / Feedback
                </label>
                <textarea
                  rows={3}
                  disabled={gradingLocked}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Provide constructive evaluation comments or milestone guidance..."
                  className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[13.5px] text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20 disabled:opacity-60"
                />
              </div>

              {!gradingLocked && (
                <div className="sticky bottom-0 z-20 -mx-5 -mb-5 px-4 py-3 apple-chrome-bar border-t border-white/[0.12] rounded-b-[20px] sm:static sm:mx-0 sm:mb-0 sm:px-0 sm:py-0 sm:pt-3 sm:bg-transparent sm:backdrop-blur-none sm:border-t sm:border-white/[0.08] flex items-center justify-between gap-2.5">
                  <div className="sm:hidden shrink-0">
                    <span className="text-[10.5px] text-text-secondary block leading-none">
                      Total
                    </span>
                    <span className="text-[16px] font-mono font-semibold text-[#0A84FF] tabular-nums">
                      {formatScore(liveTotal)}
                      <span className="text-[12px] text-text-secondary">/{maxMarks}</span>
                    </span>
                  </div>

                  <div className="flex flex-1 sm:flex-none justify-end gap-2 sm:gap-2.5">
                    <button
                      type="button"
                      disabled={savingDraft || submitting}
                      onClick={() => void handleSaveDraft()}
                      className="apple-btn-secondary min-h-[44px] px-3.5 sm:px-4 rounded-[11px] text-[13px] sm:text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none disabled:opacity-50"
                    >
                      {savingDraft ? (
                        <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      <span>Save Draft</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingDraft || submitting}
                      onClick={() => setConfirmSubmitOpen(true)}
                      className="apple-btn-primary min-h-[44px] px-4 sm:px-5 rounded-[11px] text-[13px] sm:text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none disabled:opacity-50"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>Submit</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Confirm Final Submission Dialog */}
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
                <h2
                  id="confirm-submit-eval-title"
                  className="text-[19px] font-semibold text-on-surface"
                >
                  Submit Final Marks?
                </h2>
                <p className="text-[13.5px] text-text-secondary mt-1">
                  You are submitting{' '}
                  <strong className="text-on-surface">{selectedReview.title}</strong> marks for{' '}
                  <strong className="text-on-surface">{selectedStudent.name}</strong> (
                  <span className="font-mono text-[#0A84FF]">
                    {displayRegNo(selectedStudent.regNo)}
                  </span>
                  ).
                </p>
              </div>
            </div>

            <div className="apple-surface-inset rounded-[14px] p-4 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-text-secondary">Total Score</span>
              <span className="text-[20px] font-mono font-semibold text-emerald-400 tabular-nums">
                {formatScore(liveTotal)} / {maxMarks}
              </span>
            </div>

            <p className="text-[12.5px] text-text-secondary">
              Submitted marks lock automatically until reopened by a Batch Administrator.
            </p>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
                className="apple-btn-secondary min-h-[42px] px-4 rounded-[10px] text-[13px] font-medium disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitFinal()}
                className="apple-btn-primary min-h-[42px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
                <span>Confirm &amp; Submit</span>
              </button>
            </div>
          </div>
        )}
      </AppleModal>
    </div>
  );
}
