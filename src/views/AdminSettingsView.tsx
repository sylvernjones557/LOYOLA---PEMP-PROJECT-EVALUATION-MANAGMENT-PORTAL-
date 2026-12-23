import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { AnimatedBackButton } from '../components/ui/animated-back-button';
import { HaloPolishedNotification } from '../components/ui/halo-notification';
import { LoaderOne } from '../components/ui/unique-loader-components';
import { usePortal } from '../context/PortalContext';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function AdminSettingsView() {
  const {
    firebaseUser,
    activeBatch,
    adminEmail,
    pendingAdminInviteEmail,
    adminAccessLoading,
    sendAdminInvite,
    cancelAdminInvite,
    goBack,
  } = usePortal();

  const [inviteEmail, setInviteEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const signedInEmail = (firebaseUser?.email ?? '').trim().toLowerCase();
  const currentAdminEmail = adminEmail.trim().toLowerCase();
  const isCurrentAdmin = !!signedInEmail && signedInEmail === currentAdminEmail;

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const email = inviteEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setError('Enter a valid Google email address.');
      return;
    }
    if (email === currentAdminEmail) {
      setError('That email is already the current admin.');
      return;
    }
    setSending(true);
    try {
      await sendAdminInvite(email);
      setInviteEmail('');
      setNotice(
        `Invitation saved for ${email}. They become the sole admin when they sign in with Google.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send the invitation. Try again.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleCancelInvite = async () => {
    setError(null);
    setNotice(null);
    setCancelling(true);
    try {
      await cancelAdminInvite();
      setNotice('Pending invitation cancelled.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to cancel the invitation. Try again.'
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[12.5px] font-medium text-[#0A84FF]">
            Access Control
          </span>
          <h1 className="text-[23px] sm:text-[26px] font-semibold tracking-[-0.025em] text-on-surface mt-0.5">
            Admin Settings
          </h1>
          <p className="text-[13.5px] text-text-secondary max-w-2xl">
            Manage the active administrator account and transfer admin access.
          </p>
        </div>

        <AnimatedBackButton
          label={`Back to ${activeBatch ? activeBatch.name : 'All Batches'}`}
          compactLabel="Back"
          onClick={goBack}
          className="min-h-[38px] px-3.5 text-[13px]"
        />
      </div>

      {/* Current single admin */}
      <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0A84FF]" />
            <h2 className="text-[16px] font-semibold text-on-surface">Current Admin</h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#0A84FF]/10 border border-[#0A84FF]/25 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0A84FF]">
            <Lock className="w-3 h-3" />
            SINGLE SEAT
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="apple-surface-inset rounded-[12px] px-3.5 py-2.5">
            <span className="block text-[11px] uppercase tracking-wide text-text-secondary">
              Authorized Admin
            </span>
            <span className="block font-mono text-[13px] text-on-surface truncate mt-0.5">
              {adminAccessLoading ? '…' : adminEmail}
            </span>
          </div>
          <div className="apple-surface-inset rounded-[12px] px-3.5 py-2.5">
            <span className="block text-[11px] uppercase tracking-wide text-text-secondary">
              Signed In As
            </span>
            <span className="block font-mono text-[13px] text-on-surface truncate mt-0.5">
              {signedInEmail || '—'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div
            className={`text-[12.5px] inline-flex items-center gap-1.5 ${
              isCurrentAdmin ? 'text-success' : 'text-warning'
            }`}
          >
            {isCurrentAdmin ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {isCurrentAdmin ? 'Verified admin session' : 'Read-only session'}
            </span>
          </div>
          <div className="text-[12px] text-text-secondary">
            Pending invite:{' '}
            <span className="font-mono text-on-surface">
              {pendingAdminInviteEmail || 'None'}
            </span>
          </div>
        </div>
      </section>

      {/* Transfer / invite */}
      <section className="apple-card rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start gap-2.5">
          <Send className="w-4 h-4 text-[#0A84FF] shrink-0 mt-1" />
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">Transfer Admin Seat</h2>
            <p className="text-[12.5px] text-text-secondary">
              Once the invited Google account signs in as Admin, your admin access transfers immediately.
            </p>
          </div>
        </div>

        {adminAccessLoading ? (
          <div className="apple-surface-inset rounded-[14px] p-6 flex items-center justify-center">
            <LoaderOne />
          </div>
        ) : !isCurrentAdmin ? (
          <p className="text-[12.5px] text-warning inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Only the current admin can transfer the admin seat.
          </p>
        ) : pendingAdminInviteEmail ? (
          <div className="apple-surface-inset rounded-[14px] px-4 py-3.5 flex flex-col gap-3 border border-[#0A84FF]/25">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="min-w-0 inline-flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#0A84FF] shrink-0" />
                <span className="min-w-0">
                  <span className="block font-mono text-[13.5px] text-on-surface truncate">
                    {pendingAdminInviteEmail}
                  </span>
                  <span className="block text-[11.5px] text-text-secondary">
                    Waiting for Google sign-in
                  </span>
                </span>
              </span>
              <button
                type="button"
                onClick={() => void handleCancelInvite()}
                disabled={cancelling}
                className="apple-btn-secondary min-h-[40px] px-3.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-40"
              >
                {cancelling ? (
                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Cancel Invite</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSendInvite(e)} className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="new.admin@gmail.com"
                autoComplete="off"
                spellCheck={false}
                className="flex-1 w-full rounded-[11px] bg-black/45 border border-white/[0.12] px-3.5 py-2.5 text-[13.5px] font-mono text-on-surface min-h-[42px]"
              />
              <button
                type="submit"
                disabled={sending}
                className="apple-btn-primary min-h-[42px] px-5 rounded-[11px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-40"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 motion-safe:animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>Send Admin Invite</span>
              </button>
            </div>
          </form>
        )}

        <AnimatePresence mode="wait">
          {error && (
            <HaloPolishedNotification
              key={`err_${error}`}
              rimVariant="destructive"
              politeness="alert"
              slideFrom="top"
              leadingIcon={<AlertTriangle className="w-4 h-4 text-[#fb7185]" />}
              title="Unable to Update Invite"
              description={error}
              onDismiss={() => setError(null)}
            />
          )}
          {notice && !error && (
            <HaloPolishedNotification
              key={`notice_${notice}`}
              rimVariant="success"
              politeness="status"
              slideFrom="top"
              leadingIcon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              title="Invitation Updated"
              description={notice}
              onDismiss={() => setNotice(null)}
            />
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
