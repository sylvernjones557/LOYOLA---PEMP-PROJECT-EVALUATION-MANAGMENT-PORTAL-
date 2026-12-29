import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ClipboardCheck,
  FileText,
  GraduationCap,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeft,
  QrCode,
  Settings,
  SlidersHorizontal,
  Table2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { usePortal } from '../context/PortalContext';
import { ViewId } from '../types/portal';
import { AnimatedBackButton } from './ui/animated-back-button';
import { HaloPolishedNotification } from './ui/halo-notification';
import { ToastViewport } from './ToastViewport';

interface LayoutShellProps {
  children: React.ReactNode;
}

export function LayoutShell({ children }: LayoutShellProps) {
  const {
    firebaseUser,
    isOnline,
    isAdminAccount,
    matchedFaculty,
    activeWorkspaceRole,
    setWorkspaceRoleOverride,
    signOutAccount,
    batches,
    activeBatch,
    selectBatch,
    activeView,
    navigate,
    goBack,
  } = usePortal();


  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  // Admin-only reversible Notion-design experiment (see DESIGN-NOTION.md).
  // Off by default; never affects Staff, Student, or Landing surfaces.
  const [notionExp, setNotionExp] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pemp-admin-notion-exp') === '1';
    } catch {
      return false;
    }
  });
  const toggleNotionExp = () => {
    setNotionExp((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pemp-admin-notion-exp', next ? '1' : '0');
      } catch {
        /* storage unavailable — applies this session only */
      }
      return next;
    });
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const isAdminView = activeWorkspaceRole === 'admin';
  const notionEnabled = isAdminView && notionExp;
  const canSwitchRole = Boolean(isAdminAccount && matchedFaculty && matchedFaculty.active);

  // Full-canvas master board (no left sidebar) when admin has not entered a batch
  // or is viewing master-level pages while outside a batch.
  const isMasterAdminCanvas =
    isAdminView &&
    (!activeBatch || activeView === 'universal-board');

  const canShowTopBackButton =
    (isAdminView &&
      (activeView !== 'universal-board' || Boolean(activeBatch))) ||
    (!isAdminView && activeView === 'faculty-evaluate');

  const backButtonLabel = (() => {
    if (!isAdminView) return 'Student Details';
    if (activeView === 'admin-settings' || activeView === 'audit-log') {
      return activeBatch ? activeBatch.name : 'All Batches';
    }
    if (activeView === 'batch-overview') return 'All Batches';
    if (activeBatch) return 'Batch Overview';
    return 'All Batches';
  })();

  const identityName = isAdminView
    ? firebaseUser?.displayName || firebaseUser?.email || 'Batch Admin'
    : matchedFaculty?.name || firebaseUser?.displayName || 'Staff Evaluator';

  const identityInitials =
    identityName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'LP';

  const headerTitle = (() => {
    switch (activeView) {
      case 'universal-board':
        return 'Admin Master Board';
      case 'batch-overview':
        return activeBatch?.name || 'Batch Overview';
      case 'students':
        return 'Students Roster';
      case 'qr-links':
        return 'Single Batch QR';
      case 'reviews-builder':
        return 'Reviews & Form Builder';
      case 'marking-schemes':
        return 'Marking Schemes';
      case 'results-table':
        return 'Evaluation Results Sheet';
      case 'faculty-panel':
        return 'Batch Staff Panel';
      case 'admin-settings':
        return 'Admin Settings';
      case 'audit-log':
        return 'Audit Trail';
      case 'faculty-dashboard':
        return 'Student Details';
      case 'faculty-evaluate':
        return 'Evaluate Marks';
      default:
        return 'LOYOLA PEMP';
    }
  })();

  const headerContext = isAdminView
    ? activeBatch && !isMasterAdminCanvas
      ? `${activeBatch.name} · ${activeBatch.program}`
      : 'Department of Data Science'
    : activeBatch
      ? `${activeBatch.name} · ${matchedFaculty?.designation || 'Faculty Evaluator'}`
      : matchedFaculty?.designation || 'Staff Evaluator';

  const navLinkClass = (active: boolean) =>
    `flex items-center gap-2.5 px-3 min-h-[40px] rounded-[10px] text-[13.5px] leading-5 font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
      active
        ? 'bg-white/[0.12] text-white shadow-[inset_0_0.5px_0_0_rgba(255,255,255,0.18)]'
        : 'text-text-secondary hover:text-on-surface hover:bg-white/[0.06]'
    }`;

  const iconClass = (active: boolean) =>
    `w-[17px] h-[17px] shrink-0 transition-colors ${
      active ? 'text-[#0A84FF]' : 'text-[#98989D]'
    }`;

  const handleNavClick = (view: ViewId) => {
    navigate(view);
    setMobileMenuOpen(false);
  };

  const handleBackToMaster = () => {
    selectBatch(null);
    navigate('universal-board');
    setMobileMenuOpen(false);
  };

  return (
    <div
      className={`min-h-screen flex bg-background text-on-background print-reset ${
        notionEnabled ? 'admin-notion-exp' : ''
      }`}
      style={
        notionEnabled
          ? { backgroundColor: '#ffffff' }
          : isAdminView
          ? {
              backgroundImage:
                'radial-gradient(ellipse 75% 35% at 50% -5%, rgba(10, 132, 255, 0.09), transparent 70%)',
            }
          : { backgroundColor: '#0b0b0d' }
      }
    >
      {/* Collapsible Sidebar — HIDDEN on Master Admin Canvas before entering a batch */}
      {!isMasterAdminCanvas && sidebarVisible && (
        <aside
          className={`hidden lg:flex w-[256px] shrink-0 border-r border-white/[0.08] min-h-screen flex-col justify-between p-3.5 sticky top-0 h-screen ${
            isAdminView ? 'apple-chrome-bar' : 'bg-[#0e0e10]'
          }`}
        >
          <div className="flex flex-col gap-5 overflow-y-auto no-scrollbar">
            <button
              type="button"
              onClick={() =>
                isAdminView ? handleBackToMaster() : handleNavClick('faculty-dashboard')
              }
              className="flex items-center gap-2.5 px-2.5 py-2 text-left rounded-[12px] hover:bg-white/[0.05] transition-colors"
            >
              <div className="w-8 h-8 rounded-[9px] bg-gradient-to-b from-[#2C2C2E] to-[#1C1C1E] border border-white/[0.12] flex items-center justify-center shrink-0">
                <GraduationCap className="w-[17px] h-[17px] text-[#0A84FF]" />
              </div>
              <div className="min-w-0">
                <p className="text-[14.5px] font-bold uppercase text-on-surface tracking-[-0.02em] leading-none truncate">
                  LOYOLA PEMP
                </p>
                <p className="text-[11px] font-medium text-text-secondary mt-1 leading-none truncate">
                  {isAdminView ? 'Admin Workspace' : 'Staff Portal'}
                </p>
              </div>
            </button>

            <nav aria-label="Main navigation" className="flex flex-col gap-4">
              {isAdminView && activeBatch ? (
                <>
                  <button
                    type="button"
                    onClick={handleBackToMaster}
                    className="flex items-center gap-2 px-3 min-h-[38px] rounded-[10px] text-[12.5px] font-medium text-[#0A84FF] bg-[#0A84FF]/10 hover:bg-[#0A84FF]/15 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>All Batches</span>
                  </button>

                  <div className="flex flex-col gap-0.5">
                    <p className="px-3 pb-1 text-[11px] font-semibold text-[#98989D] truncate">
                      {activeBatch.name}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleNavClick('batch-overview')}
                      className={navLinkClass(activeView === 'batch-overview')}
                    >
                      <LayoutDashboard className={iconClass(activeView === 'batch-overview')} />
                      <span>Batch Overview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('students')}
                      className={navLinkClass(activeView === 'students')}
                    >
                      <Users className={iconClass(activeView === 'students')} />
                      <span>Students</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('qr-links')}
                      className={navLinkClass(activeView === 'qr-links')}
                    >
                      <QrCode className={iconClass(activeView === 'qr-links')} />
                      <span>Batch QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('reviews-builder')}
                      className={navLinkClass(activeView === 'reviews-builder')}
                    >
                      <FileText className={iconClass(activeView === 'reviews-builder')} />
                      <span>Reviews &amp; Forms</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('marking-schemes')}
                      className={navLinkClass(activeView === 'marking-schemes')}
                    >
                      <SlidersHorizontal className={iconClass(activeView === 'marking-schemes')} />
                      <span>Marking Schemes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('faculty-panel')}
                      className={navLinkClass(activeView === 'faculty-panel')}
                    >
                      <GraduationCap className={iconClass(activeView === 'faculty-panel')} />
                      <span>Staff Panel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('results-table')}
                      className={navLinkClass(activeView === 'results-table')}
                    >
                      <Table2 className={iconClass(activeView === 'results-table')} />
                      <span>Results &amp; Exports</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('audit-log')}
                      className={navLinkClass(activeView === 'audit-log')}
                    >
                      <History className={iconClass(activeView === 'audit-log')} />
                      <span>Audit Trail</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('admin-settings')}
                      className={navLinkClass(activeView === 'admin-settings')}
                    >
                      <Settings className={iconClass(activeView === 'admin-settings')} />
                      <span>Admin Settings</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-0.5">
                  <p className="px-3 pb-1 text-[11px] font-semibold text-[#98989D]">
                    Staff Evaluation
                  </p>
                  <button
                    type="button"
                    onClick={() => handleNavClick('faculty-dashboard')}
                    className={`${navLinkClass(activeView === 'faculty-dashboard')} staff-halo`}
                  >
                    <Users className={iconClass(activeView === 'faculty-dashboard')} />
                    <span>Student Details</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavClick('faculty-evaluate')}
                    className={`${navLinkClass(activeView === 'faculty-evaluate')} staff-halo`}
                  >
                    <ClipboardCheck className={iconClass(activeView === 'faculty-evaluate')} />
                    <span>Evaluate Marks</span>
                  </button>
                </div>
              )}
            </nav>
          </div>

          <div className="pt-3 border-t border-white/[0.08] px-2 flex flex-col gap-2.5 shrink-0">
            {canSwitchRole && (
              <div className="grid grid-cols-2 bg-white/[0.06] border border-white/[0.08] rounded-[9px] p-[2px]">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceRoleOverride('admin');
                    handleNavClick(activeBatch ? 'batch-overview' : 'universal-board');
                  }}
                  className={`py-1 rounded-[7px] text-[11.5px] font-medium ${
                    isAdminView ? 'bg-[#3A3A3C] text-white' : 'text-text-secondary'
                  }`}
                >
                  Admin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceRoleOverride('faculty');
                    handleNavClick('faculty-dashboard');
                  }}
                  className={`py-1 rounded-[7px] text-[11.5px] font-medium ${
                    !isAdminView ? 'bg-[#3A3A3C] text-white' : 'text-text-secondary'
                  }`}
                >
                  Staff
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-text-secondary truncate">
                {firebaseUser?.email}
              </span>
              <button
                type="button"
                onClick={() => void signOutAccount()}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.07] shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Desktop Top Toolbar */}
        <header
          className={`hidden lg:flex h-[56px] sticky top-0 z-20 border-b border-white/[0.08] px-6 xl:px-8 items-center justify-between shrink-0 ${
            isAdminView ? 'apple-chrome-bar' : 'bg-[#0e0e10]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {isMasterAdminCanvas ? (
              <button
                type="button"
                onClick={handleBackToMaster}
                className="flex items-center gap-2.5 text-left rounded-[10px] pr-2 py-1 hover:opacity-85 transition-opacity shrink-0"
              >
                <div className="w-7 h-7 rounded-[8px] bg-gradient-to-b from-[#2C2C2E] to-[#1C1C1E] border border-white/[0.12] flex items-center justify-center shrink-0">
                  <GraduationCap className="w-4 h-4 text-[#0A84FF]" />
                </div>
                <span className="text-[14.5px] font-bold uppercase tracking-[-0.02em] text-on-surface">
                  LOYOLA PEMP
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSidebarVisible((v) => !v)}
                aria-label={sidebarVisible ? 'Hide sidebar' : 'Show sidebar'}
                className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.08] shrink-0"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            {canShowTopBackButton && (
              <AnimatedBackButton
                label={backButtonLabel}
                onClick={goBack}
                className="min-h-[34px] px-3 text-[12px]"
              />
            )}

            <div className="flex items-center gap-2.5 min-w-0">
              {isMasterAdminCanvas && !canShowTopBackButton && (
                <span className="text-white/20" aria-hidden="true">
                  /
                </span>
              )}
              <span className="text-[13px] font-semibold text-on-surface whitespace-nowrap truncate">
                {headerTitle}
              </span>
              <span className="text-white/20" aria-hidden="true">
                /
              </span>
              <span className="text-[13px] font-medium text-text-secondary whitespace-nowrap truncate">
                {headerContext}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isAdminView && (
              <button
                type="button"
                onClick={toggleNotionExp}
                aria-pressed={notionEnabled}
                title="Toggle Notion-style admin experiment (admin only, reversible)"
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[8px] text-[12px] font-medium border transition-colors ${
                  notionEnabled
                    ? 'bg-[#5645d4] text-white border-[#5645d4]'
                    : 'border-white/[0.16] text-text-secondary hover:text-on-surface hover:bg-white/[0.06]'
                }`}
              >
                <span>{notionEnabled ? 'Notion UI: ON' : 'Notion UI: OFF'}</span>
              </button>
            )}
            {isMasterAdminCanvas ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    activeView === 'audit-log'
                      ? handleBackToMaster()
                      : handleNavClick('audit-log')
                  }
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-[10px] text-[12.5px] font-medium transition-colors ${
                    activeView === 'audit-log'
                      ? 'bg-[#0A84FF] text-white'
                      : 'apple-btn-secondary'
                  }`}
                >
                  <History
                    className={`w-3.5 h-3.5 ${
                      activeView === 'audit-log' ? 'text-white' : 'text-[#0A84FF]'
                    }`}
                  />
                  <span>Audit Trail</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    activeView === 'admin-settings'
                      ? handleBackToMaster()
                      : handleNavClick('admin-settings')
                  }
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-[10px] text-[12.5px] font-medium transition-colors ${
                    activeView === 'admin-settings'
                      ? 'bg-[#0A84FF] text-white'
                      : 'apple-btn-secondary'
                  }`}
                >
                  <Settings
                    className={`w-3.5 h-3.5 ${
                      activeView === 'admin-settings' ? 'text-white' : 'text-[#0A84FF]'
                    }`}
                  />
                  <span>Admin Settings</span>
                </button>
              </>
            ) : (
              <>
                {activeBatch && (
                  <span
                    className={`text-[11.5px] font-medium px-2.5 py-1 rounded-[8px] border ${
                      activeBatch.evaluationOpen
                        ? 'bg-success/10 border-success/25 text-success'
                        : 'bg-white/[0.05] border-white/[0.1] text-text-secondary'
                    }`}
                  >
                    Evaluation {activeBatch.evaluationOpen ? 'ON' : 'OFF'}
                  </span>
                )}
                {batches.length > 0 && (
                  <select
                    aria-label="Select active batch"
                    value={activeBatch?.id || ''}
                    onChange={(e) => {
                      const nextId = e.target.value || null;
                      selectBatch(nextId);
                      if (!nextId && isAdminView) {
                        navigate('universal-board');
                      } else if (nextId && isAdminView && activeView === 'universal-board') {
                        navigate('batch-overview');
                      }
                    }}
                    className="rounded-[9px] bg-white/[0.07] border border-white/[0.09] px-3 py-1.5 text-[12.5px] font-medium text-on-surface"
                  >
                    {isAdminView && <option value="">All Batches (Master)</option>}
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}

            {isAdminView && !isMasterAdminCanvas && (
              <button
                type="button"
                onClick={() => handleNavClick('admin-settings')}
                title="Admin settings"
                aria-label="Admin settings"
                className={`p-1.5 rounded-[8px] shrink-0 transition-colors ${
                  activeView === 'admin-settings'
                    ? 'bg-[#0A84FF]/20 text-[#0A84FF]'
                    : 'text-text-secondary hover:text-on-surface hover:bg-white/[0.07]'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <div className="flex items-center gap-2 pl-2 border-l border-white/[0.08]">
              <div className="w-6 h-6 rounded-full bg-[#2C2C2E] border border-white/[0.12] flex items-center justify-center text-[10px] font-semibold text-on-surface">
                {identityInitials}
              </div>
              <span className="text-[12.5px] font-medium text-text-secondary whitespace-nowrap max-w-[160px] truncate">
                {identityName}
              </span>
              {isMasterAdminCanvas && (
                <button
                  type="button"
                  onClick={() => void signOutAccount()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-1.5 rounded-[8px] text-text-secondary hover:text-on-surface hover:bg-white/[0.07]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Header */}
        <header
          className={`lg:hidden h-[56px] sticky top-0 z-30 border-b border-white/[0.08] px-3 sm:px-4 flex items-center justify-between gap-2 ${
            isAdminView ? 'apple-chrome-bar' : 'bg-[#0e0e10]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {canShowTopBackButton && (
              <AnimatedBackButton
                label={backButtonLabel}
                compactLabel="Back"
                onClick={goBack}
                ariaLabel={`Back to ${backButtonLabel}`}
                className="min-h-[38px] px-2.5 text-[12.5px]"
              />
            )}
            <button
              type="button"
              onClick={() =>
                isAdminView ? handleBackToMaster() : handleNavClick('faculty-dashboard')
              }
              className="flex items-center gap-2 min-h-[44px] min-w-0 px-1"
            >
              <GraduationCap className="w-5 h-5 text-[#0A84FF] shrink-0" />
              <span className="text-[14.5px] font-bold uppercase tracking-[-0.015em] text-on-surface truncate">
                {activeBatch && !isMasterAdminCanvas ? activeBatch.name : 'LOYOLA PEMP'}
              </span>
            </button>
          </div>

          {isMasterAdminCanvas ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  activeView === 'audit-log'
                    ? handleBackToMaster()
                    : handleNavClick('audit-log')
                }
                aria-label="Audit Trail"
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-[9px] text-[12px] font-medium ${
                  activeView === 'audit-log'
                    ? 'bg-[#0A84FF] text-white'
                    : 'apple-btn-secondary'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Audit</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  activeView === 'admin-settings'
                    ? handleBackToMaster()
                    : handleNavClick('admin-settings')
                }
                aria-label="Admin settings"
                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-[9px] ${
                  activeView === 'admin-settings'
                    ? 'bg-[#0A84FF] text-white'
                    : 'apple-btn-secondary text-text-secondary hover:text-on-surface'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void signOutAccount()}
                aria-label="Sign out"
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-[9px] text-text-secondary hover:text-on-surface"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[10px] text-text-secondary hover:text-on-surface -mr-1"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}
        </header>

        {!isMasterAdminCanvas && mobileMenuOpen && (
          <div
            className="lg:hidden fixed inset-0 top-[56px] z-30 bg-black/65 backdrop-blur-sm flex flex-col"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <div className="apple-glass apple-sheet-enter border-x-0 border-t-0 rounded-b-[22px] p-4 flex flex-col gap-3 max-h-[82dvh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-text-secondary">
                  Menu
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  title="Close menu"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-black shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition hover:bg-neutral-200 active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={2.5} />
                </button>
              </div>
              {batches.length > 0 && (
                <select
                  aria-label="Mobile batch selector"
                  value={activeBatch?.id || ''}
                  onChange={(e) => {
                    const nextId = e.target.value || null;
                    selectBatch(nextId);
                    if (!nextId && isAdminView) {
                      handleNavClick('universal-board');
                    } else if (nextId && isAdminView && activeView === 'universal-board') {
                      handleNavClick('batch-overview');
                    }
                  }}
                  className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] px-3 py-2.5 text-[13.5px] text-on-surface"
                >
                  {isAdminView && <option value="">All Batches (Master)</option>}
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-2 gap-2">
                {isAdminView && activeBatch ? (
                  <>
                    <button
                      type="button"
                      onClick={handleBackToMaster}
                      className={navLinkClass(false)}
                    >
                      <ArrowLeft className={iconClass(false)} />
                      <span>All Batches</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('batch-overview')}
                      className={navLinkClass(activeView === 'batch-overview')}
                    >
                      <LayoutDashboard className={iconClass(activeView === 'batch-overview')} />
                      <span>Overview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('students')}
                      className={navLinkClass(activeView === 'students')}
                    >
                      <Users className={iconClass(activeView === 'students')} />
                      <span>Students</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('qr-links')}
                      className={navLinkClass(activeView === 'qr-links')}
                    >
                      <QrCode className={iconClass(activeView === 'qr-links')} />
                      <span>Batch QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('reviews-builder')}
                      className={navLinkClass(activeView === 'reviews-builder')}
                    >
                      <FileText className={iconClass(activeView === 'reviews-builder')} />
                      <span>Reviews</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('marking-schemes')}
                      className={navLinkClass(activeView === 'marking-schemes')}
                    >
                      <SlidersHorizontal className={iconClass(activeView === 'marking-schemes')} />
                      <span>Rubrics</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('faculty-panel')}
                      className={navLinkClass(activeView === 'faculty-panel')}
                    >
                      <GraduationCap className={iconClass(activeView === 'faculty-panel')} />
                      <span>Staff Panel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('results-table')}
                      className={navLinkClass(activeView === 'results-table')}
                    >
                      <Table2 className={iconClass(activeView === 'results-table')} />
                      <span>Results</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('audit-log')}
                      className={navLinkClass(activeView === 'audit-log')}
                    >
                      <History className={iconClass(activeView === 'audit-log')} />
                      <span>Audit Trail</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('admin-settings')}
                      className={navLinkClass(activeView === 'admin-settings')}
                    >
                      <Settings className={iconClass(activeView === 'admin-settings')} />
                      <span>Admin Settings</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('faculty-dashboard')}
                      className={`${navLinkClass(activeView === 'faculty-dashboard')} staff-halo`}
                    >
                      <Users className={iconClass(activeView === 'faculty-dashboard')} />
                      <span>Student Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('faculty-evaluate')}
                      className={`${navLinkClass(activeView === 'faculty-evaluate')} staff-halo`}
                    >
                      <ClipboardCheck className={iconClass(activeView === 'faculty-evaluate')} />
                      <span>Evaluate Marks</span>
                    </button>
                  </>
                )}
              </div>

              <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between">
                <span className="text-[12px] text-text-secondary truncate">
                  {firebaseUser?.email}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void signOutAccount();
                  }}
                  className="apple-btn-secondary px-3 py-1.5 rounded-[9px] text-[12px] font-medium"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {notionEnabled && (
            <div className="nt-notice mb-5">
              <span className="nt-notice-dot nt-dot-pink" />
              <span className="nt-notice-dot nt-dot-yellow" />
              <span className="nt-notice-dot nt-dot-blue" />
              <div className="min-w-0">
                <p className="nt-notice-title">Notion-style admin experiment</p>
                <p className="nt-notice-sub">
                  Admin panel only · based on DESIGN-NOTION.md · reversible via “Notion UI: ON” above
                </p>
              </div>
            </div>
          )}
          <AnimatePresence>
            {!isOnline && (
              <HaloPolishedNotification
                key="offline-banner"
                rimVariant="destructive"
                politeness="alert"
                slideFrom="top"
                leadingIcon={<WifiOff className="w-4 h-4 text-[#fb7185]" />}
                title="Connection Offline"
                description="You are currently offline. Changes may wait or fail until your internet connection returns."
                className="no-print mb-4"
              />
            )}
          </AnimatePresence>
          <div key={activeView} className="apple-sheet-enter">
            {children}
          </div>
        </main>
      </div>

      {/* Universal Halo notification surface (same component used on the
          public landing + student intake surfaces) */}
      <ToastViewport />
    </div>
  );
}
