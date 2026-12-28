import { formatWIB, GUEST_TAGS, type GuestTag } from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { guestTagTone, StatusBadge } from '../../components/admin/StatusBadge';
import type { EventRecord, GuestRecord, GuestSummary, QrSheetItem } from '../../lib/adminTypes';
import { ApiError, apiFetch, apiFetchBlob, downloadAuthFile } from '../../lib/api';

interface RowError {
  row: number;
  message: string;
}

export function AdminGuestsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>(
    searchParams.get('eventId') ?? ''
  );
  const [eventsLoading, setEventsLoading] = useState(true);

  const [guests, setGuests] = useState<GuestRecord[]>([]);
  const [summary, setSummary] = useState<GuestSummary>({
    totalGuests: 0,
    totalPax: 0,
    arrivedPax: 0,
    checkedInCount: 0,
  });
  const [activeEventMeta, setActiveEventMeta] = useState<{
    name: string;
    eventAt: string;
    restaurantName: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');

  // Guest form modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GuestRecord | null>(null);
  const [name, setName] = useState('');
  const [totalPax, setTotalPax] = useState('2');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [tag, setTag] = useState<GuestTag>('Regular');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // CSV Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importRowErrors, setImportRowErrors] = useState<RowError[]>([]);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  // Individual QR preview modal
  const [qrGuest, setQrGuest] = useState<GuestRecord | null>(null);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  // Printable QR sheet modal
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetItems, setSheetItems] = useState<QrSheetItem[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<GuestRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setEventsLoading(true);
    apiFetch<{ events: EventRecord[] }>('/api/events')
      .then((res) => {
        if (!active) return;
        setEvents(res.events);
        const paramId = searchParams.get('eventId');
        if (paramId && res.events.some((e) => e.id === paramId)) {
          setSelectedEventId(paramId);
        } else if (!selectedEventId && res.events.length > 0) {
          setSelectedEventId(res.events[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load events');
      })
      .finally(() => {
        if (active) setEventsLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadGuests = useCallback(async () => {
    if (!selectedEventId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (tagFilter) params.set('tag', tagFilter);
      const qs = params.toString();
      const res = await apiFetch<{
        event: { name: string; eventAt: string; restaurantName: string };
        summary: GuestSummary;
        guests: GuestRecord[];
      }>(`/api/events/${selectedEventId}/guests${qs ? `?${qs}` : ''}`);
      setActiveEventMeta(res.event);
      setSummary(res.summary);
      setGuests(res.guests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load guests');
    } finally {
      setLoading(false);
    }
  }, [selectedEventId, search, tagFilter]);

  useEffect(() => {
    if (!selectedEventId) return;
    const timer = window.setTimeout(loadGuests, 150);
    return () => window.clearTimeout(timer);
  }, [selectedEventId, loadGuests]);

  function handleSelectEvent(eventId: string) {
    setSelectedEventId(eventId);
    const next = new URLSearchParams(searchParams);
    if (eventId) next.set('eventId', eventId);
    else next.delete('eventId');
    setSearchParams(next, { replace: true });
  }

  // Load SVG preview blob whenever QR modal opens.
  useEffect(() => {
    if (!qrGuest) {
      setQrPreviewUrl(null);
      setQrError(null);
      return;
    }
    let cancelled = false;
    let url: string | null = null;
    setQrLoading(true);
    setQrError(null);

    apiFetchBlob(`/api/guests/${qrGuest.id}/qr?format=svg`)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setQrPreviewUrl(url);
      })
      .catch((err) => {
        if (cancelled) return;
        setQrError(err instanceof Error ? err.message : 'Could not render QR card');
      })
      .finally(() => {
        if (!cancelled) setQrLoading(false);
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [qrGuest]);

  function openCreate() {
    setEditing(null);
    setName('');
    setTotalPax('2');
    setPhoneNumber('');
    setTag('Regular');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: GuestRecord) {
    setEditing(target);
    setName(target.name);
    setTotalPax(String(target.totalPax));
    setPhoneNumber(target.phoneNumber ?? '');
    setTag(target.tag);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    setSaving(true);
    setFormError(null);
    try {
      const pax = Number(totalPax);
      if (!Number.isInteger(pax) || pax < 1 || pax > 100) {
        throw new Error('Total pax must be an integer between 1 and 100.');
      }
      const payload = {
        name: name.trim(),
        totalPax: pax,
        phoneNumber: phoneNumber.trim() || null,
        tag,
      };
      if (editing) {
        await apiFetch(`/api/guests/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/events/${selectedEventId}/guests`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await loadGuests();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save guest');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/guests/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadGuests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete guest');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function downloadSampleCsv() {
    const sample =
      'name,total_pax,phone_number,tag\n"Budi Santoso",4,081234567890,VIP\n"Siti Aminah & Family",3,081298765432,Family\n"Andi Wijaya",2,,Regular\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'guests-sample.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleCsvFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setImportError(null);
    setImportRowErrors([]);
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
    if (!selectedEventId || !csvText.trim()) {
      setImportError('Please upload a CSV file or paste CSV rows.');
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportRowErrors([]);
    setImportSuccess(null);
    try {
      const res = await apiFetch<{ importedCount: number }>(
        `/api/events/${selectedEventId}/guests/import`,
        {
          method: 'POST',
          body: JSON.stringify({ csv: csvText }),
        }
      );
      setImportSuccess(`Imported ${res.importedCount} guest(s) with unique QR codes.`);
      setCsvText('');
      await loadGuests();
    } catch (err) {
      if (err instanceof ApiError) {
        setImportError(err.message);
        const details = err.details as { rowErrors?: RowError[] } | undefined;
        if (Array.isArray(details?.rowErrors)) {
          setImportRowErrors(details.rowErrors);
        }
      } else {
        setImportError('Failed to import guests');
      }
    } finally {
      setImporting(false);
    }
  }

  async function openQrSheet() {
    if (!selectedEventId) return;
    setSheetOpen(true);
    setSheetLoading(true);
    setSheetError(null);
    try {
      const res = await apiFetch<{ items: QrSheetItem[] }>(
        `/api/events/${selectedEventId}/guests/qr-sheet`
      );
      setSheetItems(res.items);
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Failed to generate QR sheet');
    } finally {
      setSheetLoading(false);
    }
  }

  function handlePrintSheet() {
    document.body.classList.add('printing-qr-sheet');
    const cleanup = () => {
      document.body.classList.remove('printing-qr-sheet');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1000);
  }

  return (
    <AdminLayout
      title="Guests & QR"
      subtitle="Manage event guest lists, CSV bulk import, and downloadable QR invitations"
      actions={
        selectedEventId ? (
          <>
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportRowErrors([]);
                setImportSuccess(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface hover:border-inverse-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                upload_file
              </span>
              Import CSV
            </button>
            <button
              type="button"
              onClick={openQrSheet}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface hover:border-inverse-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                print
              </span>
              QR Sheet
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                add
              </span>
              Add Guest
            </button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {eventsLoading && <LoadingBlock label="Loading events..." />}
        {!eventsLoading && events.length === 0 && (
          <EmptyBlock
            icon="event"
            title="No events yet"
            description="Create an event in the Events section before adding guests and QR codes."
          />
        )}

        {!eventsLoading && events.length > 0 && (
          <>
            <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[240px]">
                <label htmlFor="guest-event-select" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Event
                </label>
                <select
                  id="guest-event-select"
                  value={selectedEventId}
                  onChange={(e) => handleSelectEvent(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-inverse-surface"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({formatWIB(ev.eventAt)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="w-56">
                <label htmlFor="guest-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Search Guests
                </label>
                <input
                  id="guest-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name or phone..."
                  className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                />
              </div>

              <div className="w-36">
                <label htmlFor="guest-tag-filter" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Tag
                </label>
                <select
                  id="guest-tag-filter"
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                >
                  <option value="">All tags</option>
                  {GUEST_TAGS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-surface-container-low border border-sand rounded-xl p-4">
                <p className="text-xs text-on-surface-variant">Total Guests</p>
                <p className="mt-1 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                  {summary.totalGuests}
                </p>
              </div>
              <div className="bg-surface-container-low border border-sand rounded-xl p-4">
                <p className="text-xs text-on-surface-variant">Total Pax</p>
                <p className="mt-1 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                  {summary.totalPax}
                </p>
              </div>
              <div className="bg-surface-container-low border border-sand rounded-xl p-4">
                <p className="text-xs text-on-surface-variant">Arrived Pax</p>
                <p className="mt-1 font-headline font-bold text-2xl text-status-seated tabular-nums">
                  {summary.arrivedPax}
                </p>
              </div>
              <div className="bg-surface-container-low border border-sand rounded-xl p-4">
                <p className="text-xs text-on-surface-variant">Checked-In Groups</p>
                <p className="mt-1 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                  {summary.checkedInCount}
                </p>
              </div>
            </div>

            {loading && <LoadingBlock label="Loading guests..." />}
            {!loading && error && <ErrorBlock message={error} onRetry={loadGuests} />}
            {!loading && !error && guests.length === 0 && (
              <EmptyBlock
                icon="qr_code_2"
                title="No guests found"
                description="Add guests individually or import a CSV spreadsheet to auto-generate unique QR codes."
                actionLabel="Add Guest"
                onAction={openCreate}
              />
            )}

            {!loading && !error && guests.length > 0 && (
              <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                        <th className="py-3 pl-5 pr-3">Guest Name</th>
                        <th className="py-3 px-3">Tag</th>
                        <th className="py-3 px-3">Pax</th>
                        <th className="py-3 px-3">Phone</th>
                        <th className="py-3 px-3">Queue</th>
                        <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand/60 text-sm">
                      {guests.map((g) => (
                        <tr key={g.id} className="hover:bg-surface-container/40 transition-colors">
                          <td className="py-3 pl-5 pr-3">
                            <p className="font-semibold text-inverse-surface">{g.name}</p>
                            <p className="text-[11px] text-on-surface-variant font-mono truncate max-w-[200px]">
                              {g.qrCode}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge label={g.tag} tone={guestTagTone(g.tag)} />
                          </td>
                          <td className="py-3 px-3 tabular-nums text-xs font-semibold text-inverse-surface">
                            {g.arrivedPax}/{g.totalPax}
                          </td>
                          <td className="py-3 px-3 text-xs text-on-surface-variant tabular-nums">
                            {g.phoneNumber || 'Not set'}
                          </td>
                          <td className="py-3 px-3 text-xs tabular-nums">
                            {g.queueNumber !== null ? (
                              <StatusBadge
                                label={`#${String(g.queueNumber).padStart(3, '0')}`}
                                tone="seated"
                              />
                            ) : (
                              <span className="text-on-surface-variant">Pending</span>
                            )}
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setQrGuest(g)}
                                className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                              >
                                QR Code
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(g)}
                                className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(g)}
                                className="min-h-[34px] px-2.5 rounded-lg border border-status-danger/30 bg-surface-container-lowest text-xs font-medium text-status-danger hover:bg-status-danger-bg"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add / Edit Guest Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Guest' : 'Add Guest'}
        subtitle={
          editing ? 'Update guest details.' : 'A unique QR code will be generated automatically.'
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="guest-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Guest Name
            </label>
            <input
              id="guest-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="guest-pax" className="block text-xs font-semibold text-inverse-surface mb-1">
                Total Pax
              </label>
              <input
                id="guest-pax"
                type="number"
                min={1}
                max={100}
                required
                value={totalPax}
                onChange={(e) => setTotalPax(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="guest-tag" className="block text-xs font-semibold text-inverse-surface mb-1">
                Tag
              </label>
              <select
                id="guest-tag"
                value={tag}
                onChange={(e) => setTag(e.target.value as GuestTag)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {GUEST_TAGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="guest-phone" className="block text-xs font-semibold text-inverse-surface mb-1">
              Phone Number (optional)
            </label>
            <input
              id="guest-phone"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="0812..."
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Guest'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Guests from CSV"
        subtitle="Required columns: name, total_pax. Optional: phone_number, tag (VIP, Family, Vendor, Regular)."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleImport} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="guest-csv-file"
              className="text-xs font-semibold text-inverse-surface"
            >
              Upload CSV File or Paste Below
            </label>
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="text-xs font-semibold text-secondary underline hover:text-inverse-surface"
            >
              Download sample CSV
            </button>
          </div>
          <input
            id="guest-csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => handleCsvFile(e.target.files?.[0])}
            className="w-full text-sm text-on-surface file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-sand file:bg-surface-container-high file:text-xs file:font-semibold file:text-inverse-surface"
          />
          <div>
            <label htmlFor="guest-csv-text" className="block text-xs font-semibold text-inverse-surface mb-1">
              CSV Content
            </label>
            <textarea
              id="guest-csv-text"
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'name,total_pax,phone_number,tag\n"Budi Santoso",4,081234567890,VIP'}
              className="w-full px-3 py-2 rounded-lg border border-sand bg-surface-container-lowest text-xs font-mono"
            />
          </div>

          {importError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg p-3 text-xs text-status-danger space-y-1">
              <p className="font-semibold">{importError}</p>
              {importRowErrors.length > 0 && (
                <ul className="list-disc pl-5 space-y-0.5">
                  {importRowErrors.map((err, idx) => (
                    <li key={idx}>
                      Row {err.row}: {err.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {importSuccess && (
            <div role="status" className="bg-status-seated-bg border border-status-seated/30 rounded-lg p-3 text-xs font-semibold text-status-seated">
              {importSuccess}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={importing}
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {importing ? 'Importing...' : 'Import Guests'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Individual QR Preview Modal */}
      <Modal
        open={qrGuest !== null}
        onClose={() => setQrGuest(null)}
        title={`QR Code: ${qrGuest?.name ?? ''}`}
        subtitle="Download as SVG invitation card or raw PNG to share manually."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {qrLoading && <LoadingBlock label="Generating QR card..." />}
          {qrError && <ErrorBlock message={qrError} />}
          {!qrLoading && !qrError && qrPreviewUrl && (
            <div className="flex justify-center">
              <img
                src={qrPreviewUrl}
                alt={`QR invitation card for ${qrGuest?.name ?? 'guest'}`}
                width={320}
                height={418}
                className="w-full max-w-[320px] h-auto rounded-xl border border-sand"
              />
            </div>
          )}
          {qrGuest && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() =>
                  downloadAuthFile(
                    `/api/guests/${qrGuest.id}/qr?format=svg&download=1`,
                    `qr-${qrGuest.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`
                  )
                }
                className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85"
              >
                Download SVG Card
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthFile(
                    `/api/guests/${qrGuest.id}/qr?format=png&download=1`,
                    `qr-${qrGuest.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
                  )
                }
                className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface hover:border-inverse-surface"
              >
                Download PNG
              </button>
            </div>
          )}
        </div>
      </Modal>

      {/* Printable QR Sheet Modal */}
      <Modal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Printable QR Sheet"
        subtitle={
          activeEventMeta
            ? `${activeEventMeta.name} (${formatWIB(activeEventMeta.eventAt)})`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-on-surface-variant">
              {sheetItems.length} guest invitation card(s) ready for printing.
            </p>
            <button
              type="button"
              onClick={handlePrintSheet}
              disabled={sheetLoading || sheetItems.length === 0}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85 disabled:opacity-50"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                print
              </span>
              Print Sheet
            </button>
          </div>
          {sheetLoading && <LoadingBlock label="Building QR cards..." />}
          {sheetError && <ErrorBlock message={sheetError} onRetry={openQrSheet} />}
          {!sheetLoading && !sheetError && sheetItems.length === 0 && (
            <EmptyBlock
              icon="qr_code_2"
              title="No guests to print"
              description="Add guests to this event first to generate a printable QR sheet."
            />
          )}
          {!sheetLoading && !sheetError && sheetItems.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {sheetItems.map((item) => (
                <div
                  key={item.id}
                  className="border border-sand rounded-xl bg-surface-container-lowest p-4 text-center"
                >
                  <p className="font-headline font-bold text-sm text-inverse-surface truncate">
                    {item.name}
                  </p>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    {item.tag} · {item.totalPax} pax
                  </p>
                  <img
                    src={item.qrDataUrl}
                    alt={`QR for ${item.name}`}
                    width={160}
                    height={160}
                    className="mx-auto mt-3 w-40 h-40 object-contain"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Hidden portal rendered cleanly when printing the QR sheet */}
      {sheetOpen &&
        sheetItems.length > 0 &&
        createPortal(
          <div className="hidden qr-print-sheet p-6">
            <div className="mb-4 text-center">
              <h2 className="font-headline font-bold text-xl text-inverse-surface">
                Ann Pagar Ayu: {activeEventMeta?.name}
              </h2>
              {activeEventMeta && (
                <p className="text-xs text-on-surface-variant">
                  {activeEventMeta.restaurantName} · {formatWIB(activeEventMeta.eventAt)}
                </p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-4">
              {sheetItems.map((item) => (
                <div
                  key={item.id}
                  className="qr-print-card border border-sand rounded-lg p-3 text-center bg-white"
                >
                  <p className="font-headline font-bold text-sm text-black">{item.name}</p>
                  <p className="text-[11px] text-neutral-600">
                    {item.tag} · {item.totalPax} pax
                  </p>
                  <img
                    src={item.qrDataUrl}
                    alt={`QR for ${item.name}`}
                    width={140}
                    height={140}
                    className="mx-auto mt-2 w-36 h-36 object-contain"
                  />
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        destructive
        title="Delete Guest"
        description={`Remove "${deleteTarget?.name ?? ''}" and their QR code from this event?`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
