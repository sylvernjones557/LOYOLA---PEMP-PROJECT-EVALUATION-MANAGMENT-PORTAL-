import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Loader2,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import { DEFAULT_MARKING_SCHEME } from '../data/defaults';
import { formatFirebaseError } from '../firebase';
import { MarkingCriterionDef } from '../types/portal';
import { computeMarkingSchemeTotal, createRandomToken } from '../utils/scoring';

export function MarkingSchemesView() {
  const {
    activeBatch,
    reviews,
    selectedReviewId,
    setSelectedReviewId,
    updateReview,
    navigate,
    showToast,
  } = usePortal();

  const selectedReview = useMemo(
    () => reviews.find((r) => r.id === selectedReviewId) ?? reviews[0] ?? null,
    [reviews, selectedReviewId]
  );

  const [criteria, setCriteria] = useState<MarkingCriterionDef[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!selectedReview) {
      setCriteria([]);
      setDirty(false);
      return;
    }
    setCriteria((selectedReview.markingScheme ?? []).map((c) => ({ ...c })));
    setDirty(false);
  }, [selectedReview]);

  const totalMaxMarks = useMemo(() => computeMarkingSchemeTotal(criteria), [criteria]);

  if (!activeBatch) return null;

  const addCriterion = () => {
    setCriteria((prev) => [
      ...prev,
      {
        id: `crit_${createRandomToken(6).toLowerCase()}`,
        label: 'New Evaluation Criterion',
        shortLabel: `C${prev.length + 1}`,
        maxMarks: 10,
        description: '',
      },
    ]);
    setDirty(true);
  };

  const updateCriterion = (
    idx: number,
    patch: Partial<MarkingCriterionDef>
  ) => {
    setCriteria((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
    setDirty(true);
  };

  const moveCriterion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= criteria.length) return;
    setCriteria((prev) => {
      const next = [...prev];
      const [removed] = next.splice(idx, 1);
      next.splice(target, 0, removed);
      return next;
    });
    setDirty(true);
  };

  const removeCriterion = (idx: number) => {
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedReview) return;
    if (criteria.length === 0) {
      showToast('Add at least one evaluation criterion before saving', 'warning');
      return;
    }
    for (const c of criteria) {
      if (!c.label.trim() || Number(c.maxMarks) <= 0) {
        showToast('Every criterion requires a title and positive max marks', 'warning');
        return;
      }
    }

    setSaving(true);
    try {
      await updateReview(activeBatch.id, selectedReview.id, {
        title: selectedReview.title,
        description: selectedReview.description,
        scheduledDate: selectedReview.scheduledDate,
        minIntervalDays: selectedReview.minIntervalDays,
        status: selectedReview.status,
        formFields: selectedReview.formFields,
        carryForwardFields: selectedReview.carryForwardFields,
        markingScheme: criteria.map((c) => ({
          ...c,
          label: c.label.trim(),
          shortLabel: c.shortLabel.trim() || c.label.trim().slice(0, 10),
          maxMarks: Math.max(0.5, Number(c.maxMarks) || 1),
          description: c.description.trim(),
        })),
      });
      setDirty(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to save marking scheme.'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <AnimatedBackButton
            label={`Back to ${activeBatch.name}`}
            compactLabel="Back"
            onClick={() => navigate('batch-overview')}
            className="mb-2 min-h-[36px] px-3 text-[12.5px]"
          />
          <span className="block text-[12.5px] font-medium text-[#0A84FF]">
            {activeBatch.name} · Rubric Configuration
          </span>
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5">
            Marking Schemes
          </h1>
          <p className="text-[13.5px] text-text-secondary">
            Configure evaluation criteria and maximum marks per review.
          </p>
        </div>

        {reviews.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              value={selectedReview?.id || ''}
              onChange={(e) => setSelectedReviewId(e.target.value)}
              className="rounded-[10px] bg-black/50 border border-white/[0.12] px-3.5 py-2 text-[13.5px] text-on-surface min-h-[40px]"
            >
              {reviews.map((rev) => (
                <option key={rev.id} value={rev.id}>
                  {rev.title} ({rev.totalMaxMarks} marks)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!selectedReview ? (
        <div className="apple-card rounded-[20px] p-10 text-center flex flex-col items-center gap-3">
          <SlidersHorizontal className="w-8 h-8 text-[#0A84FF]" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            Create a Review First
          </h2>
          <p className="text-[13.5px] text-text-secondary max-w-md">
            Create Review 0 or another review milestone in Reviews &amp; Forms to configure its marking scheme.
          </p>
          <button
            type="button"
            onClick={() => navigate('reviews-builder')}
            className="apple-btn-primary mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
          >
            <FileText className="w-4 h-4" />
            <span>Open Reviews &amp; Forms</span>
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-5">
          {/* Summary Bar */}
          <div className="apple-card rounded-[18px] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 sm:gap-6">
              <div>
                <span className="text-[12px] text-text-secondary">Selected Review</span>
                <p className="text-[17px] font-semibold text-on-surface">
                  {selectedReview.title}
                </p>
              </div>
              <div>
                <span className="text-[12px] text-text-secondary">Configured Max Marks</span>
                <p className="text-[22px] font-semibold font-mono tabular-nums text-[#0A84FF]">
                  {totalMaxMarks}
                </p>
              </div>
              <div>
                <span className="text-[12px] text-text-secondary">Criteria Count</span>
                <p className="text-[22px] font-semibold font-mono tabular-nums text-on-surface">
                  {criteria.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCriteria(DEFAULT_MARKING_SCHEME.map((c) => ({ ...c })));
                  setDirty(true);
                }}
                className="apple-btn-secondary min-h-[38px] px-3.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0A84FF]" />
                <span>Load 50-Mark Template</span>
              </button>
              <button
                type="button"
                onClick={addCriterion}
                className="apple-btn-primary min-h-[38px] px-3.5 rounded-[10px] text-[12.5px] font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Criterion</span>
              </button>
            </div>
          </div>

          {/* Criterion List */}
          <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
            {criteria.length === 0 ? (
              <div className="apple-surface-inset rounded-[14px] p-6 text-center text-[13.5px] text-text-secondary">
                No marking criteria defined. Add criteria above or load the standard 50-mark template.
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {criteria.map((crit, idx) => (
                  <div
                    key={crit.id}
                    style={{ animationDelay: `${idx * 70}ms` }}
                    className="criterion-card-enter group relative overflow-hidden rounded-[18px] border border-white/[0.09] bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-transparent p-4 sm:p-5 flex flex-col gap-3 shadow-[0_10px_36px_rgba(0,0,0,0.38)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#0A84FF]/45 hover:shadow-[0_16px_44px_rgba(10,132,255,0.18)] motion-reduce:transition-none motion-reduce:hover:-translate-y-0"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#0A84FF]/60 to-transparent opacity-70"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A84FF]/12 border border-[#0A84FF]/30 px-2.5 py-1 text-[11px] font-semibold text-[#7DBCFF]">
                        Criterion #{idx + 1}
                        <span className="text-white/25">·</span>
                        <span className="font-mono tabular-nums">
                          {Number(crit.maxMarks) || 0} marks
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCriterion(idx, -1)}
                          className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.06] disabled:opacity-30"
                          aria-label="Move criterion up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === criteria.length - 1}
                          onClick={() => moveCriterion(idx, 1)}
                          className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.06] disabled:opacity-30"
                          aria-label="Move criterion down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCriterion(idx)}
                          className="p-1.5 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.06]"
                          aria-label="Remove criterion"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-6 flex flex-col gap-1">
                        <label className="text-[12px] text-text-secondary">
                          Criterion Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={crit.label}
                          onChange={(e) =>
                            updateCriterion(idx, { label: e.target.value })
                          }
                          className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13.5px] text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20"
                        />
                      </div>

                      <div className="sm:col-span-3 flex flex-col gap-1">
                        <label className="text-[12px] text-text-secondary">
                          Short Header Label
                        </label>
                        <input
                          type="text"
                          value={crit.shortLabel}
                          onChange={(e) =>
                            updateCriterion(idx, { shortLabel: e.target.value })
                          }
                          className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13.5px] text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20"
                        />
                      </div>

                      <div className="sm:col-span-3 flex flex-col gap-1">
                        <label className="text-[12px] text-text-secondary">
                          Max Marks *
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          max={500}
                          step={0.5}
                          required
                          value={crit.maxMarks}
                          onChange={(e) =>
                            updateCriterion(idx, { maxMarks: Number(e.target.value) })
                          }
                          className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13.5px] font-mono tabular-nums text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20"
                        />
                      </div>

                      <div className="sm:col-span-12 flex flex-col gap-1">
                        <label className="text-[12px] text-text-secondary">
                          Rubric Guidance (shown to faculty)
                        </label>
                        <input
                          type="text"
                          value={crit.description}
                          onChange={(e) =>
                            updateCriterion(idx, { description: e.target.value })
                          }
                          placeholder="Describe expectations for awarding full marks..."
                          className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-on-surface outline-none transition focus:border-[#0A84FF]/60 focus:ring-2 focus:ring-[#0A84FF]/20"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
              <span className="text-[12.5px] text-text-secondary">
                {dirty
                  ? `Unsaved rubric changes · New total: ${totalMaxMarks} marks`
                  : 'Marking scheme synced with review.'}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="apple-btn-primary min-h-[42px] px-5 rounded-[11px] text-[13.5px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Marking Scheme</span>
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
