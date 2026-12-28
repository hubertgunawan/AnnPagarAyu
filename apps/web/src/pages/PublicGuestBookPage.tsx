import {
  ANGPAO_TYPES,
  type CmsContactContent,
  formatWIB,
  formatWIBDate,
  formatWIBTime,
  GUEST_TAGS,
} from '@ann/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { guestTagTone, StatusBadge } from '../components/admin/StatusBadge';
import {
  ANGPAO_TYPE_LABELS,
  EVENT_TYPE_LABELS,
  type PublicGuestArrivalStatus,
  type PublicGuestBookErrorDetails,
  type PublicGuestBookGuest,
  type PublicGuestBookResponse,
} from '../lib/adminTypes';

const POLL_INTERVAL_MS = 25000;

function buildWhatsAppHref(rawNumber: string): string | null {
  const digits = rawNumber.replace(/[^\d]/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}`;
}

function arrivalStatusMeta(status: PublicGuestArrivalStatus): {
  label: string;
  tone: 'seated' | 'warning' | 'neutral';
} {
  if (status === 'arrived') return { label: 'Arrived', tone: 'seated' };
  if (status === 'partial') return { label: 'Partial', tone: 'warning' };
  return { label: 'Not Yet', tone: 'neutral' };
}

function formatQueue(num: number | null): string {
  return num !== null ? `#${String(num).padStart(3, '0')}` : '-';
}

function ContactLinksRow({ contact }: { contact: CmsContactContent | null }) {
  if (!contact) return null;
  const waHref = contact.whatsapp ? buildWhatsAppHref(contact.whatsapp) : null;
  const phoneHref = contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, '')}` : null;
  const hasAny = Boolean(waHref || phoneHref || contact.email || contact.instagramUrl);
  if (!hasAny) return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-2.5">
      {waHref && (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            chat
          </span>
          WhatsApp
        </a>
      )}
      {phoneHref && (
        <a
          href={phoneHref}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface text-xs font-semibold hover:border-secondary transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            call
          </span>
          {contact.phone}
        </a>
      )}
      {contact.email && (
        <a
          href={`mailto:${contact.email}`}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface text-xs font-semibold hover:border-secondary transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            mail
          </span>
          Email
        </a>
      )}
      {contact.instagramUrl && (
        <a
          href={contact.instagramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface text-xs font-semibold hover:border-secondary transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            photo_camera
          </span>
          {contact.instagramHandle || 'Instagram'}
        </a>
      )}
    </div>
  );
}

type TerminalErrorState = {
  code: 'NOT_FOUND' | 'REVOKED' | 'EXPIRED';
  message: string;
  contact: CmsContactContent | null;
};

const inputClass =
  'min-h-[44px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface placeholder:text-outline focus:border-secondary focus:outline-none';

export function PublicGuestBookPage() {
  const { token } = useParams<{ token: string }>();

  const [data, setData] = useState<PublicGuestBookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [terminalError, setTerminalError] = useState<TerminalErrorState | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [view, setView] = useState<'list' | 'gallery'>('list');
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [angpaoFilter, setAngpaoFilter] = useState('');
  const [lightboxGuestId, setLightboxGuestId] = useState<string | null>(null);

  const terminalStopRef = useRef(false);
  const hasLoadedRef = useRef(false);

  const fetchGuestBook = useCallback(
    async (mode: 'initial' | 'manual' | 'poll') => {
      if (!token) {
        terminalStopRef.current = true;
        setTerminalError({
          code: 'NOT_FOUND',
          message: 'This guest book link is invalid or no longer available.',
          contact: null,
        });
        setLoading(false);
        return;
      }

      if (mode === 'initial') {
        setLoading(true);
        setNetworkError(null);
      } else if (mode === 'manual') {
        setRefreshing(true);
        setNetworkError(null);
      }

      try {
        const res = await fetch(
          `/api/public/guest-book/${encodeURIComponent(token)}`,
          { cache: 'no-store' }
        );

        if (res.status === 404 || res.status === 410) {
          let message = 'This guest book link is no longer available.';
          let details: PublicGuestBookErrorDetails | undefined;
          try {
            const body = (await res.json()) as {
              error?: string;
              details?: PublicGuestBookErrorDetails;
            };
            if (body.error) message = body.error;
            details = body.details;
          } catch {
            // Keep default message if response body cannot be parsed.
          }

          terminalStopRef.current = true;
          const fallbackCode = res.status === 404 ? 'NOT_FOUND' : 'EXPIRED';
          setTerminalError({
            code: details?.code ?? fallbackCode,
            message,
            contact: details?.contact ?? null,
          });
          setData(null);
          setNetworkError(null);
          return;
        }

        if (!res.ok) {
          let message = `Unable to load guest book (${res.status}).`;
          try {
            const body = (await res.json()) as { error?: string };
            if (body.error) message = body.error;
          } catch {
            // Keep status message.
          }
          if (mode !== 'poll' || !hasLoadedRef.current) {
            setNetworkError(message);
          }
          return;
        }

        const payload = (await res.json()) as PublicGuestBookResponse;
        terminalStopRef.current = false;
        hasLoadedRef.current = true;
        setData(payload);
        setTerminalError(null);
        setNetworkError(null);
      } catch {
        if (mode !== 'poll' || !hasLoadedRef.current) {
          setNetworkError('Could not reach the server. Check your connection and try again.');
        }
      } finally {
        if (mode === 'initial') setLoading(false);
        if (mode === 'manual') setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    terminalStopRef.current = false;
    hasLoadedRef.current = false;
    void fetchGuestBook('initial');
  }, [fetchGuestBook]);

  // Keep page title aligned with current event or error state.
  useEffect(() => {
    if (data?.event.name) {
      document.title = `${data.event.name} Guest Book | Ann Pagar Ayu`;
    } else if (terminalError) {
      document.title = 'Guest Book Unavailable | Ann Pagar Ayu';
    } else {
      document.title = 'Guest Book | Ann Pagar Ayu';
    }
  }, [data?.event.name, terminalError]);

  // Light background polling while tab is visible; stops on 404/410.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (terminalStopRef.current) return;
      if (document.visibilityState !== 'visible') return;
      void fetchGuestBook('poll');
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [fetchGuestBook]);

  // Reset hidden-option filters if admin turns options off live.
  useEffect(() => {
    if (!data) return;
    if (!data.share.options.showPhotos && view === 'gallery') {
      setView('list');
      setLightboxGuestId(null);
    }
    if (!data.share.options.showAngpao && angpaoFilter) {
      setAngpaoFilter('');
    }
  }, [data, view, angpaoFilter]);

  const options = data?.share.options;
  const showPhotos = Boolean(options?.showPhotos);
  const showAngpao = Boolean(options?.showAngpao);
  const showPhone = Boolean(options?.showPhone);

  const filteredGuests = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();

    return data.rows.filter((g) => {
      if (tagFilter && g.tag !== tagFilter) return false;
      if (showAngpao && angpaoFilter) {
        if (angpaoFilter === 'none') {
          if (g.angpaoType !== null) return false;
        } else if (g.angpaoType !== angpaoFilter) {
          return false;
        }
      }
      if (statusFilter === 'arrived' && g.arrivalStatus !== 'arrived') return false;
      if (statusFilter === 'partial' && g.arrivalStatus !== 'partial') return false;
      if (statusFilter === 'not_arrived' && g.arrivalStatus !== 'not_arrived') return false;
      if (statusFilter === 'seated' && !g.seatedAt) return false;

      if (q) {
        const parts = [
          g.name,
          g.tableLabel ?? '',
          g.queueNumber !== null ? `#${String(g.queueNumber).padStart(3, '0')}` : '',
          g.tag,
          showPhone ? (g.phoneNumber ?? '') : '',
        ];
        if (!parts.join(' ').toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [data, search, tagFilter, statusFilter, angpaoFilter, showAngpao, showPhone]);

  const galleryGuests = useMemo(
    () => (showPhotos ? filteredGuests.filter((g) => g.hasPhoto && g.photoUrl) : []),
    [filteredGuests, showPhotos]
  );

  const activeLightboxIndex = useMemo(() => {
    if (!lightboxGuestId) return -1;
    return galleryGuests.findIndex((g) => g.id === lightboxGuestId);
  }, [galleryGuests, lightboxGuestId]);

  const lightboxGuest: PublicGuestBookGuest | null =
    activeLightboxIndex >= 0 ? galleryGuests[activeLightboxIndex] : null;

  useEffect(() => {
    if (!lightboxGuest) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxGuestId(null);
      } else if (e.key === 'ArrowLeft' && galleryGuests.length > 1) {
        const prevIdx = (activeLightboxIndex - 1 + galleryGuests.length) % galleryGuests.length;
        setLightboxGuestId(galleryGuests[prevIdx].id);
      } else if (e.key === 'ArrowRight' && galleryGuests.length > 1) {
        const nextIdx = (activeLightboxIndex + 1) % galleryGuests.length;
        setLightboxGuestId(galleryGuests[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxGuest, galleryGuests, activeLightboxIndex]);

  const hasFilters = Boolean(search.trim() || tagFilter || statusFilter || angpaoFilter);

  function clearFilters() {
    setSearch('');
    setTagFilter('');
    setStatusFilter('');
    setAngpaoFilter('');
  }

  async function handleExportCsv() {
    if (!token || !data) return;
    setExporting(true);
    setExportError(null);
    try {
      const params = new URLSearchParams({ format: 'csv' });
      if (tagFilter) params.set('tag', tagFilter);
      if (showAngpao && angpaoFilter) params.set('angpaoType', angpaoFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(
        `/api/public/guest-book/${encodeURIComponent(token)}?${params.toString()}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        let message = `CSV export failed (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          // Keep default status message.
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const safeSlug =
        data.event.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'event';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `guest-book-${safeSlug}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export CSV right now.');
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-container flex flex-col items-center justify-center px-6 py-16 text-center">
        <BrandLogo size="lg" />
        <p className="mt-8 text-sm font-medium text-on-surface-variant">
          Loading guest book...
        </p>
      </div>
    );
  }

  if (terminalError) {
    const title =
      terminalError.code === 'EXPIRED'
        ? 'This Guest Book Link Has Expired'
        : terminalError.code === 'REVOKED'
          ? 'This Guest Book Link Is Disabled'
          : 'Guest Book Link Not Found';
    const icon =
      terminalError.code === 'EXPIRED'
        ? 'schedule'
        : terminalError.code === 'REVOKED'
          ? 'link_off'
          : 'search_off';

    return (
      <div className="min-h-screen bg-surface-container flex flex-col">
        <header className="px-5 py-6 flex justify-center">
          <Link to="/" aria-label="Ann Pagar Ayu Home">
            <BrandLogo size="sm" />
          </Link>
        </header>
        <main className="flex-1 flex items-center justify-center px-5 pb-16">
          <div className="w-full max-w-md rounded-xl border border-sand bg-surface-container-low p-7 text-center space-y-5">
            <div className="mx-auto w-12 h-12 rounded-full bg-surface-container-high border border-sand flex items-center justify-center text-secondary">
              <span aria-hidden="true" className="material-symbols-outlined text-[24px]">
                {icon}
              </span>
            </div>
            <div className="space-y-2">
              <h1 className="font-headline font-bold text-xl text-inverse-surface">{title}</h1>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                {terminalError.message} Please contact Ann Pagar Ayu if you need a fresh link.
              </p>
            </div>
            <ContactLinksRow contact={terminalError.contact} />
            <div className="pt-2 border-t border-sand">
              <Link
                to="/"
                className="inline-flex items-center justify-center min-h-[44px] px-5 text-xs font-semibold text-secondary hover:text-inverse-surface underline underline-offset-4"
              >
                Visit Ann Pagar Ayu
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (networkError && !data) {
    return (
      <div className="min-h-screen bg-surface-container flex flex-col">
        <header className="px-5 py-6 flex justify-center">
          <BrandLogo size="sm" />
        </header>
        <main className="flex-1 flex items-center justify-center px-5 pb-16">
          <div className="w-full max-w-md rounded-xl border border-sand bg-surface-container-low p-7 text-center space-y-4">
            <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-status-danger">
              wifi_off
            </span>
            <h1 className="font-headline font-bold text-xl text-inverse-surface">
              Unable to Load Guest Book
            </h1>
            <p className="text-sm text-on-surface-variant">{networkError}</p>
            <button
              type="button"
              onClick={() => void fetchGuestBook('initial')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                refresh
              </span>
              Try Again
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!data) return null;

  const { event, share, summary, contact, generatedAt } = data;
  const kpiColumnsClass =
    showAngpao && showPhotos
      ? 'lg:grid-cols-4'
      : showAngpao || showPhotos
        ? 'lg:grid-cols-3'
        : 'lg:grid-cols-2';

  return (
    <div className="min-h-screen bg-surface-container flex flex-col text-on-surface">
      {/* Sticky Top Bar (hidden on print) */}
      <header className="no-print sticky top-0 z-30 bg-surface-container-low/95 backdrop-blur-sm border-b border-sand">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" aria-label="Ann Pagar Ayu Home" className="shrink-0">
            <BrandLogo size="sm" />
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden sm:inline text-xs text-outline tabular-nums mr-1">
              Updated {formatWIBTime(generatedAt)}
            </span>
            <button
              type="button"
              onClick={() => void fetchGuestBook('manual')}
              disabled={refreshing}
              aria-label="Refresh guest book"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary disabled:opacity-50"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                refresh
              </span>
              <span className="hidden sm:inline">{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exporting}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary disabled:opacity-50"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                download
              </span>
              <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                print
              </span>
              <span>Print</span>
            </button>
          </div>
        </div>
      </header>

      {/* Print-only Header */}
      <div className="print-only max-w-6xl w-full mx-auto px-6 pt-4 pb-4 border-b border-sand mb-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-secondary font-semibold">
              Ann Pagar Ayu
            </p>
            <h2 className="font-headline font-bold text-2xl text-inverse-surface mt-0.5">
              {event.name}
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {EVENT_TYPE_LABELS[event.type]} | {event.restaurantName} | {formatWIB(event.eventAt)}
            </p>
          </div>
          <p className="text-xs text-on-surface-variant tabular-nums shrink-0">
            Printed {formatWIB(new Date())}
          </p>
        </div>
      </div>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Editorial Event Header Card */}
        <section className="no-print rounded-xl border border-sand bg-surface-container-low p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-secondary">
                {EVENT_TYPE_LABELS[event.type]} Guest Book
              </p>
              <h1 className="font-headline font-extrabold text-2xl sm:text-4xl tracking-tight text-inverse-surface leading-tight">
                {event.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-on-surface-variant pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-[17px] text-secondary">
                    location_on
                  </span>
                  {event.restaurantName}
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span aria-hidden="true" className="material-symbols-outlined text-[17px] text-secondary">
                    calendar_today
                  </span>
                  {formatWIB(event.eventAt)}
                </span>
              </div>
            </div>

            <div className="text-left sm:text-right text-xs text-outline space-y-0.5 shrink-0">
              <p className="sm:hidden tabular-nums">Updated {formatWIBTime(generatedAt)}</p>
              <p>Read-only recap link</p>
              {share.expiresAt && (
                <p className="tabular-nums">Available until {formatWIBDate(share.expiresAt)}</p>
              )}
            </div>
          </div>
        </section>

        {(exportError || networkError) && (
          <div
            role="alert"
            className="no-print rounded-lg border border-status-danger/30 bg-status-danger-bg px-4 py-3 text-sm text-status-danger flex items-center justify-between gap-3"
          >
            <span>{exportError || networkError}</span>
            <button
              type="button"
              onClick={() => {
                setExportError(null);
                setNetworkError(null);
              }}
              className="text-xs font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI Summary Strip */}
        <section
          aria-label="Guest attendance summary"
          className={`grid grid-cols-1 sm:grid-cols-2 ${kpiColumnsClass} gap-3 print-avoid-break`}
        >
          <div className="rounded-xl border border-sand bg-surface-container-low p-5 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
              Arrived Pax
            </p>
            <p className="font-headline font-extrabold text-2xl text-inverse-surface tabular-nums">
              {summary.arrivedPax}
              <span className="text-base font-semibold text-outline"> / {summary.totalPax}</span>
            </p>
            <div
              role="progressbar"
              aria-valuenow={summary.arrivalPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Guest arrival percentage"
              className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden"
            >
              <div
                className="h-full bg-status-seated rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(0, summary.arrivalPercent))}%` }}
              />
            </div>
            <p className="text-xs text-on-surface-variant tabular-nums">
              {summary.arrivalPercent}% arrived | {summary.checkedInCount} checked in, {summary.walkInCount} walk-in
            </p>
          </div>

          <div className="rounded-xl border border-sand bg-surface-container-low p-5 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
              Seated Guests
            </p>
            <p className="font-headline font-extrabold text-2xl text-status-seated tabular-nums">
              {summary.seatedCount}
              <span className="text-base font-semibold text-outline"> / {summary.totalGuests}</span>
            </p>
            <p className="text-xs text-on-surface-variant tabular-nums">
              {summary.partialCount} partial arrival | {summary.notArrivedCount} awaiting
            </p>
          </div>

          {showAngpao && (
            <div className="rounded-xl border border-sand bg-surface-container-low p-5 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
                Gift Records
              </p>
              <p className="font-headline font-extrabold text-2xl text-inverse-surface tabular-nums">
                {summary.angpaoCount ?? 0}
                <span className="text-sm font-semibold text-outline"> Angpao</span>
              </p>
              <p className="text-xs text-on-surface-variant tabular-nums">
                {summary.cingciuCount ?? 0} Cingciu | {summary.noAngpaoCount ?? 0} No Angpao
              </p>
            </div>
          )}

          {showPhotos && (
            <div className="rounded-xl border border-sand bg-surface-container-low p-5 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
                Guest Photos
              </p>
              <p className="font-headline font-extrabold text-2xl text-inverse-surface tabular-nums">
                {summary.photoCount}
                <span className="text-sm font-semibold text-outline">
                  {' '}
                  {summary.photoCount === 1 ? 'photo' : 'photos'}
                </span>
              </p>
              <p className="text-xs text-on-surface-variant">
                Click any photo to view or download
              </p>
            </div>
          )}
        </section>

        {/* Filter & View Bar */}
        <section className="no-print rounded-xl border border-sand bg-surface-container-low p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Guest book display mode"
              className="inline-flex rounded-lg border border-sand bg-surface-container p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'list'}
                onClick={() => setView('list')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-semibold transition-colors ${
                  view === 'list'
                    ? 'bg-inverse-surface text-inverse-primary'
                    : 'text-on-surface hover:bg-surface-container-high'
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                  format_list_bulleted
                </span>
                Guest List
              </button>
              {showPhotos && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'gallery'}
                  onClick={() => setView('gallery')}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-semibold transition-colors ${
                    view === 'gallery'
                      ? 'bg-inverse-surface text-inverse-primary'
                      : 'text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                    photo_library
                  </span>
                  Photo Gallery
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <p className="text-xs font-medium text-on-surface-variant tabular-nums">
                Showing {filteredGuests.length} of {summary.totalGuests} guests
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-[36px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-secondary hover:text-inverse-surface hover:border-secondary"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              showAngpao ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            } gap-3`}
          >
            <div>
              <label htmlFor="pub-gb-search" className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                Search
              </label>
              <input
                id="pub-gb-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={showPhone ? 'Name, table, phone, #001...' : 'Name, table, #001...'}
                className={`${inputClass} w-full`}
              />
            </div>

            <div>
              <label htmlFor="pub-gb-tag" className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                Guest Tag
              </label>
              <select
                id="pub-gb-tag"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Tags</option>
                {GUEST_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pub-gb-status" className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                Arrival Status
              </label>
              <select
                id="pub-gb-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Guests</option>
                <option value="arrived">Arrived</option>
                <option value="partial">Partial Arrival</option>
                <option value="not_arrived">Not Yet Arrived</option>
                <option value="seated">Seated</option>
              </select>
            </div>

            {showAngpao && (
              <div>
                <label htmlFor="pub-gb-angpao" className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Angpao Type
                </label>
                <select
                  id="pub-gb-angpao"
                  value={angpaoFilter}
                  onChange={(e) => setAngpaoFilter(e.target.value)}
                  className={`${inputClass} w-full`}
                >
                  <option value="">All Types</option>
                  {ANGPAO_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ANGPAO_TYPE_LABELS[type]}
                    </option>
                  ))}
                  <option value="none">Not Recorded</option>
                </select>
              </div>
            )}
          </div>
        </section>

        {/* Main Content: Guest List or Photo Gallery */}
        {summary.totalGuests === 0 ? (
          <div className="rounded-xl border border-sand bg-surface-container-low p-10 text-center space-y-2">
            <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-secondary">
              menu_book
            </span>
            <h2 className="font-headline font-bold text-base text-inverse-surface">
              No guests recorded yet
            </h2>
            <p className="text-sm text-on-surface-variant">
              Guests will appear here as soon as they are added or checked in at the reception desk.
            </p>
          </div>
        ) : filteredGuests.length === 0 ? (
          <div className="rounded-xl border border-sand bg-surface-container-low p-10 text-center space-y-3">
            <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-secondary">
              filter_alt_off
            </span>
            <h2 className="font-headline font-bold text-base text-inverse-surface">
              No guests match your filters
            </h2>
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface"
            >
              Clear Filters
            </button>
          </div>
        ) : view === 'gallery' && showPhotos ? (
          galleryGuests.length === 0 ? (
            <div className="rounded-xl border border-sand bg-surface-container-low p-10 text-center space-y-2">
              <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-secondary">
                photo_library
              </span>
              <h2 className="font-headline font-bold text-base text-inverse-surface">
                No guest photos yet
              </h2>
              <p className="text-sm text-on-surface-variant">
                Photos taken during reception check-in will appear here automatically.
              </p>
            </div>
          ) : (
            <section
              aria-label="Guest photo gallery"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              {galleryGuests.map((guest) => (
                <article
                  key={guest.id}
                  className="rounded-xl border border-sand bg-surface-container-low overflow-hidden flex flex-col print-avoid-break"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxGuestId(guest.id)}
                    aria-label={`View photo of ${guest.name}`}
                    className="block w-full aspect-[4/3] bg-surface-container overflow-hidden"
                  >
                    <img
                      src={guest.photoUrl!}
                      alt={`Reception photo of ${guest.name}`}
                      width={480}
                      height={360}
                      loading="lazy"
                      className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                    />
                  </button>
                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-inverse-surface truncate">
                          {guest.name}
                        </h3>
                        <span className="text-xs font-bold text-secondary tabular-nums shrink-0">
                          {formatQueue(guest.queueNumber)}
                        </span>
                      </div>
                      <p className="text-xs text-on-surface-variant truncate mt-0.5">
                        {guest.tableLabel ? guest.tableLabel : 'Unassigned table'}
                      </p>
                    </div>
                    {guest.photoDownloadUrl && (
                      <a
                        href={guest.photoDownloadUrl}
                        download
                        className="no-print inline-flex items-center justify-center gap-1.5 min-h-[40px] w-full rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[15px]">
                          download
                        </span>
                        Download
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </section>
          )
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <section
              aria-label="Guest list"
              className="md:hidden print:hidden space-y-3"
            >
              {filteredGuests.map((guest) => {
                const statusInfo = arrivalStatusMeta(guest.arrivalStatus);
                return (
                  <article
                    key={guest.id}
                    className="rounded-xl border border-sand bg-surface-container-low p-4 space-y-3"
                  >
                    <div className="flex items-start gap-3">
                      {showPhotos && guest.hasPhoto && guest.photoUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxGuestId(guest.id)}
                          aria-label={`View photo of ${guest.name}`}
                          className="w-14 h-14 rounded-lg border border-sand overflow-hidden shrink-0 bg-surface-container"
                        >
                          <img
                            src={guest.photoUrl}
                            alt={guest.name}
                            width={56}
                            height={56}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="font-semibold text-base text-inverse-surface leading-snug">
                            {guest.name}
                          </h2>
                          <span className="font-headline font-bold text-sm text-secondary tabular-nums shrink-0">
                            {formatQueue(guest.queueNumber)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <StatusBadge label={guest.tag} tone={guestTagTone(guest.tag)} />
                          <StatusBadge label={statusInfo.label} tone={statusInfo.tone} />
                          {guest.isWalkIn && <StatusBadge label="Walk-In" tone="reserved" />}
                        </div>
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs pt-2 border-t border-sand/70">
                      <div>
                        <dt className="text-outline">Pax Arrived</dt>
                        <dd className="font-semibold text-inverse-surface tabular-nums mt-0.5">
                          {guest.arrivedPax} / {guest.totalPax}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-outline">Table</dt>
                        <dd className="font-semibold text-inverse-surface mt-0.5">
                          {guest.tableLabel
                            ? `${guest.tableLabel}${guest.chairNumbers.length > 0 ? ` (${guest.chairNumbers.join(', ')})` : ''}`
                            : '-'}
                        </dd>
                      </div>
                      {showAngpao && (
                        <div>
                          <dt className="text-outline">Angpao</dt>
                          <dd className="font-semibold text-inverse-surface mt-0.5">
                            {guest.angpaoType ? ANGPAO_TYPE_LABELS[guest.angpaoType] : '-'}
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-outline">Check-In</dt>
                        <dd className="font-medium text-inverse-surface tabular-nums mt-0.5">
                          {guest.checkedInAt ? formatWIBTime(guest.checkedInAt) : '-'}
                        </dd>
                      </div>
                      {showPhone && guest.phoneNumber && (
                        <div className="col-span-2">
                          <dt className="text-outline">Phone</dt>
                          <dd className="font-medium text-inverse-surface tabular-nums mt-0.5">
                            {guest.phoneNumber}
                          </dd>
                        </div>
                      )}
                    </dl>

                    {showPhotos && guest.photoDownloadUrl && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setLightboxGuestId(guest.id)}
                          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                            visibility
                          </span>
                          View Photo
                        </button>
                        <a
                          href={guest.photoDownloadUrl}
                          download
                          className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                            download
                          </span>
                          Save
                        </a>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>

            {/* Desktop & Print Table */}
            <section
              aria-label="Guest list table"
              className="hidden md:block print:block rounded-xl border border-sand bg-surface-container-low overflow-x-auto"
            >
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                  <tr>
                    <th className="py-3 px-4">Queue</th>
                    <th className="py-3 px-4">Guest</th>
                    <th className="py-3 px-4">Tag</th>
                    <th className="py-3 px-4">Pax & Status</th>
                    {showAngpao && <th className="py-3 px-4">Angpao</th>}
                    <th className="py-3 px-4">Table / Chairs</th>
                    <th className="py-3 px-4">Check-In (WIB)</th>
                    {showPhotos && <th className="no-print py-3 px-4">Photo</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand">
                  {filteredGuests.map((guest) => {
                    const statusInfo = arrivalStatusMeta(guest.arrivalStatus);
                    return (
                      <tr key={guest.id} className="hover:bg-surface-container">
                        <td className="py-3 px-4 font-headline font-bold tabular-nums text-inverse-surface whitespace-nowrap">
                          {formatQueue(guest.queueNumber)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-inverse-surface">{guest.name}</div>
                          {guest.isWalkIn && (
                            <span className="text-[11px] font-semibold text-secondary">Walk-In</span>
                          )}
                          {showPhone && guest.phoneNumber && (
                            <div className="text-xs text-on-surface-variant tabular-nums">
                              {guest.phoneNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge label={guest.tag} tone={guestTagTone(guest.tag)} />
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums">
                              {guest.arrivedPax} / {guest.totalPax}
                            </span>
                            <StatusBadge label={statusInfo.label} tone={statusInfo.tone} />
                          </div>
                        </td>
                        {showAngpao && (
                          <td className="py-3 px-4 whitespace-nowrap">
                            {guest.angpaoType ? ANGPAO_TYPE_LABELS[guest.angpaoType] : '-'}
                          </td>
                        )}
                        <td className="py-3 px-4 whitespace-nowrap">
                          {guest.tableLabel ? (
                            <span>
                              {guest.tableLabel}
                              {guest.chairNumbers.length > 0 ? ` (${guest.chairNumbers.join(', ')})` : ''}
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                          {guest.checkedInAt ? formatWIB(guest.checkedInAt) : '-'}
                        </td>
                        {showPhotos && (
                          <td className="no-print py-3 px-4">
                            {guest.hasPhoto && guest.photoUrl ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setLightboxGuestId(guest.id)}
                                  aria-label={`View photo of ${guest.name}`}
                                  className="w-10 h-10 rounded-lg border border-sand overflow-hidden shrink-0 bg-surface-container"
                                >
                                  <img
                                    src={guest.photoUrl}
                                    alt={guest.name}
                                    width={40}
                                    height={40}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                                {guest.photoDownloadUrl && (
                                  <a
                                    href={guest.photoDownloadUrl}
                                    download
                                    aria-label={`Download photo of ${guest.name}`}
                                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface hover:border-secondary"
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                                      download
                                    </span>
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-outline">-</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </>
        )}
      </main>

      {/* Lightbox Dialog */}
      {lightboxGuest && lightboxGuest.photoUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Guest photo for ${lightboxGuest.name}`}
          className="no-print fixed inset-0 z-50 bg-inverse-surface/80 backdrop-blur-[2px] flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLightboxGuestId(null);
          }}
        >
          <div className="w-full max-w-2xl rounded-xl border border-sand bg-surface-container-low overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
            <div className="px-5 py-3.5 border-b border-sand flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-headline font-bold text-base text-inverse-surface truncate">
                  {lightboxGuest.name}
                </h2>
                <p className="text-xs text-on-surface-variant tabular-nums">
                  {formatQueue(lightboxGuest.queueNumber)} | {lightboxGuest.arrivedPax} /{' '}
                  {lightboxGuest.totalPax} pax
                  {lightboxGuest.tableLabel ? ` | ${lightboxGuest.tableLabel}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxGuestId(null)}
                aria-label="Close photo preview"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface shrink-0"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">
                  close
                </span>
              </button>
            </div>

            <div className="bg-surface-container flex-1 min-h-0 flex items-center justify-center p-3">
              <img
                src={lightboxGuest.photoUrl}
                alt={`Reception photo of ${lightboxGuest.name}`}
                width={960}
                height={720}
                className="max-h-[62vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-sand flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {galleryGuests.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const prevIdx =
                          (activeLightboxIndex - 1 + galleryGuests.length) % galleryGuests.length;
                        setLightboxGuestId(galleryGuests[prevIdx].id);
                      }}
                      aria-label="Previous photo"
                      className="min-h-[44px] px-3.5 inline-flex items-center gap-1 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                        chevron_left
                      </span>
                      Prev
                    </button>
                    <span className="text-xs text-outline tabular-nums px-1">
                      {activeLightboxIndex + 1} / {galleryGuests.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = (activeLightboxIndex + 1) % galleryGuests.length;
                        setLightboxGuestId(galleryGuests[nextIdx].id);
                      }}
                      aria-label="Next photo"
                      className="min-h-[44px] px-3.5 inline-flex items-center gap-1 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-secondary"
                    >
                      Next
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                        chevron_right
                      </span>
                    </button>
                  </>
                )}
              </div>

              {lightboxGuest.photoDownloadUrl && (
                <a
                  href={lightboxGuest.photoDownloadUrl}
                  download
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    download
                  </span>
                  Download Photo
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Minimal Branded Footer */}
      <footer className="no-print border-t border-sand bg-surface-container-low mt-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-center space-y-4">
          <BrandLogo size="sm" />
          <ContactLinksRow contact={contact} />
          <div className="text-xs text-outline space-y-1">
            {share.expiresAt && (
              <p className="tabular-nums">
                This shared guest book link is available until {formatWIB(share.expiresAt)}.
              </p>
            )}
            <p>{contact.footerCopyright || 'Ann Pagar Ayu'}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
