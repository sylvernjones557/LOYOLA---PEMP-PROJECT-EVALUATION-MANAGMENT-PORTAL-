import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  FileText,
  GraduationCap,
  Loader2,
  Power,
  QrCode,
  SlidersHorizontal,
  Table2,
  Users,
} from 'lucide-react';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { AppleModal } from '../components/AppleModal';
import { usePortal } from '../context/PortalContext';
import { MAX_FACULTY_SLOTS } from '../data/defaults';
import { formatFirebaseError } from '../firebase';
import { computeDaysBetweenDates } from '../utils/scoring';
import { Review } from '../types/portal';

export function BatchOverviewView() {
  const {
    activeBatch,
    students,
    reviews,
    facultyList,
    submissions,
    evaluations,
    navigate,
    selectBatch,
    toggleReviewEvaluationOpen,
    showToast,
  } = usePortal();

  const [evalBusy, setEvalBusy] = useState(false);
  const [evalConfirmOpen, setEvalConfirmOpen] = useState(false);
  const [evalModalReviewId, setEvalModalReviewId] = useState('');

  const subCountByReview = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of submissions) {
      map.set(s.reviewId, (map.get(s.reviewId) ?? 0) + 1);
    }
    return map;
  }, [submissions]);

  // Review the evaluation gate is being checked against: the batch's active
  // QR review if set, otherwise the latest review by order.
  const evaluationTargetReview = useMemo(() => {
    if (!activeBatch || reviews.length === 0) return null;
    return (
      reviews.find((r) => r.id === activeBatch.activeQrReviewId) ??
      reviews.slice().sort((a, b) => b.order - a.order)[0] ??
      null
    );
  }, [activeBatch, reviews]);

  const evalCountByReview = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of evaluations) {
      if (e.status === 'Submitted') {
        map.set(e.reviewId, (map.get(e.reviewId) ?? 0) + 1);
      }
    }
    return map;
  }, [evaluations]);

  if (!activeBatch) {
    return (
      <div className="apple-card rounded-[20px] p-8 text-center">
        <p className="text-[14px] text-text-secondary">
          Select an academic batch from the Master Board to view its workspace.
        </p>
      </div>
    );
  }

  const registeredCount = students.filter((s) => s.registrationStatus === 'Registered').length;
  const anyEvaluationOpen = reviews.some((r) => r.evaluationOpen === true);
  const openEvaluationTitles = reviews
    .filter((r) => r.evaluationOpen)
    .map((r) => r.title)
    .join(', ');
  const modalReview =
    reviews.find((r) => r.id === evalModalReviewId) ?? evaluationTargetReview;
  const modalNotSubmitted = modalReview
    ? students.filter(
        (s) => !submissions.some((sub) => sub.reviewId === modalReview.id && sub.studentId === s.id)
      )
    : [];
  const submittedEvalCount = evaluations.filter((e) => e.status === 'Submitted').length;

  const handleConfirmStartEvaluation = async () => {
    if (!modalReview || evalBusy) return;
    const reviewTitle = modalReview.title;
    const absentCount = modalNotSubmitted.length;
    setEvalConfirmOpen(false);
    setEvalBusy(true);
    try {
      await toggleReviewEvaluationOpen(activeBatch.id, modalReview.id, true);
      if (absentCount > 0) {
        showToast(
          `${absentCount} student(s) have not submitted ${reviewTitle} — they will be shown as Absent in Results.`,
          'warning'
        );
      }
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to update evaluation gate.'), 'warning');
    } finally {
      setEvalBusy(false);
    }
  };

  const handleToggleEval = async () => {
    if (evalBusy) return;
    if (anyEvaluationOpen) {
      // Turn OFF every currently-open review.
      setEvalBusy(true);
      try {
        for (const rev of reviews.filter((r) => r.evaluationOpen)) {
          await toggleReviewEvaluationOpen(activeBatch.id, rev.id, false);
        }
      } catch (err) {
        showToast(formatFirebaseError(err, 'Failed to update evaluation gate.'), 'warning');
      } finally {
        setEvalBusy(false);
      }
      return;
    }
    // Nothing open yet: admin CHOOSES which review to open for evaluation,
    // with the not-submitted warning scoped to that chosen review.
    setEvalModalReviewId(evaluationTargetReview?.id ?? reviews[0]?.id ?? '');
    setEvalConfirmOpen(true);
  };

  const handleToggleReviewEvaluation = async (rev: Review) => {
    if (evalBusy) return;
    if (rev.evaluationOpen) {
      setEvalBusy(true);
      try {
        await toggleReviewEvaluationOpen(activeBatch.id, rev.id, false);
      } catch (err) {
        showToast(formatFirebaseError(err, 'Failed to update evaluation gate.'), 'warning');
      } finally {
        setEvalBusy(false);
      }
      return;
    }
    setEvalModalReviewId(rev.id);
    setEvalConfirmOpen(true);
  };

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <AnimatedBackButton
            label="Back to All Batches"
            compactLabel="Back"
            onClick={() => {
              selectBatch(null);
              navigate('universal-board');
            }}
            className="self-start mb-1 min-h-[36px] px-3 text-[12.5px]"
          />
          <h1 className="text-[23px] sm:text-[30px] font-semibold tracking-[-0.025em] text-on-surface">
            {activeBatch.name}
          </h1>
          <p className="text-[14px] text-text-secondary">
            {activeBatch.program} · {activeBatch.startYear}–{activeBatch.endYear} ·{' '}
            <span className={activeBatch.status === 'active' ? 'text-success' : 'text-warning'}>
              {activeBatch.status === 'active' ? 'Active Cohort' : 'Archived Cohort'}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('results-table')}
          className="apple-btn-primary inline-flex items-center gap-2 min-h-[40px] px-4 rounded-[10px] text-[13.5px] font-semibold self-start sm:self-auto"
        >
          <Table2 className="w-4 h-4" />
          <span>Open Results Sheet</span>
        </button>
      </div>

      {/* Live Evaluation Gate Control */}
      <section className="grid grid-cols-1 gap-4">
        <div className="apple-card card-flow rounded-[18px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Power
                className={`w-4 h-4 ${
                  anyEvaluationOpen ? 'text-success' : 'text-text-secondary'
                }`}
              />
              <h2 className="text-[16px] font-semibold text-on-surface">
                Staff Mark Evaluation
              </h2>
              <span
                className={`badge-glow text-[12px] font-semibold ${
                  anyEvaluationOpen ? 'text-success' : 'text-text-secondary'
                }`}
              >
                · {anyEvaluationOpen ? 'ON' : 'OFF'}
              </span>
            </div>
            <p className="text-[12.5px] text-text-secondary">
              {anyEvaluationOpen && openEvaluationTitles
                ? `Staff can mark: ${openEvaluationTitles}. Other reviews stay locked.`
                : 'Evaluation locked for all reviews; staff can view submissions only.'}
            </p>
          </div>
          <button
            type="button"
            disabled={evalBusy}
            onClick={() => void handleToggleEval()}
            className={`min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold shrink-0 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
              anyEvaluationOpen
                ? 'bg-danger/20 text-danger border border-danger/30 hover:bg-danger/30'
                : 'apple-btn-primary'
            } ${evalBusy || anyEvaluationOpen ? 'halo-btn-running' : ''}`}
          >
            {evalBusy && <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />}
            <span>{anyEvaluationOpen ? 'Turn Evaluation OFF' : 'Turn Evaluation ON'}</span>
          </button>
        </div>

      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="apple-card card-flow rounded-[16px] p-4 sm:p-5">
          <span className="text-[12px] text-text-secondary">Authorized Students</span>
          <p className="text-[22px] sm:text-[28px] font-semibold text-on-surface font-mono tabular-nums mt-1">
            {students.length}
          </p>
          <span className="badge-glow text-[11.5px] text-success font-mono">
            {registeredCount} registered
          </span>
        </div>
        <div className="apple-card card-flow rounded-[16px] p-4 sm:p-5">
          <span className="text-[12px] text-text-secondary">Batch Staff Evaluators</span>
          <p className="text-[22px] sm:text-[28px] font-semibold text-on-surface font-mono tabular-nums mt-1">
            {facultyList.length} / {MAX_FACULTY_SLOTS}
          </p>
          <span className="text-[11.5px] text-text-secondary">
            {facultyList.filter((f) => f.active).length} active
          </span>
        </div>
        <div className="apple-card card-flow rounded-[16px] p-4 sm:p-5">
          <span className="text-[12px] text-text-secondary">Configured Reviews</span>
          <p className="text-[22px] sm:text-[28px] font-semibold text-on-surface font-mono tabular-nums mt-1">
            {reviews.length}
          </p>
        </div>
        <div className="apple-card card-flow rounded-[16px] p-4 sm:p-5">
          <span className="text-[12px] text-text-secondary">Submitted Grades</span>
          <p className="text-[22px] sm:text-[28px] font-semibold text-[#0A84FF] font-mono tabular-nums mt-1">
            {submittedEvalCount}
          </p>
        </div>
      </div>

      {/* Quick Actions (Including Per-Batch Staff Panel) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => navigate('students')}
          className="apple-card card-flow rounded-[16px] p-4 sm:p-5 text-left flex flex-col gap-2"
        >
          <Users className="w-5 h-5 text-[#0A84FF]" />
          <span className="text-[15px] font-semibold text-on-surface">Students</span>
          <span className="text-[12.5px] text-text-secondary">
            Roster CSV import, profiles &amp; review history
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('faculty-panel')}
          className="apple-card card-flow rounded-[16px] p-4 sm:p-5 text-left flex flex-col gap-2"
        >
          <GraduationCap className="w-5 h-5 text-[#0A84FF]" />
          <span className="text-[15px] font-semibold text-on-surface">
            Batch Staff ({facultyList.length}/7)
          </span>
          <span className="text-[12.5px] text-text-secondary">
            Add &amp; manage staff evaluators for this batch
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('qr-links')}
          className="apple-card card-flow rounded-[16px] p-4 sm:p-5 text-left flex flex-col gap-2"
        >
          <QrCode className="w-5 h-5 text-[#0A84FF]" />
          <span className="text-[15px] font-semibold text-on-surface">Single Batch QR</span>
          <span className="text-[12.5px] text-text-secondary">
            Switch between registration and active review windows on one QR
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('reviews-builder')}
          className="apple-card card-flow rounded-[16px] p-4 sm:p-5 text-left flex flex-col gap-2"
        >
          <FileText className="w-5 h-5 text-[#0A84FF]" />
          <span className="text-[15px] font-semibold text-on-surface">Reviews &amp; Forms</span>
          <span className="text-[12.5px] text-text-secondary">
            Dynamic fields, PPT/PDF/DOC uploads &amp; carry-forward
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('marking-schemes')}
          className="apple-card card-flow rounded-[16px] p-4 sm:p-5 text-left flex flex-col gap-2"
        >
          <SlidersHorizontal className="w-5 h-5 text-[#0A84FF]" />
          <span className="text-[15px] font-semibold text-on-surface">Marking Schemes</span>
          <span className="text-[12.5px] text-text-secondary">
            Configure criterion-wise marks per review
          </span>
        </button>
      </div>

      {/* Review Cadence & Status */}
      <section className="apple-card card-flow rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold text-on-surface">
              Review Timeline &amp; Cadence
            </h2>
            <p className="text-[13px] text-text-secondary">
              Recommended monthly cadence with a minimum two-week (14-day) interval between reviews.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('reviews-builder')}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#0A84FF] hover:opacity-80"
          >
            <span>Configure Reviews</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {reviews.length === 0 ? (
          <div className="apple-surface-inset rounded-[14px] p-6 text-center text-[13.5px] text-text-secondary">
            No reviews created yet for this batch. Create Review 0 in Reviews &amp; Forms.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {reviews.map((rev, idx) => {
              const prevRev = idx > 0 ? reviews[idx - 1] : null;
              const intervalDays = prevRev
                ? computeDaysBetweenDates(prevRev.scheduledDate, rev.scheduledDate)
                : null;
              const subCount = subCountByReview.get(rev.id) ?? 0;
              const evalCount = evalCountByReview.get(rev.id) ?? 0;

              return (
                <div
                  key={rev.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-[15px] font-semibold text-on-surface">
                        {rev.title}
                      </span>
                      <span className="text-[12px] font-mono text-text-secondary">
                        {rev.scheduledDate || 'Unscheduled'} · {rev.totalMaxMarks} marks
                      </span>
                      {intervalDays !== null && intervalDays < rev.minIntervalDays && (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-warning">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{intervalDays}d gap (&lt;{rev.minIntervalDays}d min)</span>
                        </span>
                      )}
                    </div>
                    <span className="text-[12.5px] text-text-secondary">
                      {rev.formFields.length} fields · {rev.carryForwardFields.length} carried forward · {rev.markingScheme.length} criteria
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-[12.5px] font-mono tabular-nums shrink-0">
                    <span className="badge-glow text-text-secondary">{subCount} submissions</span>
                    <span className="badge-glow text-[#0A84FF]">{evalCount} grades</span>
                    <button
                      type="button"
                      disabled={evalBusy}
                      onClick={() => void handleToggleReviewEvaluation(rev)}
                      title={
                        rev.evaluationOpen
                          ? 'Turn OFF evaluation for this review'
                          : 'Turn ON evaluation for this review'
                      }
                      className={`badge-glow inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        rev.evaluationOpen
                          ? 'border-success/40 bg-success/10 text-success halo-btn-running'
                          : 'border-white/15 bg-white/[0.04] text-text-secondary hover:border-[#0A84FF]/40 hover:text-on-surface'
                      }`}
                    >
                      Eval {rev.evaluationOpen ? 'ON' : 'OFF'}
                    </button>
                    <span
                      className={`badge-glow ${
                        rev.submissionLinkOpen ? 'text-success font-semibold' : 'text-text-secondary'
                      }`}
                    >
                      Link {rev.submissionLinkOpen ? 'ON' : 'OFF'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Evaluation-start safety check: unregistered students notice */}
      <AppleModal
        open={evalConfirmOpen}
        onClose={() => setEvalConfirmOpen(false)}
        labelledBy="eval-start-confirm-title"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-warning/15 border border-warning/30">
              <AlertTriangle className="w-5 h-5 text-warning" />
            </span>
            <div className="min-w-0">
              <h2 id="eval-start-confirm-title" className="text-[18px] font-semibold text-on-surface">
                Start Evaluation — Choose Review
              </h2>
              <p className="text-[13px] text-text-secondary mt-0.5">
                Choose which review staff may mark. Students who have not submitted the chosen
                review will be shown as Absent in Results.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="eval-target-review" className="text-[12.5px] font-medium text-on-surface">
              Evaluation for review
            </label>
            <select
              id="eval-target-review"
              value={modalReview?.id ?? ''}
              disabled={evalBusy}
              onChange={(e) => setEvalModalReviewId(e.target.value)}
              className="w-full rounded-[10px] bg-black/45 border border-white/[0.14] px-3 py-2.5 text-[13.5px] text-on-surface"
            >
              {reviews.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} ({r.totalMaxMarks} marks)
                  {r.evaluationOpen ? ' — currently ON' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2 text-[13.5px] text-text-secondary">
            <p>
              {modalNotSubmitted.length > 0 ? (
                <>
                  {modalNotSubmitted.length} of {students.length} students have not submitted{' '}
                  {modalReview?.title ?? 'this review'} yet (
                  {modalNotSubmitted.filter((s) => s.registrationStatus !== 'Registered').length}{' '}
                  also not registered):{' '}
                </>
              ) : (
                <>All {students.length} students have submitted {modalReview?.title ?? 'this review'}:{' '}</>
              )}
              <span className="text-on-surface font-medium">
                {modalNotSubmitted
                  .slice(0, 5)
                  .map((s) => s.name)
                  .join(', ')}
                {modalNotSubmitted.length > 5
                  ? ` and ${modalNotSubmitted.length - 5} more`
                  : ''}
              </span>
            </p>
            <p>
              Only <strong className="text-on-surface">{modalReview?.title ?? 'this review'}</strong> will
              open for staff marking. Students without a submission will be shown as{' '}
              <strong className="text-danger">Absent</strong> in Results for that review, like an
              attendance register. You can turn it OFF again later.
            </p>
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              disabled={evalBusy}
              onClick={() => setEvalConfirmOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={evalBusy}
              onClick={() => void handleConfirmStartEvaluation()}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {evalBusy && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>
                {modalNotSubmitted.length > 0
                  ? 'Start Evaluation - Mark Absent'
                  : 'Start Evaluation'}
              </span>
            </button>
          </div>
        </div>
      </AppleModal>
    </div>
  );
}
