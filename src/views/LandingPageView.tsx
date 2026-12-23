import { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, LogOut } from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatePresence } from 'motion/react';
import { ShaderRibbonCanvas } from '../components/ShaderRibbonCanvas';
import { HaloPolishedNotification } from '../components/ui/halo-notification';
import { usePortal } from '../context/PortalContext';
import { deploymentProjectId } from '../firebase';

const HERO_WORDS = ['LOYOLA', 'PEMP'] as const;
const HERO_HEADLINE = HERO_WORDS.join(' ');

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function LandingPageView() {
  const {
    publicConfig,
    signInWithGoogle,
    signInWithPassword,
    signOutAccount,
    firebaseUser,
    authRole,
    authLoading,
    loginError,
    clearLoginError,
  } = usePortal();

  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    getInitialReducedMotion()
  );
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffPwBusy, setStaffPwBusy] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [heroVisible, setHeroVisible] = useState<boolean>(() =>
    getInitialReducedMotion()
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      const reduced = mq.matches;
      setReducedMotion(reduced);
      if (reduced) {
        setHeroVisible(true);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setHeroVisible(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => setHeroVisible(true));
    return () => window.cancelAnimationFrame(raf);
  }, [reducedMotion]);

  const hasAuthAlert = Boolean(loginError || (firebaseUser && authRole === 'unauthorized'));

  let glyphIndex = 0;

  return (
    <div className="kw-landing relative min-h-[100svh] w-full overflow-x-hidden bg-[#0A0A0A] text-white select-none">
      {/* Fixed Translucent Nav (0px radii, 1px hairline) */}
      <header className="fixed top-0 left-0 right-0 z-30 h-[60px] border-b border-white/10 bg-[#0A0A0A]/75 backdrop-blur-md">
        <div className="max-w-[1180px] mx-auto h-full px-5 sm:px-8 lg:px-12 flex items-center justify-between gap-4 sm:gap-8">
          <span className="text-[16px] sm:text-[17px] font-bold uppercase tracking-[-0.02em] text-white whitespace-nowrap shrink-0">
            LOYOLA <span className="text-[#6366F1]">PEMP</span>
          </span>

          <span className="hidden md:inline-block kw-mono text-[#71717A] whitespace-nowrap truncate">
            {publicConfig.departmentName} · {publicConfig.institutionName}
          </span>

          <div className="flex items-center shrink-0">
            {firebaseUser && authRole === 'unauthorized' ? (
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-none border border-white/15 hover:border-white/40 text-white text-[12px] font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void signInWithGoogle('admin')}
                className="inline-flex items-center justify-center min-h-[38px] px-4 rounded-[9px] bg-transparent border border-white/20 hover:border-white/50 hover:bg-white/[0.05] text-white text-[12px] font-medium tracking-[-0.01em] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                Admin Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Single-Viewport Shader Hero */}
      <main className="relative min-h-[100svh] w-full overflow-hidden flex flex-col justify-end">
        {/* Layer 1: WebGL 3-Ribbon Additive Shader (with Canvas 2D fallback) */}
        <ShaderRibbonCanvas reducedMotion={reducedMotion} />

        {/* Layer 2: Downward Linear Veil + Radial Vignette */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: [
              'linear-gradient(to bottom, rgba(10,10,10,0.08) 0%, rgba(10,10,10,0) 20%, rgba(10,10,10,0.68) 66%, rgba(10,10,10,0.94) 100%)',
              'radial-gradient(circle at 50% 42%, transparent 20%, rgba(10,10,10,0.65) 100%)',
            ].join(', '),
          }}
        />

        {/* Layer 3: Bottom-Aligned Hero Content */}
        <section
          aria-label="Portal entry"
          className="relative z-10 max-w-[1180px] w-full mx-auto px-5 sm:px-8 lg:px-12 pb-8 sm:pb-12 pt-24 flex flex-col gap-6 sm:gap-7 select-text"
        >
          {/* Glowing Sign-In / Authorization Notification */}
          <AnimatePresence mode="wait">
            {hasAuthAlert && (
              <HaloPolishedNotification
                key={loginError ?? firebaseUser?.email ?? 'auth-alert'}
                rimVariant="destructive"
                politeness="alert"
                slideFrom="top"
                leadingIcon={<AlertTriangle className="w-4 h-4 text-[#fb7185]" />}
                title={loginError ? 'Sign-In Failed' : 'Account Not Authorized'}
                description={
                  loginError ||
                  `${firebaseUser?.email ?? 'This Google account'} is not assigned as an active Staff evaluator.`
                }
                onDismiss={loginError ? clearLoginError : undefined}
                actions={
                  firebaseUser ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void signOutAccount()}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[9px] bg-white/10 hover:bg-white/15 border border-white/15 text-[12px] font-medium text-white transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void signInWithGoogle('faculty')}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[9px] bg-[#6366F1] hover:bg-[#4F46E5] text-[12px] font-medium text-white transition-colors"
                      >
                        <span>Try Another Account</span>
                      </button>
                    </>
                  ) : undefined
                }
              />
            )}
          </AnimatePresence>

          {/* Hairline-Ruled Mono Metadata Row */}
          <div className="border-t border-b border-white/10 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 kw-mono text-white/75">
            <span>{publicConfig.academicTermLabel}</span>
            <span className="tabular-nums">
              {publicConfig.activeBatchCount} Active Batches
            </span>
          </div>

          {/* Bold Uppercase Poster Headline — grouped per word so words never break mid-character */}
          <h1
            aria-label={HERO_HEADLINE}
            className="font-bold uppercase text-white text-[clamp(2.35rem,9.6vw,7.75rem)] leading-[0.9] tracking-[-0.03em]"
          >
            {HERO_WORDS.map((word, wIdx) => (
              <span key={word} className="inline-flex flex-nowrap items-baseline">
                {Array.from(word).map((char) => {
                  const delayMs = reducedMotion ? 0 : glyphIndex * 24;
                  glyphIndex += 1;
                  return (
                    <span
                      key={`${word}_${glyphIndex}`}
                      aria-hidden="true"
                      style={{ transitionDelay: `${delayMs}ms` }}
                      className={`kw-hero-glyph ${heroVisible ? 'kw-hero-glyph--visible' : ''}`}
                    >
                      {char}
                    </span>
                  );
                })}
                {wIdx < HERO_WORDS.length - 1 && (
                  <span className="inline-block w-[0.26em]" aria-hidden="true">
                    &nbsp;
                  </span>
                )}
              </span>
            ))}
          </h1>

          {/* Concise Copy + Sign-In Actions */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-1">
            <p className="max-w-[38ch] text-[14.5px] sm:text-[15px] leading-[1.6] font-light text-white/80">
              Cohort project reviews, student submissions, and multi-faculty grading in one workspace.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-stretch md:items-center gap-3 sm:gap-4 w-full md:w-auto shrink-0 md:pl-6">
              <button
                type="button"
                disabled={authLoading}
                onClick={() =>
                  deploymentProjectId === 'loyola-pemp-staging'
                    ? setStaffModalOpen(true)
                    : void signInWithGoogle('faculty')
                }
                className="inline-flex items-center justify-center min-h-[48px] px-7 rounded-[11px] bg-[#0A84FF] hover:bg-[#0071E3] active:bg-[#0066CC] text-white text-[13.5px] font-medium tracking-[-0.01em] transition-colors whitespace-nowrap w-full md:w-auto disabled:opacity-50"
              >
                Staff Google Sign In
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void signInWithGoogle('admin')}
                className="inline-flex items-center justify-center min-h-[48px] px-7 rounded-[11px] bg-transparent border border-white/20 hover:border-white/50 hover:bg-white/[0.05] text-white text-[13.5px] font-medium tracking-[-0.01em] transition-colors whitespace-nowrap w-full md:w-auto disabled:opacity-50"
              >
                Admin Google Sign In
              </button>
            </div>
          </div>

          {/* Staff sign-in popup — STAGING BUILD ONLY (modal with Google +
              plain email/password test login). Live build keeps the direct
              Google button behaviour above. */}
          {deploymentProjectId === 'loyola-pemp-staging' && (
            <AppleModal
              open={staffModalOpen}
              onClose={() => {
                setStaffModalOpen(false);
                setShowPassword(false);
              }}
              labelledBy="staff-login-title"
            >
              <div className="flex flex-col gap-4">
                <div>
                  <h2
                    id="staff-login-title"
                    className="text-[19px] font-semibold text-on-surface"
                  >
                    Staff Sign In
                  </h2>
                  <p className="text-[13px] text-text-secondary mt-1">
                    Use your college Google account, or the staging test account below.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void signInWithGoogle('faculty')}
                  className="inline-flex items-center justify-center min-h-[46px] px-5 rounded-[11px] bg-[#0A84FF] hover:bg-[#0071E3] text-white text-[13.5px] font-medium tracking-[-0.01em] transition-colors w-full disabled:opacity-50"
                >
                  Staff Google Sign In
                </button>

                <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
                  <span className="h-px flex-1 bg-white/[0.12]" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-white/[0.12]" />
                </div>

                <form
                  className="flex flex-col gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setStaffPwBusy(true);
                    try {
                      await signInWithPassword(staffEmail, staffPassword);
                    } finally {
                      setStaffPwBusy(false);
                    }
                  }}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
                    Staff test login (staging)
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    placeholder="Staff email"
                    className="w-full min-h-[44px] rounded-[10px] bg-black/50 border border-white/[0.12] px-3.5 py-2.5 text-[14px] text-on-surface placeholder:text-text-secondary"
                  />
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full min-h-[44px] rounded-[10px] bg-black/50 border border-white/[0.12] px-3.5 py-2.5 pr-12 text-[14px] text-on-surface placeholder:text-text-secondary"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[8px] text-text-secondary hover:text-on-surface transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-[18px] h-[18px]" />
                      ) : (
                        <Eye className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={staffPwBusy || authLoading}
                    className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-[10px] bg-[#0A84FF] hover:bg-[#0071E3] text-white text-[13.5px] font-medium transition-colors disabled:opacity-50"
                  >
                    {staffPwBusy ? 'Signing in…' : 'Staff Sign In'}
                  </button>
                </form>
              </div>
            </AppleModal>
          )}
        </section>
      </main>
    </div>
  );
}
