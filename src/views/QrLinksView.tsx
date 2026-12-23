import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Maximize2,
  Power,
  RefreshCw,
} from 'lucide-react';
import { AppleModal } from '../components/AppleModal';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { usePortal } from '../context/PortalContext';
import { formatFirebaseError } from '../firebase';

export function QrLinksView() {
  const {
    activeBatch,
    reviews,
    linkTokens,
    configureBatchQrLink,
    navigate,
    showToast,
  } = usePortal();

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const batchTokenDoc = useMemo(
    () =>
      activeBatch
        ? linkTokens.find((t) => t.token === activeBatch.registrationLinkToken) ?? null
        : null,
    [activeBatch, linkTokens]
  );

  const currentReviewId = useMemo(() => {
    if (!activeBatch) return '';
    const candidate =
      activeBatch.activeQrReviewId ||
      (batchTokenDoc?.mode === 'review' ? batchTokenDoc.reviewId : '') ||
      reviews.find((r) => r.submissionLinkOpen)?.id ||
      '';
    return reviews.some((r) => r.id === candidate) ? candidate : '';
  }, [activeBatch, batchTokenDoc, reviews]);

  const [selectedTarget, setSelectedTarget] = useState<string>(
    currentReviewId || 'registration'
  );

  useEffect(() => {
    setSelectedTarget(currentReviewId || 'registration');
  }, [currentReviewId]);

  if (!activeBatch) return null;

  const base = `${window.location.origin}${window.location.pathname}`;
  const singleQrUrl = `${base}?link=${encodeURIComponent(activeBatch.registrationLinkToken)}`;

  const activeTargetReview =
    selectedTarget !== 'registration'
      ? reviews.find((r) => r.id === selectedTarget) ?? null
      : null;
  const activeTargetLabel = activeTargetReview
    ? activeTargetReview.title
    : 'Registration Only';

  const handleCopy = () => {
    void navigator.clipboard.writeText(singleQrUrl);
    setCopied(true);
    showToast('Batch QR link copied', 'success');
    window.setTimeout(() => setCopied(false), 2000);
  };

  const applyConfig = async (params: {
    isOpen: boolean;
    target: string;
    regenerateToken?: boolean;
  }) => {
    setBusy(true);
    try {
      await configureBatchQrLink(activeBatch.id, {
        isOpen: params.isOpen,
        mode: params.target === 'registration' ? 'registration' : 'review',
        reviewId: params.target === 'registration' ? undefined : params.target,
        regenerateToken: params.regenerateToken,
      });
    } catch (err) {
      showToast(formatFirebaseError(err, 'Failed to update Batch QR settings.'), 'warning');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <AnimatedBackButton
          label={`Back to ${activeBatch.name}`}
          compactLabel="Back"
          onClick={() => navigate('batch-overview')}
          className="mb-2 min-h-[36px] px-3 text-[12.5px]"
        />
        <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface">
          Single Batch QR
        </h1>
        <p className="text-[13.5px] text-text-secondary mt-0.5 max-w-xl">
          One permanent QR code for {activeBatch.name}. Switch its active window below without changing the QR.
        </p>
      </div>

      {/* Single Batch QR Control + Live QR Preview */}
      <section className="apple-card rounded-[20px] p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-center">
        <div className="lg:col-span-8 flex flex-col gap-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-2 text-[13px] font-medium text-text-secondary">
                <span>{activeBatch.name}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    activeBatch.registrationLinkOpen
                      ? 'text-success font-semibold'
                      : 'text-text-secondary font-semibold'
                  }
                >
                  {activeBatch.registrationLinkOpen ? 'ON' : 'OFF'}
                </span>
              </div>
              <h2 className="text-[19px] font-semibold text-on-surface truncate">
                {activeBatch.registrationLinkOpen
                  ? `Serving: ${activeTargetLabel}`
                  : `Paused (${activeTargetLabel} selected)`}
              </h2>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyConfig({
                  isOpen: !activeBatch.registrationLinkOpen,
                  target: selectedTarget,
                })
              }
              className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                activeBatch.registrationLinkOpen
                  ? 'bg-danger/20 text-danger border border-danger/30 hover:bg-danger/30'
                  : 'apple-btn-primary'
              } ${busy || activeBatch.registrationLinkOpen ? 'halo-btn-running' : ''}`}
            >
              <Power className="w-4 h-4" />
              <span>{activeBatch.registrationLinkOpen ? 'Turn OFF' : 'Turn ON'}</span>
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="batch-qr-target-select"
              className="text-[13.5px] font-medium text-on-surface"
            >
              Active Window for This QR
            </label>
            <select
              id="batch-qr-target-select"
              disabled={busy}
              value={selectedTarget}
              onChange={(e) => {
                const nextTarget = e.target.value;
                setSelectedTarget(nextTarget);
                void applyConfig({
                  isOpen: activeBatch.registrationLinkOpen,
                  target: nextTarget,
                });
              }}
              className="w-full rounded-[11px] bg-black/45 border border-white/[0.14] px-3.5 py-2.5 text-[14px] text-on-surface"
            >
              <option value="registration">Registration Only (Mobile &amp; Guide Setup)</option>
              {reviews.map((rev) => (
                <option key={rev.id} value={rev.id}>
                  {rev.title} ({rev.scheduledDate || 'Unscheduled'})
                </option>
              ))}
            </select>
            <p className="text-[12px] text-text-secondary">
              {selectedTarget === 'registration'
                ? 'Unregistered students verify mobile number and select their batch guide.'
                : `Unregistered students complete one-step verification first, then open ${activeTargetLabel} immediately.`}
            </p>
            {reviews.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('reviews-builder')}
                className="text-[12.5px] font-medium text-[#0A84FF] hover:underline self-start mt-1"
              >
                Create Reviews in Reviews &amp; Forms →
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-2 border-t border-white/[0.08]">
            <code className="text-[12px] font-mono text-text-secondary bg-black/45 border border-white/[0.08] px-3 py-2 rounded-[10px] truncate">
              {singleQrUrl}
            </code>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopy}
                className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-success" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>

              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] text-[13px] font-medium whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-4 h-4" />
                <span>Full Screen QR</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void applyConfig({
                    isOpen: activeBatch.registrationLinkOpen,
                    target: selectedTarget,
                    regenerateToken: true,
                  })
                }
                title="Generate a new link token (replaces old QR)"
                className="apple-btn-secondary inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-[10px] text-[13px] font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Regenerate</span>
              </button>
            </div>
          </div>
        </div>

        {/* Inline Single Scannable QR Preview */}
        <div className="lg:col-span-4 flex flex-col items-center justify-center gap-3 lg:border-l lg:border-white/[0.08] lg:pl-6">
          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            title="Click to enlarge QR code"
            className="p-4 rounded-[18px] bg-white hover:scale-[1.01] transition-transform cursor-pointer"
          >
            <QRCodeSVG value={singleQrUrl} size={184} includeMargin={false} />
          </button>
          <span className="text-[12px] text-text-secondary text-center">
            {activeBatch.registrationLinkOpen
              ? `Active · ${activeTargetLabel}`
              : 'Turn ON above before sharing'}
          </span>
        </div>
      </section>

      <AppleModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        labelledBy="qr-modal-title"
      >
        <div className="flex flex-col items-center text-center gap-4">
          <h2 id="qr-modal-title" className="text-[18px] font-semibold text-on-surface">
            {activeBatch.name} · Batch QR
          </h2>
          <span
            className={`text-[12.5px] font-semibold ${
              activeBatch.registrationLinkOpen ? 'text-success' : 'text-warning'
            }`}
          >
            {activeBatch.registrationLinkOpen
              ? `ON · Serving ${activeTargetLabel}`
              : 'OFF · Turn ON before sharing with students'}
          </span>
          <div className="p-4 rounded-[18px] bg-white">
            <QRCodeSVG value={singleQrUrl} size={240} includeMargin={false} />
          </div>
          <code className="text-[11px] font-mono text-text-secondary break-all">
            {singleQrUrl}
          </code>
        </div>
      </AppleModal>
    </div>
  );
}
