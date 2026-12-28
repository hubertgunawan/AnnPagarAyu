import {
  DEFAULT_GUEST_BOOK_SHARE_OPTIONS,
  formatWIB,
  type GuestBookShareOptions,
  toWIBInputParts,
  wibDateTimeToUtcIso,
} from '@ann/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  EventGuestBookShareResponse,
  GuestBookShareRecord,
  GuestBookShareStatus,
} from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { ErrorBlock, LoadingBlock } from './StateBlocks';
import { StatusBadge } from './StatusBadge';

interface GuestBookShareModalProps {
  open: boolean;
  eventId: string;
  eventName: string;
  onClose: () => void;
  onStatusChange?: (status: GuestBookShareStatus | null) => void;
}

function shareStatusTone(status: GuestBookShareStatus) {
  if (status === 'active') return 'seated';
  if (status === 'expired') return 'warning';
  return 'danger';
}

function shareStatusLabel(status: GuestBookShareStatus) {
  if (status === 'active') return 'Active';
  if (status === 'expired') return 'Expired';
  return 'Disabled';
}

function copyTextFallback(text: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function GuestBookShareModal({
  open,
  eventId,
  eventName,
  onClose,
  onStatusChange,
}: GuestBookShareModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [eventAt, setEventAt] = useState<string | null>(null);
  const [defaultExpiresAt, setDefaultExpiresAt] = useState<string | null>(null);
  const [share, setShare] = useState<GuestBookShareRecord | null>(null);

  const [options, setOptions] = useState<GuestBookShareOptions>({
    ...DEFAULT_GUEST_BOOK_SHARE_OPTIONS,
  });
  const [noExpiry, setNoExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState('');
  const [expiryTime, setExpiryTime] = useState('23:59');

  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const syncFormFromShare = useCallback(
    (nextShare: GuestBookShareRecord | null, fallbackExpiryIso: string) => {
      if (nextShare) {
        setOptions({ ...nextShare.options });
        if (nextShare.expiresAt) {
          const parts = toWIBInputParts(nextShare.expiresAt);
          setNoExpiry(false);
          setExpiryDate(parts.date);
          setExpiryTime(parts.time);
        } else {
          setNoExpiry(true);
          const parts = toWIBInputParts(fallbackExpiryIso);
          setExpiryDate(parts.date);
          setExpiryTime(parts.time);
        }
      } else {
        setOptions({ ...DEFAULT_GUEST_BOOK_SHARE_OPTIONS });
        const parts = toWIBInputParts(fallbackExpiryIso);
        setNoExpiry(false);
        setExpiryDate(parts.date);
        setExpiryTime(parts.time);
      }
    },
    []
  );

  const loadShare = useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    setError(null);
    setActionError(null);
    setFeedback(null);
    setCopied(false);
    try {
      const res = await apiFetch<EventGuestBookShareResponse>(
        `/api/events/${eventId}/guest-book-share`
      );
      setEventAt(res.event.eventAt);
      setDefaultExpiresAt(res.defaultExpiresAt);
      setShare(res.share);
      syncFormFromShare(res.share, res.defaultExpiresAt);
      onStatusChange?.(res.share ? res.share.status : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load share link settings.');
    } finally {
      setLoading(false);
    }
  }, [eventId, onStatusChange, syncFormFromShare]);

  useEffect(() => {
    if (!open || !eventId) return;
    void loadShare();
  }, [open, eventId, loadShare]);

  const fullShareUrl = useMemo(() => {
    if (!share) return '';
    return `${window.location.origin}${share.sharePath}`;
  }, [share]);

  const computedExpiryIso = useMemo((): { value: string | null; error?: string } => {
    if (noExpiry) return { value: null };
    if (!expiryDate || !expiryTime) {
      return { value: null, error: 'Select both expiration date and time (WIB).' };
    }
    try {
      return { value: wibDateTimeToUtcIso(expiryDate, expiryTime) };
    } catch (err) {
      return {
        value: null,
        error: err instanceof Error ? err.message : 'Invalid expiration date or time.',
      };
    }
  }, [noExpiry, expiryDate, expiryTime]);

  const isDirty = useMemo(() => {
    if (!share) return false;
    const optionsChanged =
      options.showPhotos !== share.options.showPhotos ||
      options.showAngpao !== share.options.showAngpao ||
      options.showPhone !== share.options.showPhone;

    if (optionsChanged) return true;
    if (noExpiry !== (share.expiresAt === null)) return true;
    if (noExpiry || !share.expiresAt) return false;
    const savedParts = toWIBInputParts(share.expiresAt);
    return expiryDate !== savedParts.date || expiryTime !== savedParts.time;
  }, [share, options, noExpiry, expiryDate, expiryTime]);

  async function handleCopy() {
    if (!fullShareUrl) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      ok = true;
    } catch {
      ok = copyTextFallback(fullShareUrl);
    }
    if (ok) {
      setCopied(true);
      setActionError(null);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setActionError('Unable to copy automatically. Select the URL field and copy manually.');
    }
  }

  function applyExpiryPreset(iso: string) {
    const parts = toWIBInputParts(iso);
    setNoExpiry(false);
    setExpiryDate(parts.date);
    setExpiryTime(parts.time);
    setFeedback(null);
  }

  function handleExtend30Days() {
    const baseMs =
      !noExpiry && !computedExpiryIso.error && computedExpiryIso.value
        ? Math.max(Date.now(), new Date(computedExpiryIso.value).getTime())
        : Date.now();
    applyExpiryPreset(new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString());
  }

  async function handleCreate() {
    if (computedExpiryIso.error) {
      setActionError(computedExpiryIso.error);
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ share: GuestBookShareRecord }>(
        `/api/events/${eventId}/guest-book-share`,
        {
          method: 'POST',
          body: JSON.stringify({
            expiresAt: computedExpiryIso.value,
            options,
          }),
        }
      );
      setShare(res.share);
      if (defaultExpiresAt) {
        syncFormFromShare(res.share, defaultExpiresAt);
      }
      onStatusChange?.(res.share.status);
      setFeedback('Share link generated and ready to send.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate share link.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSettings() {
    if (computedExpiryIso.error) {
      setActionError(computedExpiryIso.error);
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ share: GuestBookShareRecord }>(
        `/api/events/${eventId}/guest-book-share`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            expiresAt: computedExpiryIso.value,
            options,
          }),
        }
      );
      setShare(res.share);
      if (defaultExpiresAt) {
        syncFormFromShare(res.share, defaultExpiresAt);
      }
      onStatusChange?.(res.share.status);
      setFeedback('Share link settings saved.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save share link settings.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(nextActive: boolean) {
    setSubmitting(true);
    setActionError(null);
    setFeedback(null);
    try {
      const res = nextActive
        ? await apiFetch<{ share: GuestBookShareRecord }>(
            `/api/events/${eventId}/guest-book-share`,
            {
              method: 'PATCH',
              body: JSON.stringify({ isActive: true }),
            }
          )
        : await apiFetch<{ share: GuestBookShareRecord }>(
            `/api/events/${eventId}/guest-book-share`,
            { method: 'DELETE' }
          );
      setShare(res.share);
      setConfirmRevoke(false);
      onStatusChange?.(res.share.status);
      setFeedback(nextActive ? 'Share link re-enabled.' : 'Share link disabled.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update share link status.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegenerate() {
    setSubmitting(true);
    setActionError(null);
    setFeedback(null);
    try {
      const payload: { expiresAt?: string | null } = {};
      if (!computedExpiryIso.error && share?.isExpired) {
        payload.expiresAt = computedExpiryIso.value;
      }
      const res = await apiFetch<{ share: GuestBookShareRecord }>(
        `/api/events/${eventId}/guest-book-share/regenerate`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setShare(res.share);
      setConfirmRegenerate(false);
      setCopied(false);
      onStatusChange?.(res.share.status);
      setFeedback('New link generated. The previous link no longer works.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to regenerate share link.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Share Guest Book with Bride"
        subtitle={eventName}
        maxWidthClass="max-w-xl"
      >
        {loading ? (
          <LoadingBlock label="Loading share link settings..." />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void loadShare()} />
        ) : (
          <div className="space-y-5">
            {actionError && (
              <div
                role="alert"
                className="rounded-lg border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-xs font-medium text-status-danger"
              >
                {actionError}
              </div>
            )}
            {feedback && (
              <div
                role="status"
                className="rounded-lg border border-status-seated/30 bg-status-seated-bg px-3.5 py-2.5 text-xs font-medium text-status-seated"
              >
                {feedback}
              </div>
            )}

            {share ? (
              <div className="rounded-xl border border-sand bg-surface-container p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      label={shareStatusLabel(share.status)}
                      tone={shareStatusTone(share.status)}
                    />
                    <span className="text-xs text-on-surface-variant">
                      {share.expiresAt
                        ? `Expires ${formatWIB(share.expiresAt)}`
                        : 'No expiration date'}
                    </span>
                  </div>
                  <span className="text-[11px] text-outline">One secret link per event</span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    readOnly
                    value={fullShareUrl}
                    aria-label="Bride guest book share URL"
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs text-inverse-surface font-medium select-all"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface shrink-0"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                      {copied ? 'check' : 'content_copy'}
                    </span>
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a
                    href={share.sharePath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-inverse-surface underline underline-offset-2"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[15px]">
                      open_in_new
                    </span>
                    Open Preview
                  </a>
                  <span className="text-[11px] text-on-surface-variant">
                    Read-only. Staff details and payments are always hidden.
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-sand bg-surface-container p-4 space-y-1.5">
                <p className="text-sm font-semibold text-inverse-surface">
                  No share link created yet
                </p>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Generate one secret, read-only link for the bride to view arrivals, search guests,
                  export CSV, print, and download photos without creating an account.
                </p>
                {eventAt && defaultExpiresAt && (
                  <p className="text-[11px] text-outline pt-1">
                    Default expiry is 30 days after the event ({formatWIB(defaultExpiresAt)}).
                  </p>
                )}
              </div>
            )}

            {/* Visibility toggles */}
            <fieldset className="space-y-2.5">
              <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                Visible Fields
              </legend>
              <label
                htmlFor="share-opt-photos"
                className="flex items-start gap-3 rounded-lg border border-sand bg-surface-container-lowest p-3 hover:border-secondary transition-colors"
              >
                <input
                  id="share-opt-photos"
                  type="checkbox"
                  checked={options.showPhotos}
                  onChange={(e) => {
                    setOptions((prev) => ({ ...prev, showPhotos: e.target.checked }));
                    setFeedback(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-sand accent-inverse-surface"
                />
                <div>
                  <span className="block text-sm font-semibold text-inverse-surface">
                    Show guest photos
                  </span>
                  <span className="block text-xs text-on-surface-variant">
                    Enables photo thumbnails, gallery view, lightbox, and individual photo downloads.
                  </span>
                </div>
              </label>

              <label
                htmlFor="share-opt-angpao"
                className="flex items-start gap-3 rounded-lg border border-sand bg-surface-container-lowest p-3 hover:border-secondary transition-colors"
              >
                <input
                  id="share-opt-angpao"
                  type="checkbox"
                  checked={options.showAngpao}
                  onChange={(e) => {
                    setOptions((prev) => ({ ...prev, showAngpao: e.target.checked }));
                    setFeedback(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-sand accent-inverse-surface"
                />
                <div>
                  <span className="block text-sm font-semibold text-inverse-surface">
                    Show angpao records
                  </span>
                  <span className="block text-xs text-on-surface-variant">
                    Displays angpao, cingciu, and no angpao tags, summary counts, and CSV column.
                  </span>
                </div>
              </label>

              <label
                htmlFor="share-opt-phone"
                className="flex items-start gap-3 rounded-lg border border-sand bg-surface-container-lowest p-3 hover:border-secondary transition-colors"
              >
                <input
                  id="share-opt-phone"
                  type="checkbox"
                  checked={options.showPhone}
                  onChange={(e) => {
                    setOptions((prev) => ({ ...prev, showPhone: e.target.checked }));
                    setFeedback(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-sand accent-inverse-surface"
                />
                <div>
                  <span className="block text-sm font-semibold text-inverse-surface">
                    Show guest phone numbers
                  </span>
                  <span className="block text-xs text-on-surface-variant">
                    Off by default to keep guest contact numbers private if the link is forwarded.
                  </span>
                </div>
              </label>
            </fieldset>

            {/* Expiration controls */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  Expiration (WIB)
                </p>
                <label
                  htmlFor="share-no-expiry"
                  className="inline-flex items-center gap-2 text-xs font-medium text-inverse-surface"
                >
                  <input
                    id="share-no-expiry"
                    type="checkbox"
                    checked={noExpiry}
                    onChange={(e) => {
                      setNoExpiry(e.target.checked);
                      setFeedback(null);
                    }}
                    className="h-4 w-4 rounded border-sand accent-inverse-surface"
                  />
                  No expiration
                </label>
              </div>

              {!noExpiry && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="share-expiry-date"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        Date
                      </label>
                      <input
                        id="share-expiry-date"
                        type="date"
                        value={expiryDate}
                        onChange={(e) => {
                          setExpiryDate(e.target.value);
                          setFeedback(null);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="share-expiry-time"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        Time (WIB)
                      </label>
                      <input
                        id="share-expiry-time"
                        type="time"
                        value={expiryTime}
                        onChange={(e) => {
                          setExpiryTime(e.target.value);
                          setFeedback(null);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExtend30Days}
                      className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:bg-surface-container-high"
                    >
                      +30 Days
                    </button>
                    {defaultExpiresAt && (
                      <button
                        type="button"
                        onClick={() => applyExpiryPreset(defaultExpiresAt)}
                        className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:bg-surface-container-high"
                      >
                        Reset to Event + 30 Days
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer actions */}
            <div className="pt-3 border-t border-sand flex flex-wrap items-center justify-between gap-2.5">
              {share ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(true)}
                      disabled={submitting}
                      className="min-h-[40px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary disabled:opacity-50"
                    >
                      Regenerate Link
                    </button>
                    {share.isActive ? (
                      <button
                        type="button"
                        onClick={() => setConfirmRevoke(true)}
                        disabled={submitting}
                        className="min-h-[40px] px-3.5 rounded-lg border border-status-danger/30 bg-status-danger-bg text-xs font-semibold text-status-danger hover:bg-status-danger hover:text-white disabled:opacity-50 transition-colors"
                      >
                        Disable Link
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(true)}
                        disabled={submitting}
                        className="min-h-[40px] px-3.5 rounded-lg border border-status-seated/30 bg-status-seated-bg text-xs font-semibold text-status-seated hover:bg-status-seated hover:text-white disabled:opacity-50 transition-colors"
                      >
                        Re-enable Link
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleSaveSettings()}
                    disabled={submitting || !isDirty}
                    className="min-h-[42px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface disabled:opacity-50"
                  >
                    {submitting ? 'Saving...' : 'Save Settings'}
                  </button>
                </>
              ) : (
                <div className="w-full flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface hover:border-inverse-surface"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreate()}
                    disabled={submitting}
                    className="min-h-[42px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface disabled:opacity-50"
                  >
                    {submitting ? 'Generating...' : 'Generate Share Link'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmRegenerate}
        onClose={() => setConfirmRegenerate(false)}
        onConfirm={() => void handleRegenerate()}
        title="Regenerate share link?"
        description="The previous share link will stop working immediately. Anyone opening the old link will see an invalid link message, and you will need to send the new link to the bride."
        confirmLabel="Regenerate Link"
        destructive
        loading={submitting}
      />

      <ConfirmDialog
        open={confirmRevoke}
        onClose={() => setConfirmRevoke(false)}
        onConfirm={() => void handleToggleActive(false)}
        title="Disable share link?"
        description="The bride will no longer be able to open the guest book with this link until you re-enable it or generate a new link."
        confirmLabel="Disable Link"
        destructive
        loading={submitting}
      />
    </>
  );
}
