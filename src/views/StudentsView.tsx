import React, { FormEvent, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  History,
  Loader2,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';
import { Student } from '../types/portal';
import { formatScore, formatSubmissionTime } from '../utils/scoring';
import { downloadStoredDocument } from '../utils/storageClient';
import { ImportedStudentDraft, parseStudentRosterFile } from '../utils/studentImport';
import {
  batchYearPrefix,
  displayRegNo,
  exampleEmailForBatch,
  exampleRegNoForBatch,
  formatRegNoInput,
  isValidRegNo,
  normalizeRegNo,
  regNoEmailLocalPart,
  regNoErrorForBatch,
  regNoMatches,
  regNoRuleForBatch,
} from '../utils/regNo';

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function StudentsView() {
  const {
    activeBatch,
    students,
    reviews,
    submissions,
    evaluations,
    facultyList,
    createStudent,
    updateStudent,
    deleteStudent,
    importStudentsBatch,
    seedSampleStudents,
    navigate,
    showToast,
  } = usePortal();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Registered' | 'Pending'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [regNo, setRegNo] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');

  const [projectTitle, setProjectTitle] = useState('');
  const [projectDomain, setProjectDomain] = useState('');
  const [guideName, setGuideName] = useState('');
  const [registrationStatus, setRegistrationStatus] = useState<'Pending' | 'Registered'>('Registered');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [historyStudent, setHistoryStudent] = useState<Student | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    drafts: ImportedStudentDraft[];
    skippedRows: number;
  } | null>(null);
  const [importing, setImporting] = useState(false);

  const subCountByStudent = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of submissions) {
      map.set(s.studentId, (map.get(s.studentId) ?? 0) + 1);
    }
    return map;
  }, [submissions]);

  const submittedEvalCountByStudent = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of evaluations) {
      if (e.status === 'Submitted') {
        map.set(e.studentId, (map.get(e.studentId) ?? 0) + 1);
      }
    }
    return map;
  }, [evaluations]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter !== 'all' && s.registrationStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        regNoMatches(s.regNo, q) ||
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.projectTitle.toLowerCase().includes(q)
      );
    });
  }, [students, search, statusFilter]);

  const activeStaffNames = useMemo(
    () =>
      Array.from(
        new Set(
          facultyList
            .filter((f) => f.active)
            .map((f) => f.name.trim())
            .filter(Boolean)
        )
      ),
    [facultyList]
  );

  if (!activeBatch) return null;

  // Batch admission-year prefix for examples/hints. The roster's majority
  // reg. number prefix wins (it is the real data); otherwise decode from
  // the batch's startYear / name / id (2025 batch -> "25", never hard-coded).
  const rosterYearPrefix = (() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      const yy = /^(\d{2})/.exec(s.regNo.trim())?.[1];
      if (yy) counts.set(yy, (counts.get(yy) ?? 0) + 1);
    }
    let best = '';
    let bestCount = 0;
    for (const [yy, n] of counts) {
      if (n > bestCount) {
        best = yy;
        bestCount = n;
      }
    }
    return best;
  })();
  const batchYearSource = rosterYearPrefix
    ? { startYear: 2000 + Number(rosterYearPrefix) }
    : activeBatch;
  const expectedYy = batchYearPrefix(batchYearSource);
  const regExample = exampleRegNoForBatch(batchYearSource);
  const emailExample = exampleEmailForBatch(batchYearSource);
  const regRule = regNoRuleForBatch(batchYearSource);
  const typedYy = /^\d{2}/.test(regNo.trim()) ? regNo.trim().slice(0, 2) : '';
  const regYearMismatch = Boolean(expectedYy && typedYy && typedYy !== expectedYy);

  const openCreateModal = () => {
    setEditingStudent(null);
    setRegNo('');
    setName('');
    setEmail('');
    setProjectTitle('');
    setProjectDomain('');
    setGuideName('None');
    setRegistrationStatus('Registered');
    setActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (student: Student) => {
    setEditingStudent(student);
    setRegNo(displayRegNo(student.regNo));
    setName(student.name);
    setEmail(student.email);
    setProjectTitle(student.projectTitle);
    setProjectDomain(student.projectDomain);
    setGuideName(student.guideName.trim() || 'None');
    setRegistrationStatus(student.registrationStatus);
    setActive(student.active);
    setFormError(null);
    setModalOpen(true);
  };

  const handleRegNoChange = (val: string) => {
    const clean = formatRegNoInput(val);
    setRegNo(clean);
    if (!editingStudent && clean.trim()) {
      setEmail(`${regNoEmailLocalPart(clean)}@loyolacollege.edu`);
    }
  };

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!regNo.trim() || !name.trim() || !email.trim()) {
      setFormError('Registration number, student name, and official college email are required.');
      return;
    }
    const canonicalRegNo = normalizeRegNo(regNo);
    if (!isValidRegNo(canonicalRegNo)) {
      setFormError(regNoErrorForBatch(batchYearSource));
      return;
    }

    setSaving(true);
    try {
      if (editingStudent) {
        await updateStudent(activeBatch.id, editingStudent.id, {
          regNo: canonicalRegNo,
          name,
          email,
          // Mobile is no longer collected in the admin form; preserve any
          // number already on record (e.g. filled by the student via QR).
          mobile: editingStudent.mobile,
          projectTitle,
          projectDomain,
          guideName,
          registrationStatus,
          active,
        });
      } else {
        await createStudent(activeBatch.id, {
          regNo: canonicalRegNo,
          name,
          email,
          mobile: '',
          projectTitle,
          projectDomain,
          guideName,
          registrationStatus,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(formatFirebaseError(err, 'Unable to save student record.'));
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseStudentRosterFile(file);
      if (parsed.students.length === 0) {
        showToast('No valid student rows found in file', 'warning');
        return;
      }
      setImportPreview({ drafts: parsed.students, skippedRows: parsed.skippedRows });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to read spreadsheet file',
        'warning'
      );
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importing) return;
    setImporting(true);
    try {
      await importStudentsBatch(activeBatch.id, importPreview.drafts);
      setImportPreview(null);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to import student roster.'), 'warning');
    } finally {
      setImporting(false);
    }
  };

  const handleSeedSamples = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      await seedSampleStudents(activeBatch.id);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to load sample students.'), 'warning');
    } finally {
      setSeeding(false);
    }
  };

  const handleConfirmDeleteStudent = async () => {
    if (!deleteTarget || deletingStudent) return;
    setDeletingStudent(true);
    try {
      await deleteStudent(activeBatch.id, deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to delete student.'), 'warning');
    } finally {
      setDeletingStudent(false);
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
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface">
            Students Roster ({students.length})
          </h1>
          <p className="text-[13.5px] text-text-secondary">
            Manage student profiles, CSV/Excel roster imports, and review history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="sr-only"
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-[10px] text-[13px] font-medium"
          >
            <Upload className="w-4 h-4" />
            <span>Import CSV / Excel</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="apple-btn-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Reg. No., name, email, or project..."
            className="w-full rounded-[11px] bg-white/[0.05] border border-white/[0.1] pl-10 pr-3.5 py-2 text-[13.5px] text-on-surface"
          />
        </div>

        <div className="inline-flex max-w-full items-center overflow-x-auto no-scrollbar bg-white/[0.06] border border-white/[0.08] rounded-[10px] p-1 self-start">
          {(['all', 'Registered', 'Pending'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium transition-colors ${
                statusFilter === tab
                  ? 'bg-[#3A3A3C] text-white'
                  : 'text-text-secondary hover:text-on-surface'
              }`}
            >
              {tab === 'all' ? 'All Students' : tab}
            </button>
          ))}
        </div>
      </div>

      {/* Student Cards */}
      {students.length === 0 ? (
        <div className="apple-card rounded-[20px] p-10 text-center flex flex-col items-center gap-3">
          <Users className="w-8 h-8 text-[#0A84FF]" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            No Students in {activeBatch.name}
          </h2>
          <p className="text-[13.5px] text-text-secondary max-w-md">
            Add students manually or import a CSV/Excel roster with Reg. No., Name, and Email columns.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={openCreateModal}
              className="apple-btn-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Add Student</span>
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedSamples()}
              className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium disabled:opacity-50"
            >
              {seeding ? (
                <Loader2 className="w-4 h-4 motion-safe:animate-spin text-[#0A84FF]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#0A84FF]" />
              )}
              <span>{seeding ? 'Loading Samples...' : 'Load Sample Students'}</span>
            </button>
          </div>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="apple-card rounded-[16px] p-8 text-center text-[13.5px] text-text-secondary">
          No students match your current search or filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredStudents.map((student) => {
            const subCount = subCountByStudent.get(student.id) ?? 0;
            const evalCount = submittedEvalCountByStudent.get(student.id) ?? 0;

            return (
              <article
                key={student.id}
                className="apple-card card-flow rounded-[18px] p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="font-mono font-semibold text-[#0A84FF]">
                          {displayRegNo(student.regNo)}
                        </span>
                        <span className="text-white/20">·</span>
                        <span
                          className={`badge-glow inline-flex items-center gap-1 font-medium ${
                            student.registrationStatus === 'Registered'
                              ? 'text-success'
                              : 'text-warning'
                          }`}
                        >
                          {student.registrationStatus === 'Registered' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{student.registrationStatus}</span>
                        </span>
                      </div>
                      <h3 className="text-[17px] font-semibold text-on-surface mt-0.5 truncate">
                        {student.name}
                      </h3>
                      <p className="text-[12px] font-mono text-text-secondary truncate">
                        {student.email}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(student)}
                        title="Edit student (Admin only)"
                        aria-label={`Edit ${student.name}`}
                        className="p-2 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.07]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(student)}
                        title="Delete student"
                        aria-label={`Delete ${student.name}`}
                        className="p-2 rounded-[8px] text-text-secondary hover:text-danger hover:bg-white/[0.07]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/[0.07] text-[12.5px] flex flex-col gap-1">
                    <p className="text-on-surface font-medium truncate">
                      {student.projectTitle || 'Project title pending'}
                    </p>
                    <p className="text-text-secondary truncate">
                      {student.projectDomain || 'Domain unset'}
                      {student.guideName ? ` · Guide: ${student.guideName}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                  <span className="text-[12px] font-mono text-text-secondary tabular-nums">
                    {subCount} reviews · {evalCount} grades
                  </span>
                  <button
                    type="button"
                    onClick={() => setHistoryStudent(student)}
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0A84FF] hover:opacity-80"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Review History</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Student Modal */}
      <AppleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        labelledBy="student-modal-title"
      >
        <form onSubmit={(e) => void handleSaveStudent(e)} className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="student-modal-title" className="text-[19px] font-semibold text-on-surface">
              {editingStudent ? 'Edit Student Profile (Admin Control)' : 'Add Student Profile'}
            </h2>
            <Lock className="w-4 h-4 text-[#0A84FF]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">
                Department Reg. No. *
              </label>
              <input
                type="text"
                required
                value={regNo}
                onChange={(e) => handleRegNoChange(e.target.value)}
                placeholder={`e.g., ${regExample}`}
                maxLength={10}
                autoCapitalize="characters"
                spellCheck={false}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
              />
              <p className="text-[11.5px] text-text-secondary">
                Format <span className="font-mono text-on-surface">{regRule}</span> — year, PDS (PG Data
                Science), 3-digit roll number.
              </p>
              {regYearMismatch && (
                <p className="text-[11.5px] text-warning">
                  This batch's reg. numbers start with {expectedYy}-… — please check the year prefix.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Student Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full official name"
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">
              Official Loyola Email *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={emailExample}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] font-mono text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">Project Title</label>
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Project Domain</label>
              <input
                type="text"
                value={projectDomain}
                onChange={(e) => setProjectDomain(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">
                Project Guide / Staff
              </label>
              <select
                value={guideName || 'None'}
                onChange={(e) => setGuideName(e.target.value)}
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              >
                <option value="None">None</option>
                {activeStaffNames.map((staffName) => (
                  <option key={staffName} value={staffName}>
                    {staffName}
                  </option>
                ))}
                {guideName &&
                  guideName !== 'None' &&
                  !activeStaffNames.includes(guideName) && (
                    <option value={guideName}>{guideName} (Unlisted)</option>
                  )}
              </select>
              <p className="text-[11px] text-text-secondary">
                {activeStaffNames.length === 0
                  ? 'No active staff added yet — assigned to None until staff are added.'
                  : 'Select from active batch staff only.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-on-surface">Registration Status</label>
              <select
                value={registrationStatus}
                onChange={(e) =>
                  setRegistrationStatus(e.target.value as 'Pending' | 'Registered')
                }
                className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
              >
                <option value="Registered">Registered (manual entry / confirmed)</option>
                <option value="Pending">Pending (awaiting QR self-registration)</option>
              </select>
            </div>
            {editingStudent && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-on-surface">Roster Access</label>
                <select
                  value={active ? 'active' : 'inactive'}
                  onChange={(e) => setActive(e.target.value === 'active')}
                  className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Disabled</option>
                </select>
              </div>
            )}
          </div>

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
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>{editingStudent ? 'Save Student' : 'Add Student'}</span>
            </button>
          </div>
        </form>
      </AppleModal>

      {/* Import Preview Modal */}
      <AppleModal
        open={Boolean(importPreview)}
        onClose={() => setImportPreview(null)}
        labelledBy="import-students-title"
        rimVariant="success"
      >
        <div className="flex flex-col gap-4">
          <h2 id="import-students-title" className="text-[19px] font-semibold text-on-surface">
            Confirm Student Roster Import
          </h2>
          <p className="text-[13.5px] text-text-secondary">
            Found <strong className="text-on-surface">{importPreview?.drafts.length ?? 0}</strong> valid students
            {importPreview?.skippedRows
              ? ` (${importPreview.skippedRows} skipped — duplicate, incomplete, or register number not in ${regExample} format)`
              : ''}
            .
          </p>
          <div className="max-h-56 overflow-y-auto apple-surface-inset rounded-[12px] p-3 divide-y divide-white/[0.06] text-[12.5px]">
            {importPreview?.drafts.slice(0, 30).map((d) => (
              <div key={d.email} className="py-2 flex items-center justify-between gap-3">
                <span className="font-mono text-[#0A84FF]">{displayRegNo(d.regNo)}</span>
                <span className="text-on-surface truncate flex-1">{d.name}</span>
                <span className="font-mono text-text-secondary truncate">{d.email}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleConfirmImport()}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold"
            >
              {importing ? 'Importing...' : 'Import Roster'}
            </button>
          </div>
        </div>
      </AppleModal>

      {/* Delete Student Modal */}
      <AppleModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        labelledBy="delete-student-title"
        rimVariant="destructive"
      >
        <div className="flex flex-col gap-4">
          <h2 id="delete-student-title" className="text-[18px] font-semibold text-on-surface">
            Remove {deleteTarget?.name} ({deleteTarget ? displayRegNo(deleteTarget.regNo) : ''})?
          </h2>
          <p className="text-[13.5px] text-text-secondary">
            This permanently deletes this student profile along with their review submissions and faculty evaluation records in {activeBatch.name}.
          </p>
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
              disabled={deletingStudent}
              onClick={() => void handleConfirmDeleteStudent()}
              className="min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold bg-danger text-white inline-flex items-center gap-2 disabled:opacity-50"
            >
              {deletingStudent && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>{deletingStudent ? 'Deleting...' : 'Delete Student'}</span>
            </button>
          </div>
        </div>
      </AppleModal>

      {/* Student Full Review History Modal */}
      <AppleModal
        open={Boolean(historyStudent)}
        onClose={() => setHistoryStudent(null)}
        labelledBy="student-history-title"
        maxWidthClass="max-w-3xl"
      >
        {historyStudent && (
          <div className="flex flex-col gap-5">
            <div className="border-b border-white/[0.08] pb-3">
              <span className="text-[12px] font-mono text-[#0A84FF]">
                {displayRegNo(historyStudent.regNo)} · {historyStudent.email}
              </span>
              <h2 id="student-history-title" className="text-[20px] font-semibold text-on-surface mt-0.5">
                {historyStudent.name} — Review History
              </h2>
              <p className="text-[13px] text-text-secondary mt-0.5">
                {historyStudent.projectTitle || 'No project title set'}
              </p>
              <p className="text-[12px] mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span
                  className={
                    historyStudent.registrationStatus === 'Registered'
                      ? 'text-success font-medium'
                      : 'text-warning font-medium'
                  }
                >
                  {historyStudent.registrationStatus === 'Registered'
                    ? 'QR details completed'
                    : 'Basic details only — QR registration pending'}
                </span>
                {historyStudent.registrationStatus === 'Registered' && (
                  <span className="text-text-secondary">
                    Completed:{' '}
                    {historyStudent.registeredAt
                      ? formatSubmissionTime(historyStudent.registeredAt)
                      : 'date not recorded'}
                  </span>
                )}
                {historyStudent.mobile && (
                  <span className="text-text-secondary">Mobile: {historyStudent.mobile}</span>
                )}
                {historyStudent.guideName && (
                  <span className="text-text-secondary">Guide: {historyStudent.guideName}</span>
                )}
              </p>
            </div>

            {reviews.length === 0 ? (
              <p className="text-[13.5px] text-text-secondary">No reviews created in this batch yet.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {reviews.map((rev) => {
                  const sub = submissions.find(
                    (s) => s.reviewId === rev.id && s.studentId === historyStudent.id
                  );
                  const revEvals = evaluations.filter(
                    (e) =>
                      e.reviewId === rev.id &&
                      e.studentId === historyStudent.id &&
                      e.status === 'Submitted'
                  );
                  const avg =
                    revEvals.length > 0
                      ? revEvals.reduce((sum, ev) => sum + ev.totalMarks, 0) / revEvals.length
                      : null;

                  return (
                    <div
                      key={rev.id}
                      className="apple-surface-inset rounded-[14px] p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[15px] font-semibold text-on-surface">
                          {rev.title}
                        </span>
                        <span className="text-[13px] font-mono text-[#0A84FF] tabular-nums">
                          {avg !== null
                            ? `Avg ${formatScore(avg)} / ${rev.totalMaxMarks}`
                            : 'Not yet graded'}
                        </span>
                      </div>

                      {sub ? (
                        <div className="flex flex-col gap-2 text-[12.5px]">
                          <span className="text-[11.5px] font-medium text-[#0A84FF]">
                            Submitted: {formatSubmissionTime(sub.submittedAt ?? sub.updatedAt)}
                          </span>
                          {rev.formFields
                            .filter((f) => f.type !== 'heading' && f.type !== 'file')
                            .map((f) => (
                              <div key={f.id} className="flex flex-col">
                                <span className="text-text-secondary">
                                  {sub.answerLabels?.[f.id] ?? f.label}
                                </span>
                                <span className="text-on-surface break-words whitespace-pre-wrap">
                                  {String(sub.answers[f.id] ?? '—')}
                                </span>
                              </div>
                            ))}
                          {/* Answers whose question was later edited/removed -
                              still shown gracefully from the submitted snapshot */}
                          {Object.entries(sub.answers ?? {})
                            .filter(([fid]) => !rev.formFields.some((f) => f.id === fid))
                            .map(([fid, val]) => (
                              <div key={fid} className="flex flex-col">
                                <span className="text-text-secondary">
                                  {sub.answerLabels?.[fid] ?? fid}
                                </span>
                                <span className="text-on-surface break-words whitespace-pre-wrap">
                                  {String(val ?? '—')}
                                </span>
                              </div>
                            ))}
                          {sub.uploadedFiles.length > 0 && (
                            <div className="flex flex-wrap gap-3 pt-1">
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
                                  className="inline-flex items-center gap-1.5 max-w-full text-left text-[#0A84FF] hover:underline"
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  <span className="flex flex-col min-w-0">
                                    <span className="truncate">{file.fileName}</span>
                                    <span className="text-[11px] text-text-secondary">
                                      {file.fieldLabel} · {formatFileSize(file.fileSize)}
                                      {file.uploadedAtIso
                                        ? ` · ${formatSubmissionTime(file.uploadedAtIso)}`
                                        : ''}
                                    </span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-[12.5px] text-text-secondary">
                          No student submission recorded for this review.
                        </p>
                      )}

                      {revEvals.length > 0 && (
                        <div className="pt-2 border-t border-white/[0.07] flex flex-col gap-1.5">
                          {revEvals.map((ev) => {
                            const fac = facultyList.find((f) => f.id === ev.facultyId);
                            return (
                              <div
                                key={ev.id}
                                className="flex items-start justify-between gap-3 text-[12px]"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-on-surface">
                                    {fac?.name || ev.facultyName}
                                  </span>
                                  {ev.remarks && (
                                    <p className="text-text-secondary">{ev.remarks}</p>
                                  )}
                                </div>
                                <span className="font-mono text-success shrink-0">
                                  {formatScore(ev.totalMarks)} / {rev.totalMaxMarks}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </AppleModal>
    </div>
  );
}
