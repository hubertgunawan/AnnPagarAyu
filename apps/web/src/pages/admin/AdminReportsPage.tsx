import {
  ANGPAO_TYPES,
  ASSET_STATUSES,
  formatIDR,
  formatWIB,
  formatWIBDate,
  GUEST_TAGS,
  REPORT_TYPES,
  type ReportType,
  toWIBInputParts,
} from '@ann/shared';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { AuthImage } from '../../components/admin/AuthImage';
import { GuestBookShareModal } from '../../components/admin/GuestBookShareModal';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import {
  assetStatusTone,
  guestTagTone,
  paymentStatusTone,
  StatusBadge,
} from '../../components/admin/StatusBadge';
import {
  ANGPAO_TYPE_LABELS,
  ASSET_STATUS_LABELS,
  type AssetsReportResponse,
  EVENT_TYPE_LABELS,
  type EventGuestBookShareResponse,
  type EventRecord,
  type FinancialReportResponse,
  type GuestBookReportResponse,
  type GuestBookReportRow,
  type GuestBookShareStatus,
  type PerformanceReportResponse,
  PHOTO_STATUS_LABELS,
} from '../../lib/adminTypes';
import { apiFetch, downloadAuthFile } from '../../lib/api';

const REPORT_TABS: Array<{ key: ReportType; label: string; icon: string }> = [
  { key: 'guest-book', label: 'Guest Book', icon: 'menu_book' },
  { key: 'financial', label: 'Financial', icon: 'account_balance_wallet' },
  { key: 'assets', label: 'Assets', icon: 'inventory_2' },
  { key: 'performance', label: 'Bridesmaid Performance', icon: 'badge' },
];

function getMonthRangeWIB(): { from: string; to: string } {
  const { date } = toWIBInputParts(new Date());
  const [year, month] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${String(month).padStart(2, '0')}-01`,
    to: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getLast30DaysRangeWIB(): { from: string; to: string } {
  const now = new Date();
  const past = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return {
    from: toWIBInputParts(past).date,
    to: toWIBInputParts(now).date,
  };
}

function photoStatusTone(status: string) {
  if (status === 'uploaded') return 'seated';
  if (status === 'pending') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

const inputClass =
  'min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface focus:border-secondary focus:outline-none';

function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}) {
  const valueClass =
    tone === 'positive'
      ? 'text-status-seated'
      : tone === 'warning'
        ? 'text-status-warning'
        : tone === 'danger'
          ? 'text-status-danger'
          : 'text-inverse-surface';
  return (
    <div className="print-avoid-break rounded-xl bg-surface-container-low border border-sand p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
        {label}
      </p>
      <p className={`mt-1.5 font-headline font-extrabold text-xl tabular-nums ${valueClass}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-on-surface-variant">{hint}</p>}
    </div>
  );
}

export function AdminReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') ?? 'guest-book';
  const activeTab: ReportType = (REPORT_TYPES as readonly string[]).includes(rawTab)
    ? (rawTab as ReportType)
    : 'guest-book';

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  // Guest Book filters
  const [gbEventId, setGbEventId] = useState(searchParams.get('eventId') ?? '');
  const [gbTag, setGbTag] = useState('');
  const [gbAngpao, setGbAngpao] = useState('');
  const [gbStatus, setGbStatus] = useState('');
  const [gbSearch, setGbSearch] = useState('');
  const [gbData, setGbData] = useState<GuestBookReportResponse | null>(null);
  const [photoPreviewGuest, setPhotoPreviewGuest] = useState<GuestBookReportRow | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [gbShareStatus, setGbShareStatus] = useState<GuestBookShareStatus | null>(null);

  // Financial filters
  const [finFrom, setFinFrom] = useState('');
  const [finTo, setFinTo] = useState('');
  const [finEventId, setFinEventId] = useState('');
  const [finIncludeCancelled, setFinIncludeCancelled] = useState(false);
  const [finData, setFinData] = useState<FinancialReportResponse | null>(null);

  // Assets filters
  const [assetStatus, setAssetStatus] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const [assetData, setAssetData] = useState<AssetsReportResponse | null>(null);

  // Performance filters
  const [perfFrom, setPerfFrom] = useState('');
  const [perfTo, setPerfTo] = useState('');
  const [perfRole, setPerfRole] = useState('team');
  const [perfData, setPerfData] = useState<PerformanceReportResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setEventsLoading(true);
    apiFetch<{ events: EventRecord[] }>('/api/events')
      .then((res) => {
        if (!active) return;
        setEvents(res.events);
        const paramEventId = searchParams.get('eventId');
        if (paramEventId && res.events.some((e) => e.id === paramEventId)) {
          setGbEventId(paramEventId);
        } else if (res.events.length > 0) {
          setGbEventId((prev) => prev || res.events[0].id);
        }
      })
      .catch(() => {
        if (active) setEvents([]);
      })
      .finally(() => {
        if (active) setEventsLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function buildReportUrl(format: 'json' | 'csv'): string | null {
    const params = new URLSearchParams();
    if (format === 'csv') params.set('format', 'csv');

    if (activeTab === 'guest-book') {
      if (!gbEventId) return null;
      params.set('eventId', gbEventId);
      if (gbTag) params.set('tag', gbTag);
      if (gbAngpao) params.set('angpaoType', gbAngpao);
      if (gbStatus) params.set('status', gbStatus);
      if (gbSearch.trim()) params.set('search', gbSearch.trim());
      return `/api/reports/guest-book?${params.toString()}`;
    }

    if (activeTab === 'financial') {
      if (finFrom) params.set('from', finFrom);
      if (finTo) params.set('to', finTo);
      if (finEventId) params.set('eventId', finEventId);
      if (finIncludeCancelled) params.set('includeCancelled', 'true');
      const qs = params.toString();
      return `/api/reports/financial${qs ? `?${qs}` : ''}`;
    }

    if (activeTab === 'assets') {
      if (assetStatus) params.set('status', assetStatus);
      if (assetSearch.trim()) params.set('search', assetSearch.trim());
      const qs = params.toString();
      return `/api/reports/assets${qs ? `?${qs}` : ''}`;
    }

    if (perfFrom) params.set('from', perfFrom);
    if (perfTo) params.set('to', perfTo);
    if (perfRole) params.set('role', perfRole);
    const qs = params.toString();
    return `/api/reports/performance${qs ? `?${qs}` : ''}`;
  }

  const loadActiveReport = useCallback(async () => {
    const url = buildReportUrl('json');
    if (!url) return;
    setLoading(true);
    setError(null);
    setExportError(null);
    try {
      if (activeTab === 'guest-book') {
        const res = await apiFetch<GuestBookReportResponse>(url);
        setGbData(res);
      } else if (activeTab === 'financial') {
        const res = await apiFetch<FinancialReportResponse>(url);
        setFinData(res);
      } else if (activeTab === 'assets') {
        const res = await apiFetch<AssetsReportResponse>(url);
        setAssetData(res);
      } else {
        const res = await apiFetch<PerformanceReportResponse>(url);
        setPerfData(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report data.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab,
    gbEventId,
    gbTag,
    gbAngpao,
    gbStatus,
    gbSearch,
    finFrom,
    finTo,
    finEventId,
    finIncludeCancelled,
    assetStatus,
    assetSearch,
    perfFrom,
    perfTo,
    perfRole,
  ]);

  useEffect(() => {
    if (activeTab === 'guest-book' && !gbEventId) return;
    void loadActiveReport();
  }, [activeTab, gbEventId, loadActiveReport]);

  useEffect(() => {
    if (activeTab !== 'guest-book' || !gbEventId) {
      setGbShareStatus(null);
      return;
    }
    let active = true;
    apiFetch<EventGuestBookShareResponse>(`/api/events/${gbEventId}/guest-book-share`)
      .then((res) => {
        if (!active) return;
        setGbShareStatus(res.share ? res.share.status : null);
      })
      .catch(() => {
        if (active) setGbShareStatus(null);
      });
    return () => {
      active = false;
    };
  }, [activeTab, gbEventId]);

  function handleTabChange(nextTab: ReportType) {
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  }

  async function handleExportCsv() {
    const url = buildReportUrl('csv');
    if (!url) return;
    setExporting(true);
    setExportError(null);
    try {
      const filename = `ann-pagar-ayu-${activeTab}-${toWIBInputParts(new Date()).date}.csv`;
      await downloadAuthFile(url, filename);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  }

  const activeTabLabel = REPORT_TABS.find((t) => t.key === activeTab)?.label ?? 'Report';
  const canExport = activeTab !== 'guest-book' || Boolean(gbEventId);
  const selectedGbEventName =
    gbData?.event.name ?? events.find((ev) => ev.id === gbEventId)?.name ?? 'Event';

  const printFilterSummary = (() => {
    if (activeTab === 'guest-book') {
      return gbData
        ? `Event: ${gbData.event.name} (${formatWIBDate(gbData.event.eventAt)})`
        : 'Select an event';
    }
    if (activeTab === 'financial') {
      return `Range: ${finFrom || 'Start'} to ${finTo || 'Present'}${
        finIncludeCancelled ? ' (incl. cancelled)' : ''
      }`;
    }
    if (activeTab === 'assets') {
      return `Status: ${assetStatus ? ASSET_STATUS_LABELS[assetStatus as keyof typeof ASSET_STATUS_LABELS] : 'All'}`;
    }
    return `Range: ${perfFrom || 'All time'} to ${perfTo || 'Present'} | Role: ${perfRole}`;
  })();

  return (
    <AdminLayout
      title="Reports"
      subtitle="Guest book, financial cashflow, assets inventory, and bridesmaid performance"
      actions={
        <div className="no-print flex flex-wrap items-center gap-2">
          {activeTab === 'guest-book' && (
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              disabled={!gbEventId}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-secondary/40 bg-secondary-container/50 text-sm font-semibold text-inverse-surface hover:bg-secondary-container disabled:opacity-50"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                share
              </span>
              <span>Share with Bride</span>
              {gbShareStatus === 'active' && (
                <span
                  aria-label="Share link is active"
                  className="w-2 h-2 rounded-full bg-status-seated"
                />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={!canExport || exporting}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-semibold text-inverse-surface hover:bg-surface-container-high disabled:opacity-50"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
              download
            </span>
            {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
              print
            </span>
            Print View
          </button>
        </div>
      }
    >
      {/* Print-only header */}
      <div className="print-only mb-6 pb-4 border-b border-sand">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.14em] text-secondary font-semibold">
              Ann Pagar Ayu
            </p>
            <h1 className="font-headline font-bold text-2xl text-inverse-surface">
              {activeTabLabel} Report
            </h1>
          </div>
          <p className="text-xs text-on-surface-variant tabular-nums">
            Generated {formatWIB(new Date())}
          </p>
        </div>
        <p className="text-xs text-on-surface-variant mt-1">{printFilterSummary}</p>
      </div>

      <div className="space-y-5">
        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Report categories"
          className="no-print flex flex-wrap gap-2 border-b border-sand pb-3"
        >
          {REPORT_TABS.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabChange(tab.key)}
                className={`inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg text-sm font-semibold border transition-colors ${
                  selected
                    ? 'bg-inverse-surface text-inverse-primary border-inverse-surface'
                    : 'bg-surface-container-low text-on-surface border-sand hover:bg-surface-container-high'
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                  {tab.icon}
                </span>
                {tab.label}
              </button>
            );
          })}
        </div>

        {exportError && (
          <div
            role="alert"
            className="no-print rounded-lg bg-status-danger-bg border border-status-danger/25 px-4 py-3 text-sm text-status-danger"
          >
            {exportError}
          </div>
        )}

        {/* Filter Bars */}
        {activeTab === 'guest-book' && (
          <div className="no-print rounded-xl bg-surface-container-low border border-sand p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label htmlFor="gb-event" className="text-[11px] font-semibold text-on-surface-variant">
                Event
              </label>
              <select
                id="gb-event"
                value={gbEventId}
                onChange={(e) => setGbEventId(e.target.value)}
                disabled={eventsLoading || events.length === 0}
                className={`${inputClass} w-full`}
              >
                {events.length === 0 ? (
                  <option value="">No events</option>
                ) : (
                  events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({formatWIBDate(ev.eventAt)})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="gb-tag" className="text-[11px] font-semibold text-on-surface-variant">
                Guest Tag
              </label>
              <select
                id="gb-tag"
                value={gbTag}
                onChange={(e) => setGbTag(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Tags</option>
                {GUEST_TAGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="gb-angpao" className="text-[11px] font-semibold text-on-surface-variant">
                Angpao Type
              </label>
              <select
                id="gb-angpao"
                value={gbAngpao}
                onChange={(e) => setGbAngpao(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Types</option>
                {ANGPAO_TYPES.map((a) => (
                  <option key={a} value={a}>
                    {ANGPAO_TYPE_LABELS[a]}
                  </option>
                ))}
                <option value="none">Not Recorded</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="gb-status" className="text-[11px] font-semibold text-on-surface-variant">
                Arrival Status
              </label>
              <select
                id="gb-status"
                value={gbStatus}
                onChange={(e) => setGbStatus(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Guests</option>
                <option value="checked_in">Checked In</option>
                <option value="seated">Seated</option>
                <option value="not_arrived">Not Arrived</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="gb-search" className="text-[11px] font-semibold text-on-surface-variant">
                Search
              </label>
              <input
                id="gb-search"
                type="search"
                value={gbSearch}
                onChange={(e) => setGbSearch(e.target.value)}
                placeholder="Name, phone, table..."
                className={`${inputClass} w-full`}
              />
            </div>
          </div>
        )}

        {activeTab === 'financial' && (
          <div className="no-print rounded-xl bg-surface-container-low border border-sand p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="space-y-1">
                <label htmlFor="fin-from" className="text-[11px] font-semibold text-on-surface-variant">
                  From Date (WIB)
                </label>
                <input
                  id="fin-from"
                  type="date"
                  value={finFrom}
                  onChange={(e) => setFinFrom(e.target.value)}
                  className={`${inputClass} w-full`}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="fin-to" className="text-[11px] font-semibold text-on-surface-variant">
                  To Date (WIB)
                </label>
                <input
                  id="fin-to"
                  type="date"
                  value={finTo}
                  onChange={(e) => setFinTo(e.target.value)}
                  className={`${inputClass} w-full`}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="fin-event" className="text-[11px] font-semibold text-on-surface-variant">
                  Event Filter
                </label>
                <select
                  id="fin-event"
                  value={finEventId}
                  onChange={(e) => setFinEventId(e.target.value)}
                  className={`${inputClass} w-full`}
                >
                  <option value="">All Events</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-semibold text-inverse-surface">
                <input
                  type="checkbox"
                  checked={finIncludeCancelled}
                  onChange={(e) => setFinIncludeCancelled(e.target.checked)}
                  className="rounded border-sand text-inverse-surface"
                />
                Include cancelled events
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setFinFrom('');
                  setFinTo('');
                }}
                className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold hover:bg-surface-container-high"
              >
                All Time
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = getMonthRangeWIB();
                  setFinFrom(r.from);
                  setFinTo(r.to);
                }}
                className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold hover:bg-surface-container-high"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = getLast30DaysRangeWIB();
                  setFinFrom(r.from);
                  setFinTo(r.to);
                }}
                className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold hover:bg-surface-container-high"
              >
                Last 30 Days
              </button>
            </div>
          </div>
        )}

        {activeTab === 'assets' && (
          <div className="no-print rounded-xl bg-surface-container-low border border-sand p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="ar-status" className="text-[11px] font-semibold text-on-surface-variant">
                Asset Status
              </label>
              <select
                id="ar-status"
                value={assetStatus}
                onChange={(e) => setAssetStatus(e.target.value)}
                className={`${inputClass} w-full`}
              >
                <option value="">All Statuses</option>
                {ASSET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ASSET_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 sm:col-span-1 lg:col-span-2">
              <label htmlFor="ar-search" className="text-[11px] font-semibold text-on-surface-variant">
                Search
              </label>
              <input
                id="ar-search"
                type="search"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                placeholder="Asset name, notes, or linked purchase..."
                className={`${inputClass} w-full`}
              />
            </div>
          </div>
        )}

        {activeTab === 'performance' && (
          <div className="no-print rounded-xl bg-surface-container-low border border-sand p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="pf-from" className="text-[11px] font-semibold text-on-surface-variant">
                  From Date (WIB)
                </label>
                <input
                  id="pf-from"
                  type="date"
                  value={perfFrom}
                  onChange={(e) => setPerfFrom(e.target.value)}
                  className={`${inputClass} w-full`}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pf-to" className="text-[11px] font-semibold text-on-surface-variant">
                  To Date (WIB)
                </label>
                <input
                  id="pf-to"
                  type="date"
                  value={perfTo}
                  onChange={(e) => setPerfTo(e.target.value)}
                  className={`${inputClass} w-full`}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pf-role" className="text-[11px] font-semibold text-on-surface-variant">
                  Role Filter
                </label>
                <select
                  id="pf-role"
                  value={perfRole}
                  onChange={(e) => setPerfRole(e.target.value)}
                  className={`${inputClass} w-full`}
                >
                  <option value="team">Bridesmaids & Leaders</option>
                  <option value="bridesmaid">Bridesmaids Only</option>
                  <option value="leader">Leaders Only</option>
                  <option value="all">All Roles</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPerfFrom('');
                  setPerfTo('');
                }}
                className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold hover:bg-surface-container-high"
              >
                All Time
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = getMonthRangeWIB();
                  setPerfFrom(r.from);
                  setPerfTo(r.to);
                }}
                className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold hover:bg-surface-container-high"
              >
                This Month
              </button>
            </div>
          </div>
        )}

        {/* Content Area */}
        {activeTab === 'guest-book' && !eventsLoading && !gbEventId ? (
          <EmptyBlock
            title="No events available"
            description="Create an event first to view or export its guest book report."
            icon="event"
          />
        ) : loading ? (
          <LoadingBlock label={`Loading ${activeTabLabel.toLowerCase()} report...`} />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void loadActiveReport()} />
        ) : activeTab === 'guest-book' && gbData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <KpiCard
                label="Guests Listed"
                value={String(gbData.summary.totalGuests)}
                hint={`${gbData.summary.arrivedPax} / ${gbData.summary.totalPax} pax arrived`}
              />
              <KpiCard
                label="Checked In / Seated"
                value={`${gbData.summary.checkedInCount} / ${gbData.summary.seatedCount}`}
                hint={`${gbData.summary.walkInCount} walk-in`}
                tone="positive"
              />
              <KpiCard
                label="Angpao Breakdown"
                value={`${gbData.summary.angpaoCount} / ${gbData.summary.cingciuCount} / ${gbData.summary.noAngpaoCount}`}
                hint="Angpao / Cingciu / None"
              />
              <KpiCard
                label="Attendance Photos"
                value={`${gbData.summary.photoUploadedCount} synced`}
                hint={
                  gbData.summary.photoFailedCount > 0
                    ? `${gbData.summary.photoFailedCount} failed`
                    : 'No failed uploads'
                }
                tone={gbData.summary.photoFailedCount > 0 ? 'danger' : 'default'}
              />
            </div>

            {gbData.rows.length === 0 ? (
              <EmptyBlock
                title="No matching guests"
                description="Adjust filters or add guests to this event."
                icon="group"
              />
            ) : (
              <div className="rounded-xl bg-surface-container-low border border-sand overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                    <tr>
                      <th className="py-3 px-3">Queue</th>
                      <th className="py-3 px-3">Guest</th>
                      <th className="py-3 px-3">Tag</th>
                      <th className="py-3 px-3">Pax</th>
                      <th className="py-3 px-3">Angpao</th>
                      <th className="py-3 px-3">Table / Chairs</th>
                      <th className="py-3 px-3">Check-In (WIB)</th>
                      <th className="py-3 px-3">Seated By</th>
                      <th className="py-3 px-3">Photo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand">
                    {gbData.rows.map((g) => (
                      <tr key={g.id} className="hover:bg-surface-container">
                        <td className="py-3 px-3 font-headline font-bold tabular-nums text-inverse-surface">
                          {g.queueNumber !== null ? `#${String(g.queueNumber).padStart(3, '0')}` : '-'}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-inverse-surface">{g.name}</div>
                          {g.isWalkIn && (
                            <span className="text-[10px] font-semibold text-secondary">Walk-In</span>
                          )}
                          {g.phoneNumber && (
                            <div className="text-xs text-on-surface-variant tabular-nums">
                              {g.phoneNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <StatusBadge label={g.tag} tone={guestTagTone(g.tag)} />
                        </td>
                        <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                          {g.arrivedPax} / {g.totalPax}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {g.angpaoType ? ANGPAO_TYPE_LABELS[g.angpaoType] : '-'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {g.tableLabel ? (
                            <span>
                              {g.tableLabel}
                              {g.chairNumbers.length > 0 ? ` (${g.chairNumbers.join(', ')})` : ''}
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs tabular-nums whitespace-nowrap">
                          {g.checkedInAt ? (
                            <div>
                              <div>{formatWIB(g.checkedInAt)}</div>
                              {g.checkedInByName && (
                                <div className="text-on-surface-variant">{g.checkedInByName}</div>
                              )}
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          {g.seatedAt ? (
                            <div>
                              <div className="font-medium text-inverse-surface">
                                {g.seatedByName ?? 'Staff'}
                              </div>
                              <div className="text-on-surface-variant tabular-nums">
                                {formatWIB(g.seatedAt)}
                              </div>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            {g.photoUrl && (
                              <button
                                type="button"
                                onClick={() => setPhotoPreviewGuest(g)}
                                aria-label={`Preview attendance photo for ${g.name}`}
                                className="rounded border border-sand overflow-hidden w-9 h-9 shrink-0"
                              >
                                <AuthImage
                                  src={g.photoUrl}
                                  alt={g.name}
                                  width={36}
                                  height={36}
                                  className="w-9 h-9 object-cover"
                                  fallback={<span className="text-[10px] text-outline">?</span>}
                                />
                              </button>
                            )}
                            <StatusBadge
                              label={PHOTO_STATUS_LABELS[g.photoStatus]}
                              tone={photoStatusTone(g.photoStatus)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'financial' && finData ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <KpiCard
                label="Event Revenue"
                value={formatIDR(finData.summary.totalRevenue)}
                hint={`${finData.summary.eventCount} events`}
              />
              <KpiCard
                label="Collected"
                value={formatIDR(finData.summary.totalCollected)}
                tone="positive"
              />
              <KpiCard
                label="Outstanding"
                value={formatIDR(finData.summary.totalOutstanding)}
                hint="Computed dynamically"
                tone={finData.summary.totalOutstanding > 0 ? 'warning' : 'default'}
              />
              <KpiCard
                label="Total Purchases"
                value={formatIDR(finData.summary.totalPurchases)}
                hint={`Asset ${formatIDR(finData.summary.assetPurchasesTotal)} / Non-asset ${formatIDR(finData.summary.nonAssetPurchasesTotal)}`}
              />
              <KpiCard
                label="Net Cashflow"
                value={formatIDR(finData.summary.netCashflow)}
                hint="Collected minus purchases"
                tone={finData.summary.netCashflow < 0 ? 'danger' : 'positive'}
              />
            </div>

            <div className="space-y-2">
              <h2 className="font-headline font-bold text-base text-inverse-surface">
                Event Revenue & Balances
              </h2>
              {finData.events.length === 0 ? (
                <EmptyBlock
                  title="No events in this period"
                  description="Try widening the WIB date range."
                  icon="event"
                />
              ) : (
                <div className="rounded-xl bg-surface-container-low border border-sand overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                      <tr>
                        <th className="py-3 px-4">Event</th>
                        <th className="py-3 px-4">Date (WIB)</th>
                        <th className="py-3 px-4">Venue</th>
                        <th className="py-3 px-4 text-right">Price</th>
                        <th className="py-3 px-4 text-right">Collected</th>
                        <th className="py-3 px-4 text-right">Outstanding</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand">
                      {finData.events.map((ev) => (
                        <tr key={ev.eventId} className="hover:bg-surface-container">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-inverse-surface">{ev.eventName}</div>
                            <div className="text-xs text-on-surface-variant">
                              {EVENT_TYPE_LABELS[ev.eventType]}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                            {formatWIBDate(ev.eventAt)}
                          </td>
                          <td className="py-3 px-4 text-on-surface-variant">{ev.restaurantName}</td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                            {formatIDR(ev.price)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-status-seated font-medium">
                            {formatIDR(ev.collected)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap font-semibold">
                            {formatIDR(ev.outstanding)}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge
                              label={ev.paymentStatus.toUpperCase()}
                              tone={paymentStatusTone(ev.paymentStatus)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h2 className="font-headline font-bold text-base text-inverse-surface">
                Purchases Ledger
              </h2>
              {finData.purchases.length === 0 ? (
                <EmptyBlock
                  title="No purchases in this period"
                  description="Logged expenses in this date range will appear here."
                  icon="shopping_bag"
                />
              ) : (
                <div className="rounded-xl bg-surface-container-low border border-sand overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                      <tr>
                        <th className="py-3 px-4">Purchase</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Date (WIB)</th>
                        <th className="py-3 px-4 text-right">Qty</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand">
                      {finData.purchases.map((p) => (
                        <tr key={p.id} className="hover:bg-surface-container">
                          <td className="py-3 px-4 font-semibold text-inverse-surface">{p.name}</td>
                          <td className="py-3 px-4">
                            <StatusBadge
                              label={p.type === 'asset' ? 'Asset' : 'Non-Asset'}
                              tone={p.type === 'asset' ? 'reserved' : 'neutral'}
                            />
                          </td>
                          <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                            {formatWIBDate(p.purchaseDate)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">{p.quantity}</td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap font-semibold">
                            {formatIDR(p.amount)}
                          </td>
                          <td className="py-3 px-4 text-xs text-on-surface-variant">
                            {p.notes ?? '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : activeTab === 'assets' && assetData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                label="Total Inventory"
                value={`${assetData.summary.totalUnits} units`}
                hint={`${assetData.summary.totalItems} items | ${formatIDR(assetData.summary.totalPurchaseCost)}`}
              />
              <KpiCard
                label="Available"
                value={`${assetData.summary.byStatus.available.units} units`}
                hint={`${assetData.summary.byStatus.available.items} items`}
                tone="positive"
              />
              <KpiCard
                label="In Use"
                value={`${assetData.summary.byStatus.in_use.units} units`}
                hint={`${assetData.summary.byStatus.in_use.items} items`}
              />
              <KpiCard
                label="Broken"
                value={`${assetData.summary.byStatus.broken.units} units`}
                hint={`${assetData.summary.byStatus.broken.items} items`}
                tone={assetData.summary.byStatus.broken.units > 0 ? 'danger' : 'default'}
              />
            </div>

            {assetData.rows.length === 0 ? (
              <EmptyBlock
                title="No assets match your filter"
                description="Add assets from Assets Management or log an asset purchase."
                icon="inventory_2"
              />
            ) : (
              <div className="rounded-xl bg-surface-container-low border border-sand overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                    <tr>
                      <th className="py-3 px-4">Asset</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Quantity</th>
                      <th className="py-3 px-4">Linked Purchase</th>
                      <th className="py-3 px-4 text-right">Purchase Cost</th>
                      <th className="py-3 px-4">Updated (WIB)</th>
                      <th className="py-3 px-4">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand">
                    {assetData.rows.map((asset) => (
                      <tr key={asset.id} className="hover:bg-surface-container">
                        <td className="py-3 px-4 font-semibold text-inverse-surface">
                          {asset.name}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge
                            label={ASSET_STATUS_LABELS[asset.status]}
                            tone={assetStatusTone(asset.status)}
                          />
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">{asset.quantity}</td>
                        <td className="py-3 px-4 text-on-surface-variant">
                          {asset.purchaseName ?? '-'}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                          {asset.purchaseAmount !== null ? formatIDR(asset.purchaseAmount) : '-'}
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                          {formatWIB(asset.updatedAt)}
                        </td>
                        <td className="py-3 px-4 text-xs text-on-surface-variant">
                          {asset.notes ?? '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'performance' && perfData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                label="Staff Evaluated"
                value={String(perfData.summary.staffCount)}
                hint={`${perfData.summary.totalAssignedEvents} assigned event slots`}
              />
              <KpiCard
                label="Attendance Counts"
                value={`${perfData.summary.totalPresent} / ${perfData.summary.totalLate} / ${perfData.summary.totalAbsent}`}
                hint="Present / Late / Absent"
                tone="positive"
              />
              <KpiCard
                label="Cancelled Jobs"
                value={String(perfData.summary.totalCancelledJobs)}
                tone={perfData.summary.totalCancelledJobs > 0 ? 'warning' : 'default'}
              />
              <KpiCard
                label="Guests Seated"
                value={String(perfData.summary.totalGuestsSeated)}
                hint="Attributed via seated_by"
              />
            </div>

            {perfData.rows.length === 0 ? (
              <EmptyBlock
                title="No staff records found"
                description="Add bridesmaids or leaders in User Management to track performance."
                icon="badge"
              />
            ) : (
              <div className="rounded-xl bg-surface-container-low border border-sand overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-surface-container-high text-[11px] uppercase tracking-[0.06em] text-on-surface-variant border-b border-sand">
                    <tr>
                      <th className="py-3 px-4">Staff Member</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4 text-right">Assigned</th>
                      <th className="py-3 px-4 text-right">Present</th>
                      <th className="py-3 px-4 text-right">Late</th>
                      <th className="py-3 px-4 text-right">Absent</th>
                      <th className="py-3 px-4 text-right">Unmarked</th>
                      <th className="py-3 px-4 text-right">Cancelled</th>
                      <th className="py-3 px-4 text-right">Guests Seated</th>
                      <th className="py-3 px-4 text-right">Att. Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand">
                    {perfData.rows.map((row) => (
                      <tr key={row.userId} className="hover:bg-surface-container">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-inverse-surface flex items-center gap-2">
                            <span>{row.name}</span>
                            {!row.isActive && <StatusBadge label="Inactive" tone="neutral" />}
                          </div>
                          <div className="text-xs text-on-surface-variant">@{row.username}</div>
                        </td>
                        <td className="py-3 px-4 capitalize text-on-surface-variant">{row.role}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.assignedEventsCount}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-status-seated font-medium">
                          {row.presentCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-status-warning font-medium">
                          {row.lateCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-status-danger font-medium">
                          {row.absentCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-on-surface-variant">
                          {row.unmarkedAttendanceCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold">
                          {row.cancelledJobsCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          <span className="font-semibold text-inverse-surface">
                            {row.guestsSeatedCount}
                          </span>
                          {row.paxSeatedTotal > 0 && (
                            <span className="text-xs text-on-surface-variant ml-1">
                              ({row.paxSeatedTotal} pax)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold">
                          {row.attendanceRate !== null ? `${row.attendanceRate}%` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Guest attendance photo preview modal */}
      <Modal
        open={Boolean(photoPreviewGuest)}
        title={photoPreviewGuest ? `Attendance Photo: ${photoPreviewGuest.name}` : 'Attendance Photo'}
        onClose={() => setPhotoPreviewGuest(null)}
      >
        {photoPreviewGuest && (
          <div className="space-y-3">
            <div className="rounded-lg border border-sand overflow-hidden bg-surface-container flex items-center justify-center">
              <AuthImage
                src={photoPreviewGuest.photoUrl}
                alt={photoPreviewGuest.name}
                className="max-h-[65vh] w-auto max-w-full object-contain"
                fallback={
                  <p className="p-8 text-sm text-on-surface-variant">
                    Photo could not be loaded.
                  </p>
                }
              />
            </div>
            <p className="text-xs text-on-surface-variant">
              Queue:{' '}
              {photoPreviewGuest.queueNumber !== null
                ? `#${String(photoPreviewGuest.queueNumber).padStart(3, '0')}`
                : 'Not assigned'}{' '}
              | Status: {PHOTO_STATUS_LABELS[photoPreviewGuest.photoStatus]}
            </p>
          </div>
        )}
      </Modal>

      {gbEventId && (
        <GuestBookShareModal
          open={shareModalOpen}
          eventId={gbEventId}
          eventName={selectedGbEventName}
          onClose={() => setShareModalOpen(false)}
          onStatusChange={setGbShareStatus}
        />
      )}
    </AdminLayout>
  );
}
