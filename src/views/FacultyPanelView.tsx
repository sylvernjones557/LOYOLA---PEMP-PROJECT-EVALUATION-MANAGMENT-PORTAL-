import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  GraduationCap,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import {
  DEFAULT_DEPARTMENT_NAME,
  DEFAULT_FACULTY_DESIGNATION,
  MAX_FACULTY_SLOTS,
} from '../data/defaults';
import { formatFirebaseError } from '../firebase';
import {
  FACULTY_SLOT_IDS,
  FacultyProfile,
  FacultySlotId,
} from '../types/portal';

export function FacultyPanelView() {
  const {
    activeBatch,
    facultyList,
    evaluations,
    saveFacultyProfile,
    deleteFacultyProfile,
    navigate,
    showToast,
  } = usePortal();

  const [modalOpen, setModalOpen] = useState(false);
  const [targetSlot, setTargetSlot] = useState<FacultySlotId>('f1');
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState(DEFAULT_FACULTY_DESIGNATION);
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState(DEFAULT_DEPARTMENT_NAME);
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingSlot, setDeletingSlot] = useState<FacultySlotId | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FacultyProfile | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  if (!activeBatch) {
    return (
      <div className="apple-card rounded-[20px] p-8 text-center flex flex-col items-center gap-3">
        <GraduationCap className="w-8 h-8 text-[#0A84FF]" />
        <p className="text-[14px] text-text-secondary">
          Select an academic batch first to configure its staff evaluators.
        </p>
        <button
          type="button"
          onClick={() => navigate('universal-board')}
          className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
        >
          Go to All Batches
        </button>
      </div>
    );
  }

  const usedSlots = new Set(facultyList.map((f) => f.id));
  const nextFreeSlot = FACULTY_SLOT_IDS.find((slot) => !usedSlots.has(slot)) ?? null;

  const openAddModal = () => {
    if (!nextFreeSlot) return;
    setTargetSlot(nextFreeSlot);
    setName('');
    setDesignation(DEFAULT_FACULTY_DESIGNATION);
    setEmail('');
    setDepartment(DEFAULT_DEPARTMENT_NAME);
    setPhone('');
    setActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (fac: FacultyProfile) => {
    setTargetSlot(fac.id);
    setName(fac.name);
    setDesignation(fac.designation || DEFAULT_FACULTY_DESIGNATION);
    setEmail(fac.email);
    setDepartment(fac.department || DEFAULT_DEPARTMENT_NAME);
    setPhone(fac.phone || '');
    setActive(fac.active);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim() || !email.trim()) {
      setFormError('Staff name and Google email are required.');
      return;
    }
    setSaving(true);
    try {
      await saveFacultyProfile(activeBatch.id, targetSlot, {
        name,
        designation: designation.trim() || DEFAULT_FACULTY_DESIGNATION,
        email,
        department,
        phone,
        active,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(formatFirebaseError(err, 'Failed to save staff profile.'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteFaculty = async () => {
    if (!deleteTarget || deletingSlot) return;
    setDeletingSlot(deleteTarget.id);
    try {
      await deleteFacultyProfile(activeBatch.id, deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to remove staff evaluator.'), 'warning');
    } finally {
      setDeletingSlot(null);
    }
  };

  // Marks this staff member has recorded in the currently loaded batch data
  // (all reviews, all students). Deletion re-checks the database and removes
  // every matching record, so the count below is the number at risk.
  const deleteTargetEvalCount = deleteTarget
    ? evaluations.filter(
        (e) =>
          e.facultyId === deleteTarget.id &&
          e.facultyEmail.trim().toLowerCase() === deleteTarget.email.trim().toLowerCase()
      ).length
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <AnimatedBackButton
            label={`Back to ${activeBatch.name}`}
            compactLabel="Back"
            onClick={() => navigate('batch-overview')}
            className="mb-2 min-h-[36px] px-3 text-[12.5px]"
          />
          <span className="block text-[12.5px] font-medium text-[#0A84FF]">
            {activeBatch.name} · Batch Staff Evaluators (Max {MAX_FACULTY_SLOTS})
          </span>
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5">
            Batch Staff Panel ({facultyList.length} / {MAX_FACULTY_SLOTS})
          </h1>
          <p className="text-[13.5px] text-text-secondary max-w-2xl">
            Manage authorized staff evaluators for this batch. Active staff marks are averaged per student.
          </p>
        </div>

        <button
          type="button"
          disabled={!nextFreeSlot}
          onClick={openAddModal}
          className="apple-btn-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold disabled:opacity-40 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>{nextFreeSlot ? 'Add Staff Member' : 'All 7 Slots Used'}</span>
        </button>
      </div>

      {facultyList.length === 0 ? (
        <div className="apple-card rounded-[20px] p-10 text-center flex flex-col items-center gap-3">
          <GraduationCap className="w-8 h-8 text-[#0A84FF]" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            No Staff Evaluators Configured for {activeBatch.name}
          </h2>
          <p className="text-[13.5px] text-text-secondary max-w-md">
            Add up to 7 faculty evaluators (default designation: Assistant Professor) with their Google email addresses.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="apple-btn-primary mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Add First Staff Member</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {facultyList.map((fac) => (
            <article
              key={fac.id}
              className="apple-card rounded-[18px] p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="font-mono text-[#0A84FF] uppercase">{fac.id}</span>
                    <span className="text-white/20">·</span>
                    <span className={fac.active ? 'text-success font-medium' : 'text-text-secondary'}>
                      {fac.active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <h3 className="text-[18px] font-semibold text-on-surface mt-0.5 truncate">
                    {fac.name}
                  </h3>
                  <p className="text-[13px] text-text-secondary">{fac.designation}</p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(fac)}
                    className="p-2 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.07]"
                    aria-label={`Edit ${fac.name}`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingSlot === fac.id}
                    onClick={() => setDeleteTarget(fac)}
                    title="Remove staff and all their marks"
                    className="p-2 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.07] disabled:opacity-40"
                    aria-label={`Remove ${fac.name} and all their marks`}
                  >
                    {deletingSlot === fac.id ? (
                      <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-white/[0.07] text-[12.5px] flex flex-col gap-1">
                <span className="font-mono text-on-surface truncate">{fac.email}</span>
                <span className="text-text-secondary truncate">
                  {fac.department}
                  {fac.phone ? ` · ${fac.phone}` : ''}
                </span>
                <span className="inline-flex items-center gap-1 text-[11.5px] text-text-secondary pt-1">
                  <CheckCircle2 className="w-3 h-3 text-[#0A84FF]" />
                  <span>{fac.uid ? 'Google account linked' : 'Awaiting first Google sign-in'}</span>
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      <AppleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        labelledBy="faculty-modal-title"
      >
        <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-4">
          <h2 id="faculty-modal-title" className="text-[19px] font-semibold text-on-surface">
            {usedSlots.has(targetSlot)
              ? `Edit Staff (${targetSlot.toUpperCase()})`
              : `Add Staff (${targetSlot.toUpperCase()})`}
          </h2>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Staff Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Dr. Kavitha S"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Designation *</label>
              <input
                type="text"
                required
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="Assistant Professor"
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">
                Google Email *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="faculty@loyolacollege.edu"
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-[13.5px] text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 accent-[#0A84FF]"
            />
            <span>Active evaluator (can sign in when Batch Admin is active)</span>
          </label>

          {formError && (
            <div className="rounded-[10px] bg-danger/10 border border-danger/30 p-3 text-[13px] text-danger">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>Save Staff</span>
            </button>
          </div>
        </form>
      </AppleModal>

      {/* Delete Staff + All Their Marks Confirmation */}
      <AppleModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingSlot) setDeleteTarget(null);
        }}
        labelledBy="delete-faculty-title"
        rimVariant="destructive"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-danger/15 border border-danger/30">
              <AlertTriangle className="w-5 h-5 text-danger" />
            </span>
            <div className="min-w-0">
              <h2 id="delete-faculty-title" className="text-[18px] font-semibold text-on-surface">
                Remove {deleteTarget?.name} ({deleteTarget?.id.toUpperCase()})?
              </h2>
              <p className="text-[12.5px] text-text-secondary font-mono truncate">
                {deleteTarget?.email}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 text-[13.5px] text-text-secondary">
            <p className="font-semibold text-on-surface">
              This is a permanent decision and cannot be undone.
            </p>
            <ul className="flex flex-col gap-1.5 list-disc pl-5">
              <li>
                The staff profile is removed and this Google account can no longer sign in as
                staff for {activeBatch.name}.
              </li>
              <li>
                <strong className="text-on-surface">
                  {deleteTargetEvalCount} evaluation record
                  {deleteTargetEvalCount === 1 ? '' : 's'}
                </strong>{' '}
                entered by this staff member in this batch will be permanently deleted — for{' '}
                <strong className="text-on-surface">every review and every student</strong>,
                including submitted marks, drafts and remarks.
              </li>
              <li>
                Student totals, averages and results will recalculate without this staff
                member&rsquo;s marks.
              </li>
            </ul>
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              disabled={Boolean(deletingSlot)}
              onClick={() => setDeleteTarget(null)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(deletingSlot)}
              onClick={() => void handleConfirmDeleteFaculty()}
              className="min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold bg-danger text-white inline-flex items-center gap-2 disabled:opacity-50"
            >
              {deletingSlot && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>{deletingSlot ? 'Deleting...' : 'Delete Staff + All Marks'}</span>
            </button>
          </div>
        </div>
      </AppleModal>
    </div>
  );
}
