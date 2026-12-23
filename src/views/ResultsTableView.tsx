import { FormEvent, useMemo, useState } from 'react';
import {
  Calculator,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  Table2,
  Users,
  X,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';
import { FacultyEvaluation, FacultySlotId, Student } from '../types/portal';
import { collectStudentDocuments, reviewMeta } from '../utils/carryForward';
import { displayRegNo, regNoMatches } from '../utils/regNo';
import {
  buildCumulativeResultRows,
  buildStudentResultRows,
  formatScore,
  getAttendanceStatus,
} from '../utils/scoring';
import { downloadStoredDocument } from '../utils/storageClient';

export function ResultsTableView() {
  const {
    activeBatch,
    students,
    reviews,
    submissions,
    evaluations,
    facultyList,
    selectedReviewId,
    setSelectedReviewId,
    reopenEvaluation,
    logExportAudit,
    navigate,
    showToast,
  } = usePortal();

  const [viewMode, setViewMode] = useState<'single' | 'cumulative'>('single');
  const [search, setSearch] = useState('');
  const [submissionFilter, setSubmissionFilter] = useState<
    'all' | 'submitted' | 'pending' | 'absent'
  >('all');
  const [gradingFilter, setGradingFilter] = useState<
    'all' | 'fully_graded' | 'partially_graded' | 'ungraded'
  >('all');
  const [facultyFilter, setFacultyFilter] = useState<'all' | FacultySlotId>('all');
  const [minAvg, setMinAvg] = useState('');
  const [maxAvg, setMaxAvg] = useState('');
  const [roundTotalInput, setRoundTotalInput] = useState('');

  // Submitted Docs modal state
  const [docsModalStudent, setDocsModalStudent] = useState<Student | null>(null);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);

  // Reopen confirmation modal
  const [reopenTarget, setReopenTarget] = useState<{
    evalRecord: FacultyEvaluation;
    studentName: string;
  } | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [exportingType, setExportingType] = useState<'excel' | 'pdf' | null>(null);

  const sortedReviews = useMemo(
    () => reviews.slice().sort((a, b) => a.order - b.order),
    [reviews]
  );

  const selectedReview = useMemo(
    () => sortedReviews.find((r) => r.id === selectedReviewId) ?? sortedReviews[0] ?? null,
    [sortedReviews, selectedReviewId]
  );

  const activeStudents = useMemo(
    () => students.filter((s) => s.active),
    [students]
  );

  const activeFaculty = useMemo(
    () =>
      facultyList
        .filter((f) => f.active)
        .slice()
        .sort((a, b) => a.id.localeCompare(b.id)),
    [facultyList]
  );

  const cumulativeMaxTotal = useMemo(
    () => sortedReviews.reduce((sum, r) => sum + (r.totalMaxMarks || 0), 0),
    [sortedReviews]
  );

  const baseMaxMarks =
    viewMode === 'cumulative' ? cumulativeMaxTotal : (selectedReview?.totalMaxMarks ?? 0);

  // Admin-chosen round total used to convert each student's average or cumulative total.
  const roundTotal = useMemo(() => {
    const n = Number(roundTotalInput);
    if (Number.isFinite(n) && n > 0) return n;
    return baseMaxMarks;
  }, [roundTotalInput, baseMaxMarks]);

  const allRows = useMemo(() => {
    if (!selectedReview) return [];
    return buildStudentResultRows({
      students: activeStudents,
      review: selectedReview,
      submissions,
      evaluations,
    });
  }, [activeStudents, evaluations, selectedReview, submissions]);

  const allCumulativeRows = useMemo(() => {
    if (sortedReviews.length === 0) return [];
    return buildCumulativeResultRows({
      students: activeStudents,
      reviews: sortedReviews,
      submissions,
      evaluations,
    });
  }, [activeStudents, evaluations, sortedReviews, submissions]);

  const reviewMetaMap = useMemo(() => reviewMeta(sortedReviews), [sortedReviews]);

  const modalDocs = useMemo(() => {
    if (!docsModalStudent) return [];
    const docs = collectStudentDocuments(
      submissions,
      docsModalStudent.id,
      reviewMetaMap.titleById,
      reviewMetaMap.orderById
    );
    if (viewMode === 'single' && selectedReview) {
      return docs.slice().sort((a, b) => {
        const aSelected = a.reviewId === selectedReview.id ? 0 : 1;
        const bSelected = b.reviewId === selectedReview.id ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        return a.reviewOrder - b.reviewOrder;
      });
    }
    return docs;
  }, [docsModalStudent, reviewMetaMap, selectedReview, submissions, viewMode]);

  // Per-staff totals for Single Review mode
  const staffSummary = useMemo(() => {
    if (!selectedReview) return null;
    const questions = selectedReview.markingScheme.length;
    const rows = activeFaculty.map((fac) => {
      let graded = 0;
      let total = 0;
      for (const row of allRows) {
        const ev = row.evaluationsByFaculty[fac.id];
        if (ev?.status === 'Submitted') {
          graded += 1;
          total += ev.totalMarks;
        }
      }
      return {
        fac,
        graded,
        total: Math.round(total * 100) / 100,
        avg: graded > 0 ? Math.round((total / graded) * 100) / 100 : null,
      };
    });
    const combinedTotal =
      Math.round(rows.reduce((sum, r) => sum + r.total, 0) * 100) / 100;
    const gradedTotal = rows.reduce((sum, r) => sum + r.graded, 0);
    const combinedAvg =
      gradedTotal > 0
        ? Math.round((combinedTotal / gradedTotal) * 100) / 100
        : null;
    return { questions, rows, combinedTotal, gradedTotal, combinedAvg };
  }, [activeFaculty, allRows, selectedReview]);

  // Evaluation has "started" for attendance purposes when the admin turned
  // the batch evaluation gate ON, or any evaluation record exists for the
  // selected review. Students with no submission then read as Absent.
  const evaluationStarted = useMemo(
    () =>
      selectedReview?.evaluationOpen === true ||
      (selectedReview ? evaluations.some((e) => e.reviewId === selectedReview.id) : false),
    [evaluations, selectedReview]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minScore = minAvg.trim() !== '' ? Number(minAvg) : null;
    const maxScore = maxAvg.trim() !== '' ? Number(maxAvg) : null;
    const totalActiveFac = activeFaculty.length;

    return allRows.filter((row) => {
      const attendance = getAttendanceStatus(Boolean(row.submission), evaluationStarted);
      if (submissionFilter === 'submitted' && attendance !== 'Present') return false;
      if (submissionFilter === 'absent' && attendance !== 'Absent') return false;
      if (submissionFilter === 'pending' && attendance !== 'Pending') return false;

      if (gradingFilter === 'fully_graded') {
        if (totalActiveFac === 0 || row.submittedCount < totalActiveFac) return false;
      } else if (gradingFilter === 'partially_graded') {
        if (row.submittedCount === 0 || (totalActiveFac > 0 && row.submittedCount >= totalActiveFac)) {
          return false;
        }
      } else if (gradingFilter === 'ungraded') {
        if (row.submittedCount > 0) return false;
      }

      if (facultyFilter !== 'all') {
        const ev = row.evaluationsByFaculty[facultyFilter];
        if (!ev || ev.status !== 'Submitted') return false;
      }

      if (minScore !== null && Number.isFinite(minScore)) {
        const scaled =
          row.averageScore !== null && selectedReview && selectedReview.totalMaxMarks > 0
            ? Math.round((row.averageScore / selectedReview.totalMaxMarks) * roundTotal * 10) / 10
            : null;
        if (scaled === null || scaled < minScore) return false;
      }

      if (maxScore !== null && Number.isFinite(maxScore)) {
        const scaled =
          row.averageScore !== null && selectedReview && selectedReview.totalMaxMarks > 0
            ? Math.round((row.averageScore / selectedReview.totalMaxMarks) * roundTotal * 10) / 10
            : null;
        if (scaled === null || scaled > maxScore) return false;
      }

      if (q) {
        const hit =
          regNoMatches(row.student.regNo, q) ||
          row.student.name.toLowerCase().includes(q) ||
          row.student.projectTitle.toLowerCase().includes(q) ||
          row.student.projectDomain.toLowerCase().includes(q);
        if (!hit) return false;
      }

      return true;
    });
  }, [
    activeFaculty.length,
    allRows,
    evaluationStarted,
    facultyFilter,
    gradingFilter,
    maxAvg,
    minAvg,
    roundTotal,
    search,
    selectedReview,
    submissionFilter,
  ]);

  const filteredCumulativeRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minScore = minAvg.trim() !== '' ? Number(minAvg) : null;
    const maxScore = maxAvg.trim() !== '' ? Number(maxAvg) : null;

    return allCumulativeRows.filter((row) => {
      if (submissionFilter === 'submitted' && row.submittedReviewsCount === 0) return false;
      if (submissionFilter === 'pending' && row.submittedReviewsCount > 0) return false;

      if (gradingFilter === 'fully_graded') {
        if (row.totalReviewsCount === 0 || row.gradedReviewsCount < row.totalReviewsCount) {
          return false;
        }
      } else if (gradingFilter === 'partially_graded') {
        if (row.gradedReviewsCount === 0 || row.gradedReviewsCount >= row.totalReviewsCount) {
          return false;
        }
      } else if (gradingFilter === 'ungraded') {
        if (row.gradedReviewsCount > 0) return false;
      }

      if (facultyFilter !== 'all' && !row.anyEvaluatedByFaculty[facultyFilter]) {
        return false;
      }

      if (minScore !== null && Number.isFinite(minScore)) {
        const scaled =
          row.rawCumulativeTotal !== null && row.totalMaxMarks > 0
            ? Math.round((row.rawCumulativeTotal / row.totalMaxMarks) * roundTotal * 10) / 10
            : null;
        if (scaled === null || scaled < minScore) return false;
      }

      if (maxScore !== null && Number.isFinite(maxScore)) {
        const scaled =
          row.rawCumulativeTotal !== null && row.totalMaxMarks > 0
            ? Math.round((row.rawCumulativeTotal / row.totalMaxMarks) * roundTotal * 10) / 10
            : null;
        if (scaled === null || scaled > maxScore) return false;
      }

      if (q) {
        const hit =
          regNoMatches(row.student.regNo, q) ||
          row.student.name.toLowerCase().includes(q) ||
          row.student.projectTitle.toLowerCase().includes(q) ||
          row.student.projectDomain.toLowerCase().includes(q);
        if (!hit) return false;
      }

      return true;
    });
  }, [
    allCumulativeRows,
    facultyFilter,
    gradingFilter,
    maxAvg,
    minAvg,
    roundTotal,
    search,
    submissionFilter,
  ]);

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (search.trim()) parts.push(`Query="${search.trim()}"`);
    if (submissionFilter !== 'all') parts.push(`Form=${submissionFilter}`);
    if (gradingFilter !== 'all') parts.push(`Grading=${gradingFilter}`);
    if (facultyFilter !== 'all') {
      const facName = activeFaculty.find((f) => f.id === facultyFilter)?.name ?? facultyFilter;
      parts.push(`Faculty=${facName}`);
    }
    if (minAvg.trim()) parts.push(`Min=${minAvg}`);
    if (maxAvg.trim()) parts.push(`Max=${maxAvg}`);
    return parts.join(', ');
  }, [activeFaculty, facultyFilter, gradingFilter, maxAvg, minAvg, search, submissionFilter]);

  if (!activeBatch) return null;

  const activeFilteredCount =
    viewMode === 'cumulative' ? filteredCumulativeRows.length : filteredRows.length;
  const activeTotalCount =
    viewMode === 'cumulative' ? allCumulativeRows.length : allRows.length;

  const clearFilters = () => {
    setSearch('');
    setSubmissionFilter('all');
    setGradingFilter('all');
    setFacultyFilter('all');
    setMinAvg('');
    setMaxAvg('');
  };

  const handleDownloadDoc = async (storagePath: string, fileName: string, docItem: Parameters<typeof downloadStoredDocument>[0]) => {
    setDownloadingPath(storagePath);
    try {
      await downloadStoredDocument(docItem);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : `Unable to download ${fileName}`,
        'warning'
      );
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleExportExcel = async () => {
    if (exportingType) return;
    setExportingType('excel');
    try {
      const { exportCumulativeResultsExcel, exportFilteredResultsExcel } = await import(
        '../utils/reportExports'
      );
      if (viewMode === 'cumulative') {
        if (sortedReviews.length === 0 || filteredCumulativeRows.length === 0) return;
        exportCumulativeResultsExcel({
          batch: activeBatch,
          reviews: sortedReviews,
          rows: filteredCumulativeRows,
          roundTotal,
          filterSummary: filterSummaryText,
        });
        await logExportAudit(
          activeBatch.id,
          `Excel export · Cumulative (${sortedReviews.length} reviews) · ${filteredCumulativeRows.length} rows`
        );
        showToast(`Exported ${filteredCumulativeRows.length} cumulative rows to Excel`, 'success');
        return;
      }

      if (!selectedReview || filteredRows.length === 0) return;
      exportFilteredResultsExcel({
        batch: activeBatch,
        review: selectedReview,
        rows: filteredRows,
        facultyList: activeFaculty,
        roundTotal,
        filterSummary: filterSummaryText,
      });
      await logExportAudit(
        activeBatch.id,
        `Excel export · ${selectedReview.title} · ${filteredRows.length} rows`
      );
      showToast(`Exported ${filteredRows.length} rows to Excel`, 'success');
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to export Excel report.'), 'warning');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportPdf = async () => {
    if (exportingType) return;
    setExportingType('pdf');
    try {
      const { exportCumulativeResultsPdf, exportFilteredResultsPdf } = await import(
        '../utils/reportExports'
      );
      if (viewMode === 'cumulative') {
        if (sortedReviews.length === 0 || filteredCumulativeRows.length === 0) return;
        exportCumulativeResultsPdf({
          batch: activeBatch,
          reviews: sortedReviews,
          rows: filteredCumulativeRows,
          roundTotal,
          filterSummary: filterSummaryText,
        });
        await logExportAudit(
          activeBatch.id,
          `PDF export · Cumulative (${sortedReviews.length} reviews) · ${filteredCumulativeRows.length} rows`
        );
        showToast(`Exported ${filteredCumulativeRows.length} cumulative rows to PDF`, 'success');
        return;
      }

      if (!selectedReview || filteredRows.length === 0) return;
      exportFilteredResultsPdf({
        batch: activeBatch,
        review: selectedReview,
        rows: filteredRows,
        facultyList: activeFaculty,
        roundTotal,
        filterSummary: filterSummaryText,
      });
      await logExportAudit(
        activeBatch.id,
        `PDF export · ${selectedReview.title} · ${filteredRows.length} rows`
      );
      showToast(`Exported ${filteredRows.length} rows to PDF`, 'success');
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to export PDF report.'), 'warning');
    } finally {
      setExportingType(null);
    }
  };

  const handleConfirmReopen = async (e: FormEvent) => {
    e.preventDefault();
    if (!reopenTarget || reopening) return;
    setReopening(true);
    try {
      await reopenEvaluation(
        activeBatch.id,
        reopenTarget.evalRecord.id,
        reopenReason.trim() || `Reopened ${reopenTarget.studentName} evaluation for revision`
      );
      setReopenTarget(null);
      setReopenReason('');
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to reopen evaluation.'), 'warning');
    } finally {
      setReopening(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Exports */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <AnimatedBackButton
            label={`Back to ${activeBatch.name}`}
            compactLabel="Back"
            onClick={() => navigate('batch-overview')}
            className="mb-2 min-h-[36px] px-3 text-[12.5px]"
          />
          <span className="block text-[12.5px] font-medium text-[#0A84FF]">
            {activeBatch.name} · Multi-Faculty Marks &amp; Submissions
          </span>
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5">
            Evaluation Results Sheet
          </h1>
          <p className="text-[13.5px] text-text-secondary">
            Filter records, inspect submitted files, and export matching rows to Excel or PDF.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
          {sortedReviews.length > 0 && (
            <div
              className="col-span-2 sm:col-span-1 inline-flex max-w-full overflow-x-auto rounded-[10px] bg-black/50 border border-white/[0.12] p-1"
              role="tablist"
              aria-label="Results view mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'single'}
                onClick={() => setViewMode('single')}
                className={`min-h-[32px] px-3 rounded-[8px] text-[12.5px] font-semibold transition-colors ${
                  viewMode === 'single'
                    ? 'bg-[#0A84FF] text-white'
                    : 'text-text-secondary hover:text-on-surface'
                }`}
              >
                Single Review
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'cumulative'}
                onClick={() => setViewMode('cumulative')}
                className={`min-h-[32px] px-3 rounded-[8px] text-[12.5px] font-semibold transition-colors ${
                  viewMode === 'cumulative'
                    ? 'bg-[#0A84FF] text-white'
                    : 'text-text-secondary hover:text-on-surface'
                }`}
              >
                Cumulative (All Reviews)
              </button>
            </div>
          )}

          {viewMode === 'single' && sortedReviews.length > 0 && (
            <select
              value={selectedReview?.id || ''}
              onChange={(e) => setSelectedReviewId(e.target.value)}
              className="col-span-2 sm:col-span-1 w-full sm:w-auto min-w-0 max-w-full rounded-[10px] bg-black/50 border border-white/[0.12] px-3.5 py-2 text-[13.5px] text-on-surface min-h-[40px]"
            >
              {sortedReviews.map((rev) => (
                <option key={rev.id} value={rev.id}>
                  {rev.title} ({rev.totalMaxMarks}m)
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={activeFilteredCount === 0}
            onClick={() => window.print()}
            className="w-full sm:w-auto justify-center apple-btn-secondary min-h-[40px] px-2.5 sm:px-3.5 rounded-[10px] text-[12px] sm:text-[13px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
            title="Print cleanly on A4 Landscape"
          >
            <Printer className="w-4 h-4 text-[#0A84FF]" />
            <span>Print A4</span>
          </button>

          <button
            type="button"
            disabled={activeFilteredCount === 0 || exportingType !== null}
            onClick={() => void handleExportExcel()}
            className="w-full sm:w-auto justify-center apple-btn-secondary min-h-[40px] px-2.5 sm:px-3.5 rounded-[10px] text-[12px] sm:text-[13px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            {exportingType === 'excel' ? (
              <Loader2 className="w-4 h-4 motion-safe:animate-spin text-success" />
            ) : (
              <FileSpreadsheet className="w-4 h-4 text-success" />
            )}
            <span>{exportingType === 'excel' ? 'Exporting...' : 'Export Excel'}</span>
          </button>

          <button
            type="button"
            disabled={activeFilteredCount === 0 || exportingType !== null}
            onClick={() => void handleExportPdf()}
            className="w-full sm:w-auto justify-center apple-btn-primary min-h-[40px] px-2.5 sm:px-3.5 rounded-[10px] text-[12px] sm:text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            {exportingType === 'pdf' ? (
              <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{exportingType === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Institutional Header visible only in A4 Print */}
      {selectedReview && (
        <div className="hidden print:block border-b-2 border-slate-800 pb-2 mb-1 text-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[8.5pt] font-bold uppercase tracking-wider text-slate-600">
                Loyola College (Autonomous), Chennai · Department of Data Science
              </p>
              <h2 className="text-[13pt] font-bold text-slate-950">
                {viewMode === 'cumulative'
                  ? 'Cumulative Evaluation Results Sheet (All Reviews)'
                  : `${selectedReview.title} — Evaluation Results Sheet`}
              </h2>
            </div>
            <div className="text-right text-[8.5pt] text-slate-700">
              <p className="font-semibold">
                {activeBatch.name} ({activeBatch.program})
              </p>
              <p>
                Max: {formatScore(baseMaxMarks)} · Final Scale: /{formatScore(roundTotal)} · Rows:{' '}
                {activeFilteredCount}
              </p>
            </div>
          </div>
          {filterSummaryText && (
            <p className="text-[8pt] text-slate-600 mt-1">
              Applied Filters: {filterSummaryText}
            </p>
          )}
        </div>
      )}

      {!selectedReview ? (
        <div className="apple-card rounded-[20px] p-10 text-center flex flex-col items-center gap-3">
          <Table2 className="w-8 h-8 text-[#0A84FF]" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            No Reviews Created Yet
          </h2>
          <p className="text-[13.5px] text-text-secondary max-w-md">
            Create at least one review in Reviews &amp; Forms to populate the results sheet.
          </p>
        </div>
      ) : (
        <>
          {/* Filter Controls */}
          <section className="apple-card rounded-[18px] p-4 sm:p-5 flex flex-col gap-3.5 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                <Filter className="w-4 h-4 text-[#0A84FF]" />
                <span>Filters</span>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 min-w-0">
                <span className="text-[11.5px] sm:text-[12px] font-mono tabular-nums text-text-secondary">
                  Showing {activeFilteredCount} of {activeTotalCount} students
                </span>
                {filterSummaryText && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex items-center gap-1 text-[12px] text-[#0A84FF] hover:opacity-80"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2 relative">
                <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Reg. No., Name, or Project..."
                  className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] pl-9 pr-3 py-2 text-[13px] text-on-surface"
                />
              </div>

              <select
                value={submissionFilter}
                onChange={(e) =>
                  setSubmissionFilter(
                    e.target.value as 'all' | 'submitted' | 'pending' | 'absent'
                  )
                }
                className="rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-on-surface"
              >
                <option value="all">All Submissions</option>
                <option value="submitted">Present (Submitted)</option>
                <option value="absent">Absent</option>
                <option value="pending">Pending</option>
              </select>

              <select
                value={gradingFilter}
                onChange={(e) =>
                  setGradingFilter(
                    e.target.value as 'all' | 'fully_graded' | 'partially_graded' | 'ungraded'
                  )
                }
                className="rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-on-surface"
              >
                <option value="all">All Grading States</option>
                <option value="fully_graded">Fully Graded</option>
                <option value="partially_graded">Partially Graded</option>
                <option value="ungraded">Ungraded</option>
              </select>

              <select
                value={facultyFilter}
                onChange={(e) =>
                  setFacultyFilter(e.target.value as 'all' | FacultySlotId)
                }
                className="rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] text-on-surface"
              >
                <option value="all">Any Faculty</option>
                {activeFaculty.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    Graded by {fac.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={roundTotal || baseMaxMarks}
                  step={0.5}
                  value={minAvg}
                  onChange={(e) => setMinAvg(e.target.value)}
                  placeholder="Min Final"
                  aria-label="Minimum final score"
                  className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-2.5 py-2 text-[13px] font-mono tabular-nums text-on-surface"
                />
                <span className="text-text-secondary text-[12px]">–</span>
                <input
                  type="number"
                  min={0}
                  max={roundTotal || baseMaxMarks}
                  step={0.5}
                  value={maxAvg}
                  onChange={(e) => setMaxAvg(e.target.value)}
                  placeholder="Max Final"
                  aria-label="Maximum final score"
                  className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-2.5 py-2 text-[13px] font-mono tabular-nums text-on-surface"
                />
              </div>
            </div>
          </section>

          {viewMode === 'single' ? (
            <>
              {/* Per-Staff Marks Summary + Combined Totals */}
              {staffSummary && (
                <section className="apple-card rounded-[18px] p-4 sm:p-5 flex flex-col gap-4 no-print">
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <Users className="w-4 h-4 text-[#0A84FF] mt-0.5 shrink-0" />
                      <div>
                        <h2 className="text-[15px] font-semibold text-on-surface">
                          Per-Staff Marks Summary
                        </h2>
                        <p className="text-[12.5px] text-text-secondary">
                          {staffSummary.questions}-criterion rubric · {selectedReview.title}
                        </p>
                      </div>
                    </div>

                    <label className="flex flex-wrap items-center gap-2 text-[12.5px] text-text-secondary">
                      <Calculator className="w-4 h-4 text-[#0A84FF]" />
                      <span className="whitespace-nowrap">Scale final total to</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={roundTotalInput}
                        onChange={(e) => setRoundTotalInput(e.target.value)}
                        placeholder={String(selectedReview.totalMaxMarks || 50)}
                        className="w-24 rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] font-mono tabular-nums text-on-surface"
                      />
                      <span className="font-mono text-on-surface">
                        / {formatScore(roundTotal)}
                      </span>
                    </label>
                  </div>

                  <div
                    className="overflow-x-auto overscroll-x-contain touch-pan-x"
                    role="region"
                    aria-label="Results table; swipe horizontally to view all columns"
                    tabIndex={0}
                  >
                    <p className="mb-1 text-[11px] text-text-secondary sm:hidden">
                      Swipe horizontally to view all columns →
                    </p>
                    <table className="w-full min-w-[820px] text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-white/[0.1] text-text-secondary text-[11px] uppercase tracking-[0.04em]">
                          <th className="py-2 pr-3 whitespace-nowrap">Staff</th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">Criteria</th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">Graded</th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">Total Awarded</th>
                          <th className="py-2 pl-3 text-right whitespace-nowrap">Avg / Student</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {staffSummary.rows.map(({ fac, graded, total, avg }) => (
                          <tr key={fac.id}>
                            <td className="py-2 pr-3 whitespace-nowrap">
                              <span className="font-mono text-[#0A84FF] uppercase mr-1.5">
                                {fac.id}
                              </span>
                              <span className="text-on-surface">{fac.name}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-text-secondary">
                              {staffSummary.questions}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-on-surface">
                              {graded}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-on-surface">
                              {formatScore(total)}
                            </td>
                            <td className="py-2 pl-3 text-right font-mono tabular-nums text-[#0A84FF]">
                              {avg !== null ? formatScore(avg) : '—'}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t border-white/[0.14] bg-white/[0.03]">
                          <td className="py-2.5 pr-3 font-semibold text-on-surface whitespace-nowrap">
                            All Staff Combined
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-text-secondary">
                            {staffSummary.questions}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-on-surface">
                            {staffSummary.gradedTotal}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-success">
                            {formatScore(staffSummary.combinedTotal)}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-[#0A84FF]">
                            {staffSummary.combinedAvg !== null
                              ? formatScore(staffSummary.combinedAvg)
                              : '—'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Single Review Data Grid */}
              <section className="apple-card rounded-[20px] p-4 sm:p-5 all-teams-print-table">
                {filteredRows.length === 0 ? (
                  <div className="py-10 text-center text-[13.5px] text-text-secondary">
                    No student records match your current filters.
                  </div>
                ) : (
                  <div
                    className="overflow-x-auto overscroll-x-contain touch-pan-x"
                    role="region"
                    aria-label="Results table; swipe horizontally to view all columns"
                    tabIndex={0}
                  >
                    <p className="mb-1 text-[11px] text-text-secondary sm:hidden">
                      Swipe horizontally to view all columns →
                    </p>
                    <table className="w-full min-w-[820px] text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-white/[0.1] text-text-secondary text-[11px] uppercase tracking-[0.04em]">
                          <th className="py-2.5 pr-3 whitespace-nowrap sticky left-0 z-10 bg-[#18181A]">
                            Reg. No.
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Student Name</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Project Title</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Form</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Docs</th>
                          {activeFaculty.map((fac) => (
                            <th
                              key={fac.id}
                              className="py-2.5 px-2.5 text-right whitespace-nowrap"
                              title={`${fac.name} (${fac.designation})`}
                            >
                              {fac.name.split(' ').slice(0, 2).join(' ')}
                            </th>
                          ))}
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">Eval</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            Avg / {selectedReview.totalMaxMarks}
                          </th>
                          <th className="py-2.5 pl-3 text-right whitespace-nowrap">%</th>
                          <th className="py-2.5 pl-3 text-right whitespace-nowrap">
                            Final / {formatScore(roundTotal)}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredRows.map((row) => {
                          const docsCount = row.submission?.uploadedFiles?.length ?? 0;
                          return (
                            <tr
                              key={row.student.id}
                              className="hover:bg-white/[0.03] transition-colors"
                            >
                              <td className="py-2.5 pr-3 font-mono text-[#0A84FF] whitespace-nowrap sticky left-0 z-10 bg-[#18181A]">
                                {displayRegNo(row.student.regNo)}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-on-surface whitespace-nowrap">
                                {row.student.name}
                              </td>
                              <td className="py-2.5 px-3 text-text-secondary max-w-[220px] truncate">
                                {row.student.projectTitle || '—'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={
                                    getAttendanceStatus(Boolean(row.submission), evaluationStarted) ===
                                    'Present'
                                      ? 'text-success font-semibold'
                                      : getAttendanceStatus(Boolean(row.submission), evaluationStarted) ===
                                          'Absent'
                                        ? 'text-danger font-semibold'
                                        : 'text-text-secondary'
                                  }
                                >
                                  {getAttendanceStatus(Boolean(row.submission), evaluationStarted)}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {docsCount > 0 ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setDocsModalStudent(row.student)}
                                      className="inline-flex items-center gap-1 rounded-[8px] bg-[#0A84FF]/15 border border-[#0A84FF]/30 px-2 py-1 text-[11.5px] font-medium text-[#0A84FF] hover:bg-[#0A84FF]/25 no-print"
                                    >
                                      <FileText className="w-3 h-3" />
                                      <span>
                                        {docsCount} {docsCount === 1 ? 'file' : 'files'}
                                      </span>
                                    </button>
                                    <span className="hidden print:inline text-slate-800 font-mono">
                                      {docsCount}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-text-secondary">—</span>
                                )}
                              </td>

                              {activeFaculty.map((fac) => {
                                const ev = row.evaluationsByFaculty[fac.id];
                                return (
                                  <td
                                    key={fac.id}
                                    className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap"
                                  >
                                    {!ev ? (
                                      <span className="text-text-secondary">—</span>
                                    ) : ev.status === 'Submitted' ? (
                                      <div className="inline-flex items-center gap-1 justify-end">
                                        <span className="text-on-surface font-medium">
                                          {formatScore(ev.totalMarks)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setReopenTarget({
                                              evalRecord: ev,
                                              studentName: row.student.name,
                                            })
                                          }
                                          title="Reopen submitted evaluation for revision"
                                          className="p-0.5 rounded text-text-secondary hover:text-[#0A84FF] no-print"
                                          aria-label={`Reopen ${fac.name} mark for ${row.student.name}`}
                                        >
                                          <RotateCcw className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : (
                                      <span
                                        className="text-warning"
                                        title="Draft (not counted in average)"
                                      >
                                        {formatScore(ev.totalMarks)}*
                                      </span>
                                    )}
                                  </td>
                                );
                              })}

                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-text-secondary whitespace-nowrap">
                                {row.submittedCount}/{activeFaculty.length}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0A84FF] whitespace-nowrap">
                                {formatScore(row.averageScore)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-on-surface whitespace-nowrap">
                                {row.percentage !== null ? `${row.percentage}%` : '—'}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-[#0A84FF] whitespace-nowrap">
                                {row.averageScore !== null && selectedReview.totalMaxMarks > 0
                                  ? formatScore(
                                      Math.round(
                                        (row.averageScore / selectedReview.totalMaxMarks) *
                                          roundTotal *
                                          10
                                      ) / 10
                                    )
                                  : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          ) : (
            <>
              {/* Cumulative Summary & Scaling Bar */}
              <section className="apple-card rounded-[18px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
                <div className="flex flex-wrap items-center gap-6">
                  <div>
                    <span className="text-[11.5px] text-text-secondary uppercase tracking-[0.04em]">
                      Reviews Combined
                    </span>
                    <p className="text-[18px] font-semibold font-mono tabular-nums text-on-surface">
                      {sortedReviews.length}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11.5px] text-text-secondary uppercase tracking-[0.04em]">
                      Total Max Marks
                    </span>
                    <p className="text-[18px] font-semibold font-mono tabular-nums text-[#0A84FF]">
                      {formatScore(cumulativeMaxTotal)}
                    </p>
                  </div>
                </div>

                <label className="flex flex-wrap items-center gap-2 text-[12.5px] text-text-secondary">
                  <Calculator className="w-4 h-4 text-[#0A84FF]" />
                  <span className="whitespace-nowrap">Scale final total to</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={roundTotalInput}
                    onChange={(e) => setRoundTotalInput(e.target.value)}
                    placeholder={String(cumulativeMaxTotal || 100)}
                    className="w-24 rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2 text-[13px] font-mono tabular-nums text-on-surface"
                  />
                  <span className="font-mono text-on-surface">/ {formatScore(roundTotal)}</span>
                </label>
              </section>

              {/* Cumulative All-Reviews Table */}
              <section className="apple-card rounded-[20px] p-4 sm:p-5 all-teams-print-table">
                {filteredCumulativeRows.length === 0 ? (
                  <div className="py-10 text-center text-[13.5px] text-text-secondary">
                    No student records match your current filters.
                  </div>
                ) : (
                  <div
                    className="overflow-x-auto overscroll-x-contain touch-pan-x"
                    role="region"
                    aria-label="Results table; swipe horizontally to view all columns"
                    tabIndex={0}
                  >
                    <p className="mb-1 text-[11px] text-text-secondary sm:hidden">
                      Swipe horizontally to view all columns →
                    </p>
                    <table className="w-full min-w-[820px] text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-white/[0.1] text-text-secondary text-[11px] uppercase tracking-[0.04em]">
                          <th className="py-2.5 pr-3 whitespace-nowrap sticky left-0 z-10 bg-[#18181A]">
                            Reg. No.
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Student Name</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Project Title</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Forms</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Docs</th>
                          {sortedReviews.map((rev) => (
                            <th
                              key={rev.id}
                              className="py-2.5 px-2.5 text-right whitespace-nowrap"
                              title={`${rev.title} (Max ${rev.totalMaxMarks})`}
                            >
                              {rev.title} (/{rev.totalMaxMarks})
                            </th>
                          ))}
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            Total / {formatScore(cumulativeMaxTotal)}
                          </th>
                          <th className="py-2.5 pl-3 text-right whitespace-nowrap">%</th>
                          <th className="py-2.5 pl-3 text-right whitespace-nowrap">
                            Final / {formatScore(roundTotal)}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredCumulativeRows.map((row) => (
                          <tr
                            key={row.student.id}
                            className="hover:bg-white/[0.03] transition-colors"
                          >
                            <td className="py-2.5 pr-3 font-mono text-[#0A84FF] whitespace-nowrap sticky left-0 z-10 bg-[#18181A]">
                              {displayRegNo(row.student.regNo)}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-on-surface whitespace-nowrap">
                              {row.student.name}
                            </td>
                            <td className="py-2.5 px-3 text-text-secondary max-w-[220px] truncate">
                              {row.student.projectTitle || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={
                                  row.submittedReviewsCount > 0
                                    ? 'text-success font-medium'
                                    : 'text-text-secondary'
                                }
                              >
                                {row.submittedReviewsCount}/{row.totalReviewsCount}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {row.totalDocsCount > 0 ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setDocsModalStudent(row.student)}
                                    className="inline-flex items-center gap-1 rounded-[8px] bg-[#0A84FF]/15 border border-[#0A84FF]/30 px-2 py-1 text-[11.5px] font-medium text-[#0A84FF] hover:bg-[#0A84FF]/25 no-print"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span>
                                      {row.totalDocsCount}{' '}
                                      {row.totalDocsCount === 1 ? 'file' : 'files'}
                                    </span>
                                  </button>
                                  <span className="hidden print:inline text-slate-800 font-mono">
                                    {row.totalDocsCount}
                                  </span>
                                </>
                              ) : (
                                <span className="text-text-secondary">—</span>
                              )}
                            </td>

                            {sortedReviews.map((rev) => {
                              const cell = row.perReview[rev.id];
                              return (
                                <td
                                  key={rev.id}
                                  className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-on-surface"
                                >
                                  {cell && cell.averageScore !== null
                                    ? formatScore(cell.averageScore)
                                    : '—'}
                                </td>
                              );
                            })}

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0A84FF] whitespace-nowrap">
                              {formatScore(row.rawCumulativeTotal)}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-on-surface whitespace-nowrap">
                              {row.cumulativePercentage !== null
                                ? `${row.cumulativePercentage}%`
                                : '—'}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-[#0A84FF] whitespace-nowrap">
                              {row.rawCumulativeTotal !== null && row.totalMaxMarks > 0
                                ? formatScore(
                                    Math.round(
                                      (row.rawCumulativeTotal / row.totalMaxMarks) *
                                        roundTotal *
                                        10
                                    ) / 10
                                  )
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}

      {/* Submitted Documents Modal */}
      <AppleModal
        open={Boolean(docsModalStudent)}
        onClose={() => setDocsModalStudent(null)}
        labelledBy="student-docs-modal-title"
      >
        {docsModalStudent && (
          <div className="flex flex-col gap-4">
            <div>
              <span className="text-[12px] font-mono text-[#0A84FF]">
                {displayRegNo(docsModalStudent.regNo)}
              </span>
              <h2
                id="student-docs-modal-title"
                className="text-[19px] font-semibold text-on-surface mt-0.5"
              >
                {docsModalStudent.name} · Submitted Documents
              </h2>
            </div>

            {modalDocs.length === 0 ? (
              <div className="apple-surface-inset rounded-[14px] p-5 text-center text-[13.5px] text-text-secondary">
                No documents uploaded by this student.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-[60vh] overflow-y-auto pr-1">
                {modalDocs.map((docItem) => {
                  const busy = downloadingPath === docItem.file.storagePath;
                  return (
                    <div
                      key={`${docItem.reviewId}_${docItem.file.fieldId}_${docItem.file.storagePath}`}
                      className="apple-surface-inset rounded-[14px] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-[#0A84FF] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-medium text-on-surface truncate">
                            {docItem.file.fileName}
                          </p>
                          <p className="text-[11.5px] text-text-secondary">
                            {docItem.reviewTitle} · {docItem.file.fieldLabel} ·{' '}
                            {(docItem.file.fileSize / (1024 * 1024)).toFixed(2)} MB
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleDownloadDoc(
                            docItem.file.storagePath,
                            docItem.file.fileName,
                            docItem.file
                          )
                        }
                        className="apple-btn-secondary min-h-[36px] px-3 rounded-[9px] text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-[#0A84FF]" />
                        )}
                        <span>Download</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setDocsModalStudent(null)}
                className="apple-btn-secondary min-h-[38px] px-4 rounded-[10px] text-[13px] font-medium"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </AppleModal>

      {/* Reopen Evaluation Modal */}
      <AppleModal
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        labelledBy="reopen-eval-title"
        rimVariant="destructive"
      >
        <form onSubmit={(e) => void handleConfirmReopen(e)} className="flex flex-col gap-4">
          <h2 id="reopen-eval-title" className="text-[19px] font-semibold text-on-surface">
            Reopen Evaluation Record
          </h2>
          <p className="text-[13.5px] text-text-secondary">
            Return <strong className="text-on-surface">{reopenTarget?.evalRecord.facultyName}</strong>&apos;s submitted marks for{' '}
            <strong className="text-on-surface">{reopenTarget?.studentName}</strong> back to Draft status?
          </p>
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-on-surface">
              Audit Reason *
            </label>
            <input
              type="text"
              required
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="e.g., Faculty requested mark correction after demo"
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setReopenTarget(null)}
              className="apple-btn-secondary min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reopening}
              className="apple-btn-primary min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2"
            >
              {reopening && <Loader2 className="w-4 h-4 motion-safe:animate-spin" />}
              <span>Reopen to Draft</span>
            </button>
          </div>
        </form>
      </AppleModal>
    </div>
  );
}
