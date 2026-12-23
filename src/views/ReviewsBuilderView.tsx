import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Lock,
  Plus,
  QrCode,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';
import {
  ALLOWED_UPLOAD_FORMATS,
  DEFAULT_MARKING_SCHEME,
  DEFAULT_PROJECT_DETAIL_FIELDS,
  DEFAULT_REVIEW_0_FIELDS,
  MAX_UPLOAD_MB,
} from '../data/defaults';
import {
  AllowedUploadFormat,
  CarryForwardFieldRef,
  FormFieldDef,
  FormFieldType,
  Review,
  ReviewLifecycleStatus,
} from '../types/portal';
import { computeDaysBetweenDates, createRandomToken } from '../utils/scoring';
import { exampleRegNoForBatch } from '../utils/regNo';

const FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  heading: 'Section Heading',
  text: 'Short Text',
  textarea: 'Long Paragraph',
  number: 'Number',
  date: 'Date Picker',
  select: 'Dropdown Select',
  url: 'URL / Repository Link',
  file: 'Document Upload (PPT/PDF/DOC)',
};

const QUICK_ADD_PRESETS: Array<{ type: FormFieldType; buttonLabel: string; defaultLabel: string; helperText?: string }> = [
  { type: 'text', buttonLabel: 'Short Text', defaultLabel: 'Short Text Response', helperText: 'Enter concise answer.' },
  { type: 'textarea', buttonLabel: 'Paragraph', defaultLabel: 'Detailed Description', helperText: 'Provide detailed explanation.' },
  { type: 'number', buttonLabel: 'Number', defaultLabel: 'Numeric Metric', helperText: 'Enter a numeric value.' },
  { type: 'date', buttonLabel: 'Date', defaultLabel: 'Milestone Target Date', helperText: 'Select date.' },
  { type: 'select', buttonLabel: 'Dropdown', defaultLabel: 'Category Selection', helperText: 'Choose one option.' },
  { type: 'url', buttonLabel: 'URL Link', defaultLabel: 'GitHub / Demo Link', helperText: 'Paste valid HTTPS URL.' },
  { type: 'file', buttonLabel: 'File Upload', defaultLabel: 'Presentation / Report Upload (PPT/PDF/DOC)', helperText: `Upload PPT, PPTX, PDF, DOC, or DOCX (max ${MAX_UPLOAD_MB} MB).` },
  { type: 'heading', buttonLabel: 'Heading', defaultLabel: 'Section Heading', helperText: 'Section guidance for students.' },
];

export function ReviewsBuilderView() {
  const {
    activeBatch,
    reviews,
    submissions,
    evaluations,
    selectedReviewId,
    setSelectedReviewId,
    createReview,
    updateReview,
    deleteReview,
    navigate,
    showToast,
  } = usePortal();

  // Draft editing state for the active selected review
  const selectedReview: Review | null = useMemo(
    () => reviews.find((r) => r.id === selectedReviewId) ?? reviews[0] ?? null,
    [reviews, selectedReviewId]
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [minIntervalDays, setMinIntervalDays] = useState(14);
  const [status, setStatus] = useState<ReviewLifecycleStatus>('draft');
  const [formFields, setFormFields] = useState<FormFieldDef[]>([]);
  const [carryForwardFields, setCarryForwardFields] = useState<CarryForwardFieldRef[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Create review modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newMinInterval, setNewMinInterval] = useState(14);
  const [useDefaultFields, setUseDefaultFields] = useState(true);
  const [creating, setCreating] = useState(false);

  // Delete review modal (two-step confirmation)
  const [deleteTarget, setDeleteTarget] = useState<Review | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleting, setDeleting] = useState(false);

  // Live counts shown in the two-step delete confirmation.
  const deleteCounts = useMemo(() => {
    if (!deleteTarget) return { submissions: 0, evaluations: 0, files: 0 };
    const subs = submissions.filter((s) => s.reviewId === deleteTarget.id);
    return {
      submissions: subs.length,
      evaluations: evaluations.filter((e) => e.reviewId === deleteTarget.id).length,
      files: subs.reduce((n, s) => n + (s.uploadedFiles?.length ?? 0), 0),
    };
  }, [deleteTarget, submissions, evaluations]);

  // Field editor modal
  const [fieldModalOpen, setFieldModalOpen] = useState(false);
  const [editingFieldIndex, setEditingFieldIndex] = useState<number | null>(null);
  const [fieldType, setFieldType] = useState<FormFieldType>('text');
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldHelper, setFieldHelper] = useState('');
  const [fieldPlaceholder, setFieldPlaceholder] = useState('');
  const [fieldRequired, setFieldRequired] = useState(true);
  const [fieldOptionsText, setFieldOptionsText] = useState('');
  const [fieldFormats, setFieldFormats] = useState<AllowedUploadFormat[]>([
    ...ALLOWED_UPLOAD_FORMATS,
  ]);
  const [fieldMaxMb, setFieldMaxMb] = useState(MAX_UPLOAD_MB);

  // Live form preview modal
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!selectedReview) {
      setTitle('');
      setDescription('');
      setScheduledDate('');
      setMinIntervalDays(14);
      setStatus('draft');
      setFormFields([]);
      setCarryForwardFields([]);
      setDirty(false);
      return;
    }
    setTitle(selectedReview.title);
    setDescription(selectedReview.description || '');
    setScheduledDate(selectedReview.scheduledDate || '');
    setMinIntervalDays(selectedReview.minIntervalDays || 14);
    setStatus(selectedReview.status);
    setFormFields(selectedReview.formFields ?? []);
    setCarryForwardFields(selectedReview.carryForwardFields ?? []);
    setDirty(false);
  }, [selectedReview]);

  const previousReviews = useMemo(() => {
    if (!selectedReview) return [];
    return reviews.filter((r) => r.order < selectedReview.order);
  }, [reviews, selectedReview]);

  if (!activeBatch) return null;

  const openCreateModal = () => {
    const nextNum = reviews.length;
    setNewTitle(`Review ${nextNum}`);
    setNewDescription('');
    const baseDate = new Date();
    baseDate.setDate(baseDate.getDate() + nextNum * 30);
    setNewDate(baseDate.toISOString().slice(0, 10));
    setNewMinInterval(14);
    setUseDefaultFields(nextNum === 0);
    setCreateModalOpen(true);
  };

  const handleCreateReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const createdId = await createReview(activeBatch.id, {
        title: newTitle.trim(),
        description: newDescription.trim(),
        scheduledDate: newDate,
        minIntervalDays: Math.max(1, Number(newMinInterval) || 14),
        formFields: useDefaultFields
          ? DEFAULT_REVIEW_0_FIELDS.map((f) => ({ ...f }))
          : [
              ...DEFAULT_PROJECT_DETAIL_FIELDS.map((f) => ({ ...f })),
              {
                id: `fld_${createRandomToken(6).toLowerCase()}`,
                type: 'textarea',
                label: 'Progress Summary Since Last Review',
                helperText: 'Summarize completed milestones, experiments, and findings.',
                required: true,
                placeholder: 'Enter review progress details...',
              },
              {
                id: `fld_${createRandomToken(6).toLowerCase()}`,
                type: 'file',
                label: 'Review Presentation / Report Upload',
                helperText: `Upload PPT, PPTX, PDF, DOC, or DOCX (max ${MAX_UPLOAD_MB} MB).`,
                required: true,
                acceptedFormats: ['pdf', 'ppt', 'pptx', 'doc', 'docx'],
                maxFileSizeMb: MAX_UPLOAD_MB,
              },
            ],
        carryForwardFields: [],
        markingScheme: DEFAULT_MARKING_SCHEME.map((m) => ({ ...m })),
      });
      setSelectedReviewId(createdId);
      setCreateModalOpen(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to create review.'), 'warning');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveSelectedReview = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedReview) return;
    if (!title.trim()) {
      showToast('Review title cannot be empty', 'warning');
      return;
    }

    setSaving(true);
    try {
      await updateReview(activeBatch.id, selectedReview.id, {
        title: title.trim(),
        description: description.trim(),
        scheduledDate,
        minIntervalDays: Math.max(1, Number(minIntervalDays) || 14),
        status,
        formFields,
        carryForwardFields,
        markingScheme: selectedReview.markingScheme,
      });
      setDirty(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to save review configuration.'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReview = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteReview(activeBatch.id, deleteTarget.id);
      setDeleteTarget(null);
      setDeleteStep(1);
      setSelectedReviewId(null);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to delete review.'), 'warning');
    } finally {
      setDeleting(false);
    }
  };

  const openAddFieldModal = () => {
    setEditingFieldIndex(null);
    setFieldType('text');
    setFieldLabel('');
    setFieldHelper('');
    setFieldPlaceholder('');
    setFieldRequired(true);
    setFieldOptionsText('Option A\nOption B');
    setFieldFormats([...ALLOWED_UPLOAD_FORMATS]);
    setFieldMaxMb(MAX_UPLOAD_MB);
    setFieldModalOpen(true);
  };

  const openEditFieldModal = (idx: number) => {
    const f = formFields[idx];
    if (!f) return;
    setEditingFieldIndex(idx);
    setFieldType(f.type);
    setFieldLabel(f.label);
    setFieldHelper(f.helperText || '');
    setFieldPlaceholder(f.placeholder || '');
    setFieldRequired(f.required);
    setFieldOptionsText((f.options ?? []).join('\n'));
    setFieldFormats(
      f.acceptedFormats?.length ? [...f.acceptedFormats] : [...ALLOWED_UPLOAD_FORMATS]
    );
    setFieldMaxMb(Math.min(f.maxFileSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB));
    setFieldModalOpen(true);
  };

  const handleSaveFieldModal = (e: FormEvent) => {
    e.preventDefault();
    if (!fieldLabel.trim()) return;

    const existingId =
      editingFieldIndex !== null
        ? formFields[editingFieldIndex].id
        : `fld_${createRandomToken(7).toLowerCase()}`;

    const parsedOptions =
      fieldType === 'select'
        ? fieldOptionsText
            .split(/\r?\n|,/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const nextDef: FormFieldDef = {
      id: existingId,
      type: fieldType,
      label: fieldLabel.trim(),
      helperText: fieldHelper.trim(),
      required: fieldType === 'heading' ? false : fieldRequired,
      ...(fieldType === 'text' ||
      fieldType === 'textarea' ||
      fieldType === 'number' ||
      fieldType === 'url'
        ? { placeholder: fieldPlaceholder.trim() }
        : {}),
      ...(fieldType === 'select' ? { options: parsedOptions } : {}),
      ...(fieldType === 'file'
        ? {
            acceptedFormats:
              fieldFormats.length > 0 ? fieldFormats : [...ALLOWED_UPLOAD_FORMATS],
            maxFileSizeMb: Math.max(
              1,
              Math.min(MAX_UPLOAD_MB, Number(fieldMaxMb) || MAX_UPLOAD_MB)
            ),
          }
        : {}),
    };

    if (editingFieldIndex !== null) {
      setFormFields((prev) =>
        prev.map((item, idx) => (idx === editingFieldIndex ? nextDef : item))
      );
    } else {
      setFormFields((prev) => [...prev, nextDef]);
    }

    setDirty(true);
    setFieldModalOpen(false);
  };

  const moveField = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= formFields.length) return;
    setFormFields((prev) => {
      const next = [...prev];
      const [removed] = next.splice(idx, 1);
      next.splice(target, 0, removed);
      return next;
    });
    setDirty(true);
  };

  const removeField = (idx: number) => {
    setFormFields((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const toggleCarryForward = (refItem: CarryForwardFieldRef) => {
    setCarryForwardFields((prev) => {
      const exists = prev.some(
        (c) =>
          c.sourceReviewId === refItem.sourceReviewId && c.fieldId === refItem.fieldId
      );
      if (exists) {
        return prev.filter(
          (c) =>
            !(c.sourceReviewId === refItem.sourceReviewId && c.fieldId === refItem.fieldId)
        );
      }
      return [...prev, refItem];
    });
    setDirty(true);
  };

  const toggleAllowedFormat = (fmt: AllowedUploadFormat) => {
    setFieldFormats((prev) =>
      prev.includes(fmt) ? prev.filter((item) => item !== fmt) : [...prev, fmt]
    );
  };

  const quickAddField = (preset: (typeof QUICK_ADD_PRESETS)[number]) => {
    const newField: FormFieldDef = {
      id: `fld_${createRandomToken(7).toLowerCase()}`,
      type: preset.type,
      label: preset.defaultLabel,
      helperText: preset.helperText || '',
      required: preset.type !== 'heading',
      ...(preset.type === 'select' ? { options: ['Option A', 'Option B'] } : {}),
      ...(preset.type === 'file'
        ? {
            acceptedFormats: [...ALLOWED_UPLOAD_FORMATS],
            maxFileSizeMb: MAX_UPLOAD_MB,
          }
        : {}),
    };
    setFormFields((prev) => [...prev, newField]);
    setDirty(true);
    showToast(`Added "${preset.buttonLabel}" field — click Edit to customize`, 'info');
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
            {activeBatch.name} · Form &amp; Cadence Builder
          </span>
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5">
            Reviews &amp; Forms ({reviews.length})
          </h1>
          <p className="text-[13.5px] text-text-secondary">
            Configure review milestones, student submission fields, and carry-forward records.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="apple-btn-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Review</span>
        </button>
      </div>

      {reviews.length === 0 ? (
        <div className="apple-card rounded-[20px] p-10 text-center flex flex-col items-center gap-3">
          <FileText className="w-8 h-8 text-[#0A84FF]" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            No Reviews Created Yet
          </h2>
          <p className="text-[13.5px] text-text-secondary max-w-md">
            Start by creating Review 0 (Synopsis / Problem Definition). Each review gets its own customizable student form, temporary QR link, and marking scheme.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="apple-btn-primary mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Create Review 0</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Review Selector List */}
          <aside className="lg:col-span-4 apple-card rounded-[18px] p-3 flex flex-col gap-1.5">
            <span className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-secondary">
              Batch Reviews Sequence
            </span>
            {reviews.map((rev, idx) => {
              const active = rev.id === selectedReview?.id;
              const prevRev = idx > 0 ? reviews[idx - 1] : null;
              const gap = prevRev
                ? computeDaysBetweenDates(prevRev.scheduledDate, rev.scheduledDate)
                : null;
              const shortGap = gap !== null && gap < rev.minIntervalDays;

              return (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => setSelectedReviewId(rev.id)}
                  className={`w-full text-left rounded-[12px] px-3.5 py-3 transition-colors flex flex-col gap-1 ${
                    active
                      ? 'bg-[#0A84FF]/15 border border-[#0A84FF]/40'
                      : 'hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-on-surface truncate">
                      {rev.title}
                    </span>
                    <span
                      className={`text-[11px] font-mono ${
                        rev.submissionLinkOpen ? 'text-success' : 'text-text-secondary'
                      }`}
                    >
                      {rev.submissionLinkOpen ? 'Link ON' : 'Link OFF'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[12px] text-text-secondary font-mono tabular-nums">
                    <span>{rev.scheduledDate || 'No date'}</span>
                    <span>·</span>
                    <span>{rev.formFields.length} fields</span>
                    <span>·</span>
                    <span>{rev.totalMaxMarks}m</span>
                  </div>
                  {shortGap && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-warning">
                      <AlertTriangle className="w-3 h-3" />
                      <span>{gap}d interval (&lt;{rev.minIntervalDays}d)</span>
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          {/* Right Active Review Editor */}
          {selectedReview && (
            <form
              onSubmit={(e) => void handleSaveSelectedReview(e)}
              className="lg:col-span-8 flex flex-col gap-5"
            >
              {/* Review Details Card */}
              <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
                  <div>
                    <h2 className="text-[18px] font-semibold text-on-surface">
                      {selectedReview.title} Configuration
                    </h2>
                    <span className="text-[12px] text-text-secondary">
                      Order #{selectedReview.order} · Max Marks: {selectedReview.totalMaxMarks}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('marking-schemes')}
                      className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Marking Scheme</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('qr-links')}
                      className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Batch QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteStep(1);
                        setDeleteTarget(selectedReview);
                      }}
                      className="min-h-[36px] px-3 rounded-[9px] border border-danger/30 text-danger hover:bg-danger/10 text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12.5px] font-medium text-on-surface">
                      Review Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3.5 py-2 text-[14px] text-on-surface"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12.5px] font-medium text-on-surface">
                      Lifecycle Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => {
                        setStatus(e.target.value as ReviewLifecycleStatus);
                        setDirty(true);
                      }}
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3.5 py-2 text-[14px] text-on-surface"
                    >
                      <option value="draft">Draft (Configuring)</option>
                      <option value="published">Published (Active Review)</option>
                      <option value="closed">Closed (Completed)</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12.5px] font-medium text-on-surface flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Scheduled Date</span>
                    </label>
                    <input
                      type="date"
                      value={scheduledDate}
                      onChange={(e) => {
                        setScheduledDate(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3.5 py-2 text-[14px] font-mono text-on-surface"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-col gap-1.5">
                    <label className="text-[12.5px] font-medium text-on-surface">
                      Instructions / Description
                    </label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="Guidelines displayed at the top of the student review submission form..."
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3.5 py-2 text-[13.5px] text-on-surface"
                    />
                  </div>
                </div>

              </section>

              {/* Carry-Forward Fields Selector */}
              {previousReviews.length > 0 && (
                <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-3.5">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-[#0A84FF] shrink-0 mt-1" />
                    <div>
                      <h3 className="text-[16px] font-semibold text-on-surface">
                        Carry-Forward Previous Review Fields (Read-Only)
                      </h3>
                      <p className="text-[12.5px] text-text-secondary">
                        Select submitted fields from earlier reviews to display as locked, read-only reference for students and faculty during {selectedReview.title}.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3">
                    {previousReviews.map((prevRev) => {
                      const selectableFields = prevRev.formFields.filter(
                        (f) => f.type !== 'heading'
                      );
                      if (selectableFields.length === 0) return null;

                      return (
                        <div
                          key={prevRev.id}
                          className="apple-surface-inset rounded-[14px] p-3.5 flex flex-col gap-2"
                        >
                          <span className="text-[12.5px] font-semibold text-on-surface">
                            From {prevRev.title}
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {selectableFields.map((f) => {
                              const checked = carryForwardFields.some(
                                (c) =>
                                  c.sourceReviewId === prevRev.id && c.fieldId === f.id
                              );
                              return (
                                <label
                                  key={`${prevRev.id}_${f.id}`}
                                  className="flex items-center gap-2 text-[13px] text-on-surface cursor-pointer select-none"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      toggleCarryForward({
                                        sourceReviewId: prevRev.id,
                                        sourceReviewTitle: prevRev.title,
                                        fieldId: f.id,
                                        label: f.label,
                                      })
                                    }
                                    className="w-4 h-4 accent-[#0A84FF]"
                                  />
                                  <span className="truncate">{f.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Dynamic Form Fields Builder */}
              <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-on-surface">
                      Dynamic Student Form Fields ({formFields.length})
                    </h3>
                    <p className="text-[12.5px] text-text-secondary">
                      Student Name and Department Reg. No. are always automatically prefilled and locked at the top of the form.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(true)}
                      className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Preview Form</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormFields((prev) => {
                          const existing = new Set(prev.map((f) => f.id));
                          return [
                            ...prev,
                            ...DEFAULT_PROJECT_DETAIL_FIELDS.filter(
                              (f) => !existing.has(f.id)
                            ).map((f) => ({ ...f })),
                          ];
                        });
                        setDirty(true);
                      }}
                      className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Add Project Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormFields(DEFAULT_REVIEW_0_FIELDS.map((f) => ({ ...f })));
                        setDirty(true);
                      }}
                      className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#0A84FF]" />
                      <span>Load Synopsis Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={openAddFieldModal}
                      className="apple-btn-primary min-h-[36px] px-3 rounded-[9px] text-[12.5px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Custom Field</span>
                    </button>
                  </div>
                </div>

                {/* 1-Click Quick-Add Field Palette */}
                <div className="apple-surface-inset rounded-[14px] p-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] font-medium text-text-secondary mr-1">
                    Quick Add:
                  </span>
                  {QUICK_ADD_PRESETS.map((preset) => (
                    <button
                      key={preset.type}
                      type="button"
                      onClick={() => quickAddField(preset)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white/[0.06] hover:bg-[#0A84FF]/20 border border-white/[0.08] text-[12px] font-medium text-on-surface transition-colors"
                    >
                      <Plus className="w-3 h-3 text-[#0A84FF]" />
                      <span>{preset.buttonLabel}</span>
                    </button>
                  ))}
                </div>

                {formFields.length === 0 ? (
                  <div className="apple-surface-inset rounded-[14px] p-6 text-center text-[13px] text-text-secondary">
                    No form fields defined yet. Use Quick Add above, &ldquo;Custom Field&rdquo;, or &ldquo;Load Synopsis Template&rdquo;.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {formFields.map((field, idx) => (
                      <div
                        key={field.id}
                        className="apple-surface-inset rounded-[14px] px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-2 text-[12px]">
                            <span className="font-mono text-[#0A84FF]">#{idx + 1}</span>
                            <span className="text-text-secondary">
                              {FIELD_TYPE_LABELS[field.type]}
                            </span>
                            {field.required && (
                              <>
                                <span className="text-white/20">·</span>
                                <span className="text-warning font-medium">Required</span>
                              </>
                            )}
                            {field.type === 'file' && field.acceptedFormats && (
                              <>
                                <span className="text-white/20">·</span>
                                <span className="font-mono text-text-secondary uppercase">
                                  {field.acceptedFormats.join('/')} (
                                  {Math.min(field.maxFileSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB)}MB)
                                </span>
                              </>
                            )}
                          </div>
                          <span className="text-[14px] font-semibold text-on-surface truncate">
                            {field.label}
                          </span>
                          {field.helperText && (
                            <span className="text-[12px] text-text-secondary truncate">
                              {field.helperText}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveField(idx, -1)}
                            className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.06] disabled:opacity-30"
                            aria-label="Move field up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === formFields.length - 1}
                            onClick={() => moveField(idx, 1)}
                            className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.06] disabled:opacity-30"
                            aria-label="Move field down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditFieldModal(idx)}
                            className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.06]"
                            aria-label="Edit field"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeField(idx)}
                            className="p-1.5 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.06]"
                            aria-label="Remove field"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
                  <span className="text-[12.5px] text-text-secondary">
                    {dirty ? 'You have unsaved changes to this review.' : 'All review changes saved.'}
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
                    <span>Save Review Form</span>
                  </button>
                </div>
              </section>
            </form>
          )}
        </div>
      )}

      {/* Create Review Modal */}
      <AppleModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        labelledBy="create-review-title"
      >
        <form onSubmit={(e) => void handleCreateReview(e)} className="flex flex-col gap-4">
          <h2 id="create-review-title" className="text-[19px] font-semibold text-on-surface">
            Create New Review
          </h2>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Review Title *</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Review 0 — Synopsis"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Scheduled Date</label>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Description</label>
            <textarea
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Brief scope of this review milestone"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <label className="flex items-center gap-2.5 text-[13px] text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={useDefaultFields}
              onChange={(e) => setUseDefaultFields(e.target.checked)}
              className="w-4 h-4 accent-[#0A84FF]"
            />
            <span>Pre-populate with Review 0 Synopsis form template</span>
          </label>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2"
            >
              {creating && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>Create Review</span>
            </button>
          </div>
        </form>
      </AppleModal>

      {/* Add / Edit Field Modal */}
      <AppleModal
        open={fieldModalOpen}
        onClose={() => setFieldModalOpen(false)}
        labelledBy="field-modal-title"
      >
        <form onSubmit={handleSaveFieldModal} className="flex flex-col gap-4">
          <h2 id="field-modal-title" className="text-[19px] font-semibold text-on-surface">
            {editingFieldIndex !== null ? 'Edit Form Field' : 'Add Form Field'}
          </h2>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Field Type *</label>
            <select
              value={fieldType}
              onChange={(e) => setFieldType(e.target.value as FormFieldType)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            >
              {(Object.keys(FIELD_TYPE_LABELS) as FormFieldType[]).map((t) => (
                <option key={t} value={t}>
                  {FIELD_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Field Label *</label>
            <input
              type="text"
              required
              value={fieldLabel}
              onChange={(e) => setFieldLabel(e.target.value)}
              placeholder="e.g., Dataset Source & Preprocessing Notes"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Helper Guidance</label>
            <input
              type="text"
              value={fieldHelper}
              onChange={(e) => setFieldHelper(e.target.value)}
              placeholder="Optional instructions shown below the label"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          {(fieldType === 'text' ||
            fieldType === 'textarea' ||
            fieldType === 'number' ||
            fieldType === 'url') && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Placeholder</label>
              <input
                type="text"
                value={fieldPlaceholder}
                onChange={(e) => setFieldPlaceholder(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
          )}

          {fieldType === 'select' && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">
                Dropdown Options (one per line)
              </label>
              <textarea
                rows={4}
                value={fieldOptionsText}
                onChange={(e) => setFieldOptionsText(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[13.5px] text-on-surface"
              />
            </div>
          )}

          {fieldType === 'file' && (
            <div className="apple-surface-inset rounded-[14px] p-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12.5px] font-medium text-on-surface">
                  Allowed Document Formats
                </label>
                <div className="flex flex-wrap gap-3">
                  {ALLOWED_UPLOAD_FORMATS.map((fmt) => (
                    <label
                      key={fmt}
                      className="inline-flex items-center gap-1.5 text-[12.5px] uppercase font-mono text-on-surface cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={fieldFormats.includes(fmt)}
                        onChange={() => toggleAllowedFormat(fmt)}
                        className="w-4 h-4 accent-[#0A84FF]"
                      />
                      <span>{fmt}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-[12.5px] font-medium text-on-surface">
                  Max File Size (MB, up to {MAX_UPLOAD_MB} MB)
                </label>
                <input
                  type="number"
                  min={1}
                  max={MAX_UPLOAD_MB}
                  value={fieldMaxMb}
                  onChange={(e) => setFieldMaxMb(Number(e.target.value))}
                  className="w-28 rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-1.5 text-[13.5px] font-mono text-on-surface"
                />
              </div>
            </div>
          )}

          {fieldType !== 'heading' && (
            <label className="flex items-center gap-2.5 text-[13px] text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={fieldRequired}
                onChange={(e) => setFieldRequired(e.target.checked)}
                className="w-4 h-4 accent-[#0A84FF]"
              />
              <span>Required field for student submission</span>
            </label>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setFieldModalOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
            >
              {editingFieldIndex !== null ? 'Update Field' : 'Add Field'}
            </button>
          </div>
        </form>
      </AppleModal>

      {/* Delete Review Confirmation Modal (two-step) */}
      <AppleModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteStep(1);
          }
        }}
        labelledBy="delete-review-title"
        rimVariant="destructive"
      >
        {deleteStep === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-danger/15 border border-danger/30">
                <AlertTriangle className="w-5 h-5 text-danger" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-review-title" className="text-[19px] font-semibold text-on-surface">
                  Delete {deleteTarget?.title}?
                </h2>
                <p className="text-[13px] text-text-secondary mt-0.5">
                  This permanently cancels this review. Only the marking is deleted —
                  everything students submitted stays exactly as it was before evaluation
                  started:
                </p>
              </div>
            </div>
            <ul className="flex flex-col gap-1.5 text-[13.5px] text-text-secondary list-disc pl-5">
              <li>
                <strong className="text-on-surface">{deleteCounts.evaluations}</strong> evaluation
                mark record(s) — permanently deleted; marks must start from first if this review
                is recreated
              </li>
              <li>
                <strong className="text-on-surface">{deleteCounts.submissions}</strong> student
                submission(s) — <strong className="text-success">KEPT as-is</strong> (form answers
                remain recorded)
              </li>
              <li>
                <strong className="text-on-surface">{deleteCounts.files}</strong> uploaded
                file(s) — <strong className="text-success">KEPT in storage</strong>
              </li>
              <li>The review itself and its QR/link window will be removed</li>
            </ul>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteStep(1);
                }}
                className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setDeleteStep(2)}
                className="min-h-[40px] px-4 rounded-[10px] bg-danger text-white text-[13px] font-semibold inline-flex items-center gap-2"
              >
                <span>Continue</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-danger/15 border border-danger/30">
                <AlertTriangle className="w-5 h-5 text-danger" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-review-title" className="text-[19px] font-semibold text-on-surface">
                  Are you absolutely sure?
                </h2>
                <p className="text-[13.5px] text-text-secondary mt-0.5">
                  Final confirmation: <strong className="text-on-surface">{deleteTarget?.title}</strong> will
                  be deleted and ALL its marks ({deleteCounts.evaluations}) permanently removed
                  right now. Student submissions ({deleteCounts.submissions}) and files (
                  {deleteCounts.files}) will be KEPT unchanged. This cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteStep(1)}
                className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
              >
                Back
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteReview()}
                className="min-h-[40px] px-4 rounded-[10px] bg-danger text-white text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
                <span>Permanently Delete Review + All Marks</span>
              </button>
            </div>
          </div>
        )}
      </AppleModal>

      {/* Live Student Form Preview Modal */}
      <AppleModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        labelledBy="preview-form-title"
        maxWidthClass="sm:max-w-3xl"
      >
        <div className="flex flex-col gap-5">
          <div className="border-b border-white/[0.08] pb-3">
            <span className="text-[12px] font-medium text-[#0A84FF]">
              {activeBatch.name} · {title || selectedReview?.title || 'Review Form'} (Student Preview)
            </span>
            <h2 id="preview-form-title" className="text-[20px] font-semibold text-on-surface mt-0.5">
              Student Submission Form Preview
            </h2>
            {description && (
              <p className="text-[13px] text-text-secondary mt-1">{description}</p>
            )}
          </div>

          {/* Prefilled Locked Fields Preview */}
          <div className="apple-surface-inset rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11.5px] text-text-secondary flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#0A84FF]" />
                <span>Department Reg. No. (Locked)</span>
              </span>
              <input
                type="text"
                readOnly
                value={exampleRegNoForBatch(activeBatch)}
                className="w-full rounded-[9px] bg-black/40 border border-white/[0.08] px-3 py-2 text-[13.5px] font-mono text-text-secondary"
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11.5px] text-text-secondary flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#0A84FF]" />
                <span>Student Name (Locked)</span>
              </span>
              <input
                type="text"
                readOnly
                value="Prefilled from Verified Roster"
                className="w-full rounded-[9px] bg-black/40 border border-white/[0.08] px-3 py-2 text-[13.5px] text-text-secondary"
              />
            </div>
          </div>

          {carryForwardFields.length > 0 && (
            <div className="rounded-[14px] bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col gap-2">
              <span className="text-[12.5px] font-semibold text-on-surface flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#0A84FF]" />
                <span>Carried-Forward Previous Review Fields ({carryForwardFields.length})</span>
              </span>
              {carryForwardFields.map((c) => (
                <div key={`${c.sourceReviewId}_${c.fieldId}`} className="text-[12px] text-text-secondary">
                  • {c.sourceReviewTitle} → {c.label}
                </div>
              ))}
            </div>
          )}

          {/* Dynamic Fields Preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {formFields.map((field) => {
              if (field.type === 'heading') {
                return (
                  <div key={field.id} className="md:col-span-2 pt-2 border-t border-white/[0.08]">
                    <h3 className="text-[15px] font-semibold text-on-surface">{field.label}</h3>
                    {field.helperText && (
                      <p className="text-[12px] text-text-secondary">{field.helperText}</p>
                    )}
                  </div>
                );
              }
              if (field.type === 'file') {
                return (
                  <div key={field.id} className="md:col-span-2 flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-on-surface">
                      {field.label}
                      {field.required && <span className="text-danger ml-1">*</span>}
                    </label>
                    {field.helperText && (
                      <p className="text-[12px] text-text-secondary">{field.helperText}</p>
                    )}
                    <div className="rounded-[12px] border border-dashed border-white/[0.18] bg-black/30 p-4 flex flex-col items-center justify-center gap-1.5 text-center">
                      <UploadCloud className="w-5 h-5 text-[#0A84FF]" />
                      <span className="text-[12.5px] font-medium text-on-surface">
                        Student uploads {(field.acceptedFormats ?? ALLOWED_UPLOAD_FORMATS).join(', ').toUpperCase()}
                      </span>
                      <span className="text-[11px] text-text-secondary">
                        Max {Math.min(field.maxFileSizeMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB)} MB
                      </span>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={field.id}
                  className={`flex flex-col gap-1.5 ${field.type === 'textarea' ? 'md:col-span-2' : ''}`}
                >
                  <label className="text-[13px] font-medium text-on-surface">
                    {field.label}
                    {field.required && <span className="text-danger ml-1">*</span>}
                  </label>
                  {field.helperText && (
                    <p className="text-[12px] text-text-secondary">{field.helperText}</p>
                  )}
                  {field.type === 'textarea' ? (
                    <textarea
                      rows={3}
                      disabled
                      placeholder={field.placeholder || 'Student paragraph response...'}
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-text-secondary"
                    />
                  ) : field.type === 'select' ? (
                    <select
                      disabled
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-text-secondary"
                    >
                      <option>Select: {(field.options ?? []).join(' / ')}</option>
                    </select>
                  ) : (
                    <input
                      type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
                      disabled
                      placeholder={field.placeholder || FIELD_TYPE_LABELS[field.type]}
                      className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-text-secondary"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="apple-btn-primary min-h-[38px] px-4 rounded-[10px] text-[13px] font-semibold"
            >
              Close Preview
            </button>
          </div>
        </div>
      </AppleModal>
    </div>
  );
}
