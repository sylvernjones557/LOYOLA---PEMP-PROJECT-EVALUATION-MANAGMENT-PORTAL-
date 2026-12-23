import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  GraduationCap,
  Lock,
  Search,
  XCircle,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { formatScore } from '../utils/scoring';
import { displayRegNo, regNoMatches } from '../utils/regNo';
import { downloadStoredDocument } from '../utils/storageClient';
import {
  collectStudentDocuments,
  reviewMeta,
  type StudentDocument,
} from '../utils/carryForward';
import { isGuideStudent } from '../utils/guideStudents';

export function FacultyDashboardView() {
  const {
    activeBatch,
    matchedFaculty,
    students,
    reviews,
    submissions,
    evaluations,
    selectedReviewId,
    setSelectedReviewId,
    setSelectedStudentId,
    navigate,
    showToast,
  } = usePortal();

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pending' | 'submitted_form' | 'graded'>('all');
  const [guideOnly, setGuideOnly] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pemp-staff-guide-only') === '1';
    } catch {
      return false;
    }
  });
  const toggleGuideOnly = () => {
    setGuideOnly((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pemp-staff-guide-only', next ? '1' : '0');
      } catch {
        /* storage unavailable — filter still applies this session */
      }
      return next;
    });
  };

  const selectedReview = useMemo(
    () => reviews.find((r) => r.id === selectedReviewId) ?? reviews[0] ?? null,
    [reviews, selectedReviewId]
  );

  const activeStudents = useMemo(
    () => students.filter((s) => s.active),
    [students]
  );

  // Mirrors the admin Results view: evaluation has started for this review
  // when its gate is ON or any evaluation record exists for it. A student
  // with no submission then counts as Absent and cannot be evaluated.
  const evaluationStarted = useMemo(
    () =>
      selectedReview?.evaluationOpen === true ||
      (selectedReview ? evaluations.some((e) => e.reviewId === selectedReview.id) : false),
    [evaluations, selectedReview]
  );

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

  const submissionsByStudent = useMemo(() => {
    const map = new Map<string, (typeof submissions)[number]>();
    if (!selectedReview) return map;
    for (const sub of submissions) {
      if (sub.reviewId === selectedReview.id) {
        map.set(sub.studentId, sub);
      }
    }
    return map;
  }, [submissions, selectedReview]);

  // Every document each student submitted, across every review of the batch.
  const docsByStudent = useMemo(() => {
    const meta = reviewMeta(reviews);
    const map = new Map<string, StudentDocument[]>();
    for (const student of activeStudents) {
      const docs = collectStudentDocuments(
        submissions,
        student.id,
        meta.titleById,
        meta.orderById
      );
      if (docs.length > 0) map.set(student.id, docs);
    }
    return map;
  }, [submissions, activeStudents, reviews]);

  const stats = useMemo(() => {
    let submittedForms = 0;
    let mySubmitted = 0;
    let myDrafts = 0;
    let totalAwarded = 0;

    for (const st of activeStudents) {
      if (submissionsByStudent.has(st.id)) submittedForms += 1;
      const ev = myEvalsByStudent.get(st.id);
      if (ev) {
        if (ev.status === 'Submitted') {
          mySubmitted += 1;
          totalAwarded += ev.totalMarks;
        } else {
          myDrafts += 1;
        }
      }
    }

    const avg =
      mySubmitted > 0 ? Math.round((totalAwarded / mySubmitted) * 100) / 100 : null;

    return {
      totalStudents: activeStudents.length,
      submittedForms,
      mySubmitted,
      myDrafts,
      remaining: Math.max(0, activeStudents.length - mySubmitted),
      avg,
    };
  }, [activeStudents, myEvalsByStudent, submissionsByStudent]);

  const guideStudents = useMemo(
    () => activeStudents.filter((s) => isGuideStudent(s, matchedFaculty?.name)),
    [activeStudents, matchedFaculty]
  );

  const guideStats = useMemo(() => {
    let submitted = 0;
    let graded = 0;
    let absent = 0;
    for (const st of guideStudents) {
      const hasSub = submissionsByStudent.has(st.id);
      if (hasSub) submitted += 1;
      else if (evaluationStarted) absent += 1;
      if (myEvalsByStudent.get(st.id)?.status === 'Submitted') graded += 1;
    }
    return { total: guideStudents.length, submitted, graded, absent };
  }, [guideStudents, submissionsByStudent, myEvalsByStudent, evaluationStarted]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStudents.filter((st) => {
      if (guideOnly && !isGuideStudent(st, matchedFaculty?.name)) return false;
      const hasSub = submissionsByStudent.has(st.id);
      const ev = myEvalsByStudent.get(st.id);
      const absent = evaluationStarted && !hasSub;
      if (filterMode === 'pending' && (ev?.status === 'Submitted' || absent)) return false;
      if (filterMode === 'submitted_form' && !hasSub) return false;
      if (filterMode === 'graded' && ev?.status !== 'Submitted') return false;
      if (!q) return true;
      return (
        regNoMatches(st.regNo, q) ||
        st.name.toLowerCase().includes(q) ||
        st.projectTitle.toLowerCase().includes(q) ||
        st.projectDomain.toLowerCase().includes(q) ||
        st.guideName.toLowerCase().includes(q)
      );
    });
  }, [activeStudents, evaluationStarted, filterMode, guideOnly, matchedFaculty, myEvalsByStudent, search, submissionsByStudent]);

  const handleDownload = (file: Parameters<typeof downloadStoredDocument>[0]) => {
    void downloadStoredDocument(file).catch((err) =>
      showToast(err instanceof Error ? err.message : 'Unable to download file', 'warning')
    );
  };

  if (!activeBatch) {
    return (
      <div className="staff-console">
        <div className="staff-panel p-8 text-center text-[13px] text-[var(--sc-muted)]">
          Select a batch from the top bar to view students and evaluate marks.
        </div>
      </div>
    );
  }

  const filterTabs = [
    { id: 'all', label: 'All' },
    { id: 'pending', label: 'Needs grading' },
    { id: 'submitted_form', label: 'Form submitted' },
    { id: 'graded', label: 'Graded' },
  ] as const;

  return (
    <div className="staff-console staff-enter flex flex-col gap-5">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--sc-muted)] truncate">
            {activeBatch.name}
            <span className="text-[var(--sc-dim)]"> / </span>
            {matchedFaculty ? `${matchedFaculty.name} · ${matchedFaculty.designation}` : 'Staff Evaluator'}
          </p>
          <h1 className="text-[22px] font-semibold tracking-[-0.01em] mt-1">Student Details</h1>
        </div>

        {reviews.length > 0 && (
          <label className="flex flex-col gap-1.5 sm:min-w-[260px]">
            <span className="staff-label">Review</span>
            <select
              aria-label="Select review"
              value={selectedReview?.id || ''}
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
        )}
      </div>

      {!selectedReview?.evaluationOpen && (
        <div
          role="status"
          className="rounded-[8px] border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2.5 flex items-start gap-2 text-[12.5px] text-amber-300"
        >
          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Evaluation is <strong>OFF</strong> for this review. Student details and documents are viewable; mark entry is locked.
          </span>
        </div>
      )}

      {/* Summary strip */}
      <div className="staff-panel overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07]">
        <div className="bg-[var(--sc-panel)] px-4 py-3.5">
          <span className="staff-label">Students</span>
          <p className="text-[20px] font-semibold font-mono tabular-nums mt-1">{stats.totalStudents}</p>
        </div>
        <div className="bg-[var(--sc-panel)] px-4 py-3.5">
          <span className="staff-label">Forms submitted</span>
          <p className="text-[20px] font-semibold font-mono tabular-nums mt-1">{stats.submittedForms}</p>
        </div>
        <div className="bg-[var(--sc-panel)] px-4 py-3.5">
          <span className="staff-label">Your grades</span>
          <p className="text-[20px] font-semibold font-mono tabular-nums mt-1">
            {stats.mySubmitted}
            <span className="text-[12px] font-normal text-[var(--sc-dim)]"> / {stats.totalStudents}</span>
          </p>
          {stats.myDrafts > 0 && (
            <p className="text-[11.5px] text-amber-300 mt-0.5">{stats.myDrafts} draft saved</p>
          )}
        </div>
        <div className="bg-[var(--sc-panel)] px-4 py-3.5">
          <span className="staff-label">Your average</span>
          <p className="text-[20px] font-semibold font-mono tabular-nums mt-1">
            {stats.avg !== null ? formatScore(stats.avg) : '—'}
            {selectedReview && (
              <span className="text-[12px] font-normal text-[var(--sc-dim)]"> / {selectedReview.totalMaxMarks}</span>
            )}
          </p>
        </div>
      </div>

      {/* My Guide Students summary (staff who are project guides) */}
      {matchedFaculty && guideStats.total > 0 && (
        <div className="staff-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <GraduationCap className="w-4 h-4 text-[#7DBCFF] shrink-0" />
            <p className="text-[12.5px] text-[var(--sc-muted)]">
              <strong className="text-[var(--sc-text)] font-medium">Your guide students:</strong>{' '}
              {guideStats.total} · Submitted: {guideStats.submitted} · Graded by you:{' '}
              {guideStats.graded}
              {guideStats.absent > 0 && (
                <span className="text-red-300"> · Absent: {guideStats.absent}</span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleGuideOnly}
            aria-pressed={guideOnly}
            className={`staff-chip ${
              guideOnly ? 'staff-chip-accent' : 'staff-chip-neutral'
            } min-h-[28px] px-2.5 cursor-pointer`}
          >
            {guideOnly ? 'Showing guide students only' : 'Show only my guide students'}
          </button>
        </div>
      )}

      {/* Student list */}
      {!selectedReview ? (
        <div className="staff-panel p-8 text-center text-[13px] text-[var(--sc-muted)]">
          No reviews created for {activeBatch.name} yet.
        </div>
      ) : (
        <section className="staff-panel">
          <div className="staff-panel-head flex-col sm:flex-row sm:items-center gap-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold truncate">{selectedReview.title}</h2>
              <p className="text-[12px] text-[var(--sc-muted)] mt-0.5">
                {filteredStudents.length} of{' '}
                {guideOnly ? guideStudents.length : activeStudents.length} students
                {guideOnly ? ' (your guide students)' : ''}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <div className="relative sm:w-[240px]">
                <Search className="w-3.5 h-3.5 text-[var(--sc-dim)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search reg. no., name, project…"
                  className="staff-input staff-input-with-icon"
                />
              </div>

              {matchedFaculty && (
                <div
                  className="inline-flex rounded-[8px] border border-white/[0.1] bg-black/30 p-0.5"
                  role="group"
                  aria-label="Student scope"
                >
                  <button
                    type="button"
                    aria-pressed={!guideOnly}
                    onClick={() => guideOnly && toggleGuideOnly()}
                    className={`h-[34px] px-3 rounded-[6px] text-[12px] font-medium whitespace-nowrap transition-colors ${
                      !guideOnly
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[var(--sc-muted)] hover:text-white'
                    }`}
                  >
                    All Students
                  </button>
                  <button
                    type="button"
                    aria-pressed={guideOnly}
                    onClick={() => !guideOnly && toggleGuideOnly()}
                    className={`h-[34px] px-3 rounded-[6px] text-[12px] font-medium whitespace-nowrap transition-colors ${
                      guideOnly
                        ? 'bg-[#0A84FF] text-white'
                        : 'text-[var(--sc-muted)] hover:text-white'
                    }`}
                  >
                    My Guide Students ({guideStudents.length})
                  </button>
                </div>
              )}

              <div className="inline-flex rounded-[8px] border border-white/[0.1] bg-black/30 p-0.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Filter students">
                {filterTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filterMode === tab.id}
                    onClick={() => setFilterMode(tab.id)}
                    className={`h-[34px] px-3 rounded-[6px] text-[12px] font-medium whitespace-nowrap transition-colors ${
                      filterMode === tab.id
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[var(--sc-muted)] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--sc-muted)]">
              {guideOnly && guideStudents.length === 0
                ? 'No students are assigned to you as guide in this batch yet. Guide assignment is set by the admin in the Students roster.'
                : guideOnly
                ? 'No guide students match the current filter.'
                : 'No students match the current filter.'}
            </div>
          ) : (
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
              {filteredStudents.map((student) => {
                const sub = submissionsByStudent.get(student.id);
                const myEval = myEvalsByStudent.get(student.id);
                const studentAbsent = evaluationStarted && !sub;
                const isHalfRegistered = student.registrationStatus === 'Pending';
                const isMyGuideStudent = isGuideStudent(student, matchedFaculty?.name);
                const canEvaluate =
                  selectedReview.evaluationOpen === true &&
                  myEval?.status !== 'Submitted' &&
                  !studentAbsent;
                const docs = docsByStudent.get(student.id) ?? [];

                return (
                  <article
                    key={student.id}
                    className="staff-halo rounded-[8px] border border-white/[0.09] bg-[var(--sc-card)] p-4 flex flex-col gap-3 transition-[border-color,box-shadow] duration-200 hover:border-white/[0.2] hover:shadow-[0_10px_32px_rgba(0,0,0,0.4)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[12px] font-medium text-[var(--sc-muted)]">
                            {displayRegNo(student.regNo)}
                          </span>
                          {myEval?.status === 'Submitted' ? (
                            <span className="staff-chip staff-chip-success">
                              <CheckCircle2 className="w-3 h-3" />
                              Graded
                            </span>
                          ) : myEval ? (
                            <span className="staff-chip staff-chip-warn">
                              <Clock className="w-3 h-3" />
                              Draft
                            </span>
                          ) : studentAbsent ? (
                            <span className="staff-chip staff-chip-danger">
                              <XCircle className="w-3 h-3" />
                              Absent
                            </span>
                          ) : (
                            <span className="staff-chip staff-chip-neutral">Pending</span>
                          )}
                          {isHalfRegistered && (
                            <span className="staff-chip staff-chip-warn">Half Registration</span>
                          )}
                          {isMyGuideStudent && (
                            <span className="staff-chip staff-chip-accent">
                              Your Guide Student
                            </span>
                          )}
                        </div>
                        <h3 className="text-[15px] font-semibold mt-1.5 truncate">{student.name}</h3>
                        <p className="text-[12px] font-mono text-[var(--sc-dim)] truncate">{student.email}</p>
                      </div>

                      {myEval && (
                        <div className="text-right shrink-0">
                          <span className="block text-[17px] font-mono font-semibold tabular-nums">
                            {formatScore(myEval.totalMarks)}
                          </span>
                          <span className="block text-[11px] font-mono text-[var(--sc-dim)]">
                            / {selectedReview.totalMaxMarks}
                          </span>
                        </div>
                      )}
                    </div>

                    <dl className="flex flex-col gap-1 border-t border-white/[0.08] pt-3">
                      <div className="staff-row">
                        <dt>Project</dt>
                        <dd className="truncate">{student.projectTitle || 'Not set'}</dd>
                      </div>
                      <div className="staff-row">
                        <dt>Domain</dt>
                        <dd className="truncate">{student.projectDomain || 'Not set'}</dd>
                      </div>
                      <div className="staff-row">
                        <dt>Guide</dt>
                        <dd className="truncate">{student.guideName || 'None'}</dd>
                      </div>
                    </dl>

                    <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-1.5 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className={sub ? 'text-[var(--sc-text)]' : 'text-[var(--sc-dim)]'}>
                          {sub
                            ? `${sub.uploadedFiles.length} file${sub.uploadedFiles.length === 1 ? '' : 's'} for this review`
                            : 'No submission for this review'}
                        </span>
                        <span className="text-[var(--sc-dim)] shrink-0">
                          {myEval ? myEval.status : studentAbsent ? 'Absent' : 'Not graded'}
                        </span>
                      </div>

                      {sub && sub.uploadedFiles.length > 0 && (
                        <div className="flex flex-col gap-1">
                          {sub.uploadedFiles.map((file) => (
                            <button
                              key={file.storagePath}
                              type="button"
                              onClick={() => handleDownload(file)}
                              title={`Download ${file.fileName}`}
                              className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-black/20 px-2.5 py-2 text-left hover:border-white/[0.2] hover:bg-white/[0.03] transition-colors"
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

                      {docs.length > 0 && (
                        <details className="mt-0.5">
                          <summary className="cursor-pointer select-none list-none min-h-[30px] flex items-center text-[12px] text-[var(--sc-muted)] hover:text-white">
                            All files across reviews ({docs.length})
                          </summary>
                          <div className="flex flex-col gap-1 pt-1">
                            {docs.map((doc) => (
                              <button
                                key={`${doc.reviewId}_${doc.file.storagePath}`}
                                type="button"
                                onClick={() => handleDownload(doc.file)}
                                title={`Download ${doc.file.fileName} (${doc.reviewTitle})`}
                                className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-black/20 px-2.5 py-2 text-left hover:border-white/[0.2] hover:bg-white/[0.03] transition-colors"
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

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(student.id);
                        navigate('faculty-evaluate');
                      }}
                      className={`${canEvaluate ? 'staff-btn staff-btn-primary' : 'staff-btn staff-btn-secondary'} w-full`}
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      <span>{canEvaluate ? 'Evaluate marks' : 'View details'}</span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
