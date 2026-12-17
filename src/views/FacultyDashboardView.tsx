import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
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

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStudents.filter((st) => {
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
  }, [activeStudents, evaluationStarted, filterMode, myEvalsByStudent, search, submissionsByStudent]);

  const handleDownload = (file: Parameters<typeof downloadStoredDocument>[0]) => {
    void downloadStoredDocument(file).catch((err) =>
      showToast(err instanceof Error ? err.message : 'Unable to download file', 'warning')
    );
  };

  if (!activeBatch) {
    return (
      <div className="apple-card rounded-[20px] p-8 text-center">
        <p className="text-[14px] text-text-secondary">
          Select an academic batch from the top bar to inspect students and evaluate marks.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <span className="text-[12.5px] font-medium text-[#0A84FF] block truncate">
            {matchedFaculty ? `${matchedFaculty.name} · ${matchedFaculty.designation}` : 'Staff Evaluator'}
          </span>
          <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5 truncate">
            {activeBatch.name} · Students
          </h1>
          <p className="text-[13px] sm:text-[13.5px] text-text-secondary mt-0.5">
            Review student submissions, download files, and enter marks.
          </p>
        </div>

        {reviews.length > 0 && (
          <select
            aria-label="Select review"
            value={selectedReview?.id || ''}
            onChange={(e) => setSelectedReviewId(e.target.value)}
            className="w-full sm:w-auto rounded-[11px] bg-black/50 border border-white/[0.12] px-3.5 py-2.5 text-[13.5px] text-on-surface min-h-[44px]"
          >
            {reviews.map((rev) => (
              <option key={rev.id} value={rev.id}>
                {rev.title} ({rev.totalMaxMarks} marks)
              </option>
            ))}
          </select>
        )}
      </div>

      {!selectedReview?.evaluationOpen && (
        <div
          role="status"
          className="rounded-[14px] bg-warning/10 border border-warning/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-warning"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Evaluation is <strong>OFF</strong> for this review. You can inspect student details and documents; mark entry is locked.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="apple-card rounded-[16px] p-3.5 sm:p-5">
          <span className="text-[11.5px] sm:text-[12px] text-text-secondary">Students</span>
          <p className="text-[24px] sm:text-[28px] font-semibold font-mono tabular-nums text-on-surface mt-1">
            {stats.totalStudents}
          </p>
        </div>
        <div className="apple-card rounded-[16px] p-3.5 sm:p-5">
          <span className="text-[11.5px] sm:text-[12px] text-text-secondary">Forms Submitted</span>
          <p className="text-[24px] sm:text-[28px] font-semibold font-mono tabular-nums text-on-surface mt-1">
            {stats.submittedForms}
          </p>
        </div>
        <div className="apple-card rounded-[16px] p-3.5 sm:p-5">
          <span className="text-[11.5px] sm:text-[12px] text-text-secondary">Your Grades</span>
          <p className="text-[24px] sm:text-[28px] font-semibold font-mono tabular-nums text-success mt-1">
            {stats.mySubmitted}
          </p>
          {stats.myDrafts > 0 && (
            <span className="text-[11px] text-warning">{stats.myDrafts} draft</span>
          )}
        </div>
        <div className="apple-card rounded-[16px] p-3.5 sm:p-5">
          <span className="text-[11.5px] sm:text-[12px] text-text-secondary">Your Average</span>
          <p className="text-[24px] sm:text-[28px] font-semibold font-mono tabular-nums text-[#0A84FF] mt-1">
            {stats.avg !== null ? formatScore(stats.avg) : '—'}
          </p>
          {selectedReview && (
            <span className="text-[11px] text-text-secondary font-mono">
              out of {selectedReview.totalMaxMarks}
            </span>
          )}
        </div>
      </div>

      {/* Student Card Grid */}
      {!selectedReview ? (
        <div className="apple-card rounded-[20px] p-8 text-center text-[14px] text-text-secondary">
          No reviews created for {activeBatch.name} yet.
        </div>
      ) : (
        <section className="apple-card rounded-[20px] p-3.5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 lg:max-w-md">
              <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Reg. No., name, project, or guide..."
                className="w-full min-h-[44px] rounded-[11px] bg-black/45 border border-white/[0.12] pl-9 pr-3.5 py-2 text-[14px] text-on-surface"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pending', label: 'Needs Grading' },
                  { id: 'submitted_form', label: 'Form Submitted' },
                  { id: 'graded', label: 'Graded' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`min-h-[40px] px-3.5 rounded-[10px] text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    filterMode === tab.id
                      ? 'bg-[#0A84FF] text-white'
                      : 'bg-white/[0.05] text-text-secondary hover:text-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="apple-surface-inset rounded-[14px] p-6 text-center text-[13.5px] text-text-secondary">
              No students match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-3.5 sm:gap-4">
              {filteredStudents.map((student) => {
                const sub = submissionsByStudent.get(student.id);
                const myEval = myEvalsByStudent.get(student.id);
                const studentAbsent = evaluationStarted && !sub;
                const isHalfRegistered = student.registrationStatus === 'Pending';
                const canEvaluate =
                  selectedReview?.evaluationOpen === true &&
                  myEval?.status !== 'Submitted' &&
                  !studentAbsent;

                return (
                  <article
                    key={student.id}
                    className="apple-surface-inset rounded-[16px] p-4 flex flex-col justify-between gap-3.5"
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap text-[12px]">
                            <span className="font-mono font-semibold text-[#0A84FF]">
                              {displayRegNo(student.regNo)}
                            </span>
                            <span className="text-white/20">·</span>
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                myEval?.status === 'Submitted'
                                  ? 'text-success'
                                  : myEval
                                  ? 'text-warning'
                                  : studentAbsent
                                  ? 'text-danger'
                                  : 'text-text-secondary'
                              }`}
                            >
                              {myEval?.status === 'Submitted' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : studentAbsent ? (
                                <XCircle className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              <span>
                                {myEval?.status === 'Submitted'
                                  ? 'Graded'
                                  : myEval
                                  ? 'Draft'
                                  : studentAbsent
                                  ? 'Absent'
                                  : 'Pending'}
                              </span>
                            </span>
                            {isHalfRegistered && (
                              <span className="inline-flex items-center rounded-full bg-warning/15 border border-warning/35 px-2 py-0.5 text-[10.5px] font-semibold text-warning">
                                Half Registration
                              </span>
                            )}
                          </div>
                          <h3 className="text-[16.5px] font-semibold text-on-surface mt-0.5 truncate">
                            {student.name}
                          </h3>
                          <p className="text-[12px] font-mono text-text-secondary truncate">
                            {student.email}
                          </p>
                        </div>

                        {myEval && (
                          <div className="text-right shrink-0">
                            <span className="block text-[18px] font-mono font-semibold tabular-nums text-[#0A84FF]">
                              {formatScore(myEval.totalMarks)}
                            </span>
                            <span className="block text-[10.5px] font-mono text-text-secondary">
                              / {selectedReview.totalMaxMarks}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-white/[0.07] text-[12.5px] flex flex-col gap-0.5">
                        <p className="text-on-surface font-medium truncate">
                          {student.projectTitle || 'Project title pending'}
                        </p>
                        <p className="text-text-secondary truncate">
                          {student.projectDomain || 'Domain unset'}
                          {student.guideName ? ` · Guide: ${student.guideName}` : ''}
                        </p>
                        {student.mobile && (
                          <p className="text-text-secondary font-mono truncate">{student.mobile}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-white/[0.07] flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              sub ? 'text-success' : 'text-text-secondary'
                            }`}
                          >
                            <FileText className="w-3 h-3 shrink-0" />
                            <span>
                              {sub
                                ? `${sub.uploadedFiles.length} file${sub.uploadedFiles.length === 1 ? '' : 's'}`
                                : 'No submission'}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 ${
                              studentAbsent ? 'text-danger font-semibold' : 'text-text-secondary'
                            }`}
                          >
                            {myEval ? myEval.status : studentAbsent ? 'Absent' : 'Awaiting grade'}
                          </span>
                        </div>

                        {sub && sub.uploadedFiles.length > 0 && (
                          <div className="flex flex-col gap-1.5">
                            {sub.uploadedFiles.map((file) => (
                              <button
                                key={file.storagePath}
                                type="button"
                                onClick={() => handleDownload(file)}
                                title={`Download ${file.fileName}`}
                                className="min-h-[44px] inline-flex items-center justify-between gap-2 rounded-[10px] border border-white/[0.1] bg-black/30 px-3 py-2 text-left hover:border-[#0A84FF]/50 hover:bg-[#0A84FF]/10 transition-colors"
                              >
                                <span className="min-w-0 inline-flex items-center gap-2">
                                  <FileText className="w-4 h-4 text-[#0A84FF] shrink-0" />
                                  <span className="min-w-0">
                                    <span className="block truncate text-[12.5px] text-on-surface">
                                      {file.fileName}
                                    </span>
                                    <span className="block truncate text-[10.5px] text-text-secondary">
                                      {file.fieldLabel}
                                    </span>
                                  </span>
                                </span>
                                <Download className="w-4 h-4 text-[#0A84FF] shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}

                        {(() => {
                          const docs = docsByStudent.get(student.id) ?? [];
                          if (docs.length === 0) return null;
                          return (
                            <details className="rounded-[10px] border border-white/[0.1] bg-black/25 open:bg-black/35">
                              <summary className="cursor-pointer select-none list-none min-h-[40px] flex items-center px-3 text-[12px] font-medium text-text-secondary hover:text-on-surface">
                                All review files ({docs.length})
                              </summary>
                              <div className="flex flex-col gap-1.5 px-2 pb-2">
                                {docs.map((doc) => (
                                  <button
                                    key={`${doc.reviewId}_${doc.file.storagePath}`}
                                    type="button"
                                    onClick={() => handleDownload(doc.file)}
                                    title={`Download ${doc.file.fileName} (${doc.reviewTitle})`}
                                    className="min-h-[42px] inline-flex items-center justify-between gap-2 rounded-[9px] border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-left hover:border-[#0A84FF]/50 hover:bg-[#0A84FF]/10 transition-colors"
                                  >
                                    <span className="min-w-0 inline-flex items-center gap-1.5">
                                      <FileText className="w-3.5 h-3.5 text-[#0A84FF] shrink-0" />
                                      <span className="min-w-0">
                                        <span className="block truncate text-[12px] text-on-surface">
                                          {doc.file.fileName}
                                        </span>
                                        <span className="block truncate text-[10.5px] text-text-secondary">
                                          {doc.reviewTitle} · {doc.file.fieldLabel}
                                        </span>
                                      </span>
                                    </span>
                                    <Download className="w-3.5 h-3.5 text-[#0A84FF] shrink-0" />
                                  </button>
                                ))}
                              </div>
                            </details>
                          );
                        })()}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(student.id);
                        navigate('faculty-evaluate');
                      }}
                      className={`${
                        canEvaluate ? 'apple-btn-primary' : 'apple-btn-secondary'
                      } w-full min-h-[44px] px-4 rounded-[11px] text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5`}
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      <span>{canEvaluate ? 'Evaluate Marks' : 'View Details'}</span>
                      <ArrowRight className="w-4 h-4" />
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
