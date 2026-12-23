import { FormEvent, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Edit3,
  FolderKanban,
  Loader2,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { LoaderOne } from '../components/ui/unique-loader-components';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';
import { Batch, BatchStatus } from '../types/portal';

export function UniversalBoardView() {
  const {
    batches,
    batchesLoading,
    publicConfig,
    selectBatch,
    navigate,
    createBatch,
    updateBatch,
    deleteBatch,
    updatePortalConfig,
    showToast,
  } = usePortal();

  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null);
  const [batchName, setBatchName] = useState('');
  const [program, setProgram] = useState('M.Sc. Data Science');
  const [startYear, setStartYear] = useState(2025);
  const [endYear, setEndYear] = useState(2027);
  const [status, setStatus] = useState<BatchStatus>('active');
  const [description, setDescription] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Batch | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [portalTitle, setPortalTitle] = useState(publicConfig.portalTitle);
  const [departmentName, setDepartmentName] = useState(publicConfig.departmentName);
  const [institutionName, setInstitutionName] = useState(publicConfig.institutionName);
  const [academicTermLabel, setAcademicTermLabel] = useState(publicConfig.academicTermLabel);
  const [portalDesc, setPortalDesc] = useState(publicConfig.description);
  const [portalSaving, setPortalSaving] = useState(false);

  const openCreateModal = () => {
    setEditingBatch(null);
    setBatchName(`Batch ${new Date().getFullYear()}–${new Date().getFullYear() + 2}`);
    setProgram('M.Sc. Data Science');
    setStartYear(new Date().getFullYear());
    setEndYear(new Date().getFullYear() + 2);
    setStatus('active');
    setDescription('');
    setBatchModalOpen(true);
  };

  const openEditModal = (batch: Batch) => {
    setEditingBatch(batch);
    setBatchName(batch.name);
    setProgram(batch.program);
    setStartYear(batch.startYear);
    setEndYear(batch.endYear);
    setStatus(batch.status);
    setDescription(batch.description);
    setBatchModalOpen(true);
  };

  const handleSaveBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!batchName.trim()) return;
    setSavingBatch(true);
    try {
      if (editingBatch) {
        await updateBatch(editingBatch.id, {
          name: batchName,
          program,
          startYear,
          endYear,
          status,
          description,
        });
      } else {
        const newId = await createBatch({
          name: batchName,
          program,
          startYear,
          endYear,
          description,
        });
        selectBatch(newId);
        navigate('batch-overview');
      }
      setBatchModalOpen(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to save academic batch.'), 'warning');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteBatch(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to delete batch.'), 'warning');
    } finally {
      setDeleting(false);
    }
  };

  const handleSavePortalSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (portalSaving) return;
    setPortalSaving(true);
    try {
      await updatePortalConfig({
        portalTitle,
        departmentName,
        institutionName,
        description: portalDesc,
        academicTermLabel,
      });
      setPortalModalOpen(false);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to save portal details.'), 'warning');
    } finally {
      setPortalSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[12.5px] font-medium text-[#0A84FF]">
            {publicConfig.departmentName} · {publicConfig.institutionName}
          </span>
          <h1 className="text-[24px] sm:text-[32px] font-semibold tracking-[-0.03em] text-on-surface">
            Academic Batches
          </h1>
          <p className="text-[14px] text-text-secondary max-w-2xl">
            Manage cohorts, student rosters, review forms, staff evaluators, and evaluations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPortalTitle(publicConfig.portalTitle);
              setDepartmentName(publicConfig.departmentName);
              setInstitutionName(publicConfig.institutionName);
              setAcademicTermLabel(publicConfig.academicTermLabel);
              setPortalDesc(publicConfig.description);
              setPortalModalOpen(true);
            }}
            className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-[10px] text-[13px] font-medium"
          >
            <Settings2 className="w-4 h-4" />
            <span>Portal Info</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="apple-btn-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13.5px] font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Create Batch</span>
          </button>
        </div>
      </div>

      {/* Academic Batches Full-Canvas Grid */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold text-on-surface">
            Managed Batches ({batches.length})
          </h2>
        </div>

        {batchesLoading ? (
          <div className="apple-card rounded-[18px] p-10 flex flex-col items-center justify-center gap-3">
            <LoaderOne />
            <span className="text-[13.5px] text-text-secondary">Loading batches...</span>
          </div>
        ) : batches.length === 0 ? (
          <div className="apple-card rounded-[22px] p-12 flex flex-col items-center justify-center text-center gap-3">
            <FolderKanban className="w-9 h-9 text-[#0A84FF]" />
            <h3 className="text-[19px] font-semibold text-on-surface">
              Create Your First Batch
            </h3>
            <p className="text-[14px] text-text-secondary max-w-md">
              Add an academic cohort to start managing students, reviews, staff evaluators, and results.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="apple-btn-primary mt-2 inline-flex items-center gap-1.5 min-h-[42px] px-5 rounded-[11px] text-[13.5px] font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Batch</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {batches.map((batch) => {
              const staffCount = batch.staffEmails?.length ?? 0;
              return (
                <article
                  key={batch.id}
                  className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col justify-between gap-5"
                >
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[12px] text-text-secondary">
                          {batch.program} ·{' '}
                          <span
                            className={
                              batch.status === 'active'
                                ? 'text-success font-medium'
                                : 'text-warning'
                            }
                          >
                            {batch.status === 'active' ? 'Active' : 'Archived'}
                          </span>
                        </span>
                        <h3 className="text-[20px] font-semibold text-on-surface mt-0.5 truncate">
                          {batch.name}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(batch)}
                          title="Edit batch"
                          aria-label={`Edit ${batch.name}`}
                          className="p-2 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.07]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(batch)}
                          title="Delete batch"
                          aria-label={`Delete ${batch.name}`}
                          className="p-2 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.07]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {batch.description && (
                      <p className="text-[13px] text-text-secondary line-clamp-2">
                        {batch.description}
                      </p>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-white/[0.07] text-[12.5px]">
                      <div>
                        <span className="text-text-secondary block text-[11px]">Students</span>
                        <span className="font-mono font-semibold text-on-surface tabular-nums">
                          {batch.studentCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-text-secondary block text-[11px]">Reviews</span>
                        <span className="font-mono font-semibold text-on-surface tabular-nums">
                          {batch.reviewCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-text-secondary block text-[11px]">Staff</span>
                        <span className="font-mono font-semibold text-on-surface tabular-nums">
                          {staffCount}/7
                        </span>
                      </div>
                      <div>
                        <span className="text-text-secondary block text-[11px]">Eval</span>
                        <span
                          className={`font-medium ${
                            batch.evaluationOpen ? 'text-success' : 'text-text-secondary'
                          }`}
                        >
                          {batch.evaluationOpen ? 'ON' : 'OFF'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end text-[12px] text-text-secondary pt-1">
                      <span>
                        Batch QR:{' '}
                        <strong
                          className={
                            batch.registrationLinkOpen ? 'text-success' : 'text-text-secondary'
                          }
                        >
                          {batch.registrationLinkOpen ? 'ON' : 'OFF'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      selectBatch(batch.id);
                      navigate('batch-overview');
                    }}
                    className="apple-btn-primary w-full min-h-[42px] px-4 rounded-[11px] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <span>Open Batch Workspace</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Batch Modal */}
      <AppleModal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        labelledBy="batch-modal-title"
      >
        <form onSubmit={(e) => void handleSaveBatch(e)} className="flex flex-col gap-4">
          <h2 id="batch-modal-title" className="text-[19px] font-semibold text-on-surface">
            {editingBatch ? 'Edit Academic Batch' : 'Create Academic Batch'}
          </h2>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Batch Name *</label>
            <input
              type="text"
              required
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="e.g., Batch 2025–2027"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Program *</label>
            <input
              type="text"
              required
              value={program}
              onChange={(e) => setProgram(e.target.value)}
              placeholder="e.g., M.Sc. Data Science"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Start Year</label>
              <input
                type="number"
                min={2000}
                max={2100}
                value={startYear}
                onChange={(e) => setStartYear(Number(e.target.value))}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">End Year</label>
              <input
                type="number"
                min={2000}
                max={2100}
                value={endYear}
                onChange={(e) => setEndYear(Number(e.target.value))}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
              />
            </div>
          </div>

          {editingBatch && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Batch Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BatchStatus)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Notes / Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional cohort notes..."
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setBatchModalOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingBatch}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {savingBatch && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>{editingBatch ? 'Save Changes' : 'Create Batch'}</span>
            </button>
          </div>
        </form>
      </AppleModal>

      {/* Delete Batch Modal */}
      <AppleModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        labelledBy="delete-batch-title"
        rimVariant="destructive"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <Archive className="w-5 h-5 text-danger shrink-0 mt-0.5" />
            <div>
              <h2 id="delete-batch-title" className="text-[18px] font-semibold text-on-surface">
                Delete {deleteTarget?.name}?
              </h2>
              <p className="text-[13.5px] text-text-secondary mt-1">
                This permanently removes all students, reviews, staff slots, submissions, and evaluations inside this batch. Consider archiving instead to keep historical records.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold bg-danger text-white hover:opacity-90 disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete Permanently'}
            </button>
          </div>
        </div>
      </AppleModal>

      {/* Portal Public Info Modal */}
      <AppleModal
        open={portalModalOpen}
        onClose={() => setPortalModalOpen(false)}
        labelledBy="portal-info-title"
      >
        <form onSubmit={(e) => void handleSavePortalSettings(e)} className="flex flex-col gap-4">
          <h2 id="portal-info-title" className="text-[19px] font-semibold text-on-surface">
            Institutional Portal Details
          </h2>
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Portal Title</label>
            <input
              type="text"
              required
              value={portalTitle}
              onChange={(e) => setPortalTitle(e.target.value)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Department</label>
              <input
                type="text"
                required
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Institution</label>
              <input
                type="text"
                required
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Academic Term Label</label>
            <input
              type="text"
              required
              value={academicTermLabel}
              onChange={(e) => setAcademicTermLabel(e.target.value)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Description</label>
            <textarea
              rows={3}
              value={portalDesc}
              onChange={(e) => setPortalDesc(e.target.value)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPortalModalOpen(false)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={portalSaving}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {portalSaving && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>Save Details</span>
            </button>
          </div>
        </form>
      </AppleModal>
    </div>
  );
}
