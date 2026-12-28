import {
  EVENT_STATUSES,
  EVENT_TYPES,
  type EventStatus,
  type EventType,
  formatIDR,
  formatWIB,
  toWIBInputParts,
  wibDateTimeToUtcIso,
} from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import {
  eventStatusTone,
  paymentStatusTone,
  StatusBadge,
} from '../../components/admin/StatusBadge';
import {
  EVENT_STATUS_LABELS,
  EVENT_TYPE_LABELS,
  type EventRecord,
  type RestaurantRecord,
} from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

export function AdminEventsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [timeframe, setTimeframe] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EventRecord | null>(null);
  const [type, setType] = useState<EventType>('wedding');
  const [name, setName] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [dateWIB, setDateWIB] = useState('');
  const [timeWIB, setTimeWIB] = useState('18:00');
  const [priceStr, setPriceStr] = useState('');
  const [bridesmaidTotal, setBridesmaidTotal] = useState('4');
  const [status, setStatus] = useState<EventStatus>('draft');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<EventRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadRestaurants = useCallback(async () => {
    try {
      const res = await apiFetch<{ restaurants: RestaurantRecord[] }>('/api/restaurants');
      setRestaurants(res.restaurants);
    } catch {
      // Handled gracefully when opening the form modal.
    }
  }, []);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (typeFilter) params.set('type', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (timeframe) params.set('timeframe', timeframe);
      const res = await apiFetch<{ events: EventRecord[] }>(`/api/events?${params.toString()}`);
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, statusFilter, timeframe]);

  useEffect(() => {
    loadRestaurants();
  }, [loadRestaurants]);

  useEffect(() => {
    const timer = window.setTimeout(loadEvents, 150);
    return () => window.clearTimeout(timer);
  }, [loadEvents]);

  const openCreate = useCallback(() => {
    const nowParts = toWIBInputParts(new Date(Date.now() + 24 * 60 * 60 * 1000));
    setEditing(null);
    setType('wedding');
    setName('');
    setRestaurantId((prev) => prev || restaurants[0]?.id || '');
    setDateWIB(nowParts.date);
    setTimeWIB('18:00');
    setPriceStr('');
    setBridesmaidTotal('4');
    setStatus('draft');
    setFormError(null);
    setFormOpen(true);
  }, [restaurants]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openCreate]);

  useEffect(() => {
    if (formOpen && !editing && !restaurantId && restaurants.length > 0) {
      setRestaurantId(restaurants[0].id);
    }
  }, [formOpen, editing, restaurantId, restaurants]);

  function openEdit(target: EventRecord) {
    const parts = toWIBInputParts(target.eventAt);
    setEditing(target);
    setType(target.type);
    setName(target.name);
    setRestaurantId(target.restaurantId);
    setDateWIB(parts.date);
    setTimeWIB(parts.time);
    setPriceStr(String(target.price));
    setBridesmaidTotal(String(target.bridesmaidTotal));
    setStatus(target.status);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const eventAt = wibDateTimeToUtcIso(dateWIB, timeWIB);
      const price = Number(priceStr);
      const total = Number(bridesmaidTotal);
      if (!Number.isInteger(price) || price < 0) {
        throw new Error('Price must be a whole non-negative IDR integer.');
      }
      if (!Number.isInteger(total) || total < 0) {
        throw new Error('Bridesmaid total must be a non-negative integer.');
      }
      const payload = {
        type,
        name: name.trim(),
        restaurantId,
        eventAt,
        price,
        bridesmaidTotal: total,
        status,
      };
      if (editing) {
        await apiFetch(`/api/events/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await loadEvents();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save event');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await apiFetch(`/api/events/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadEvents();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete event');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const parsedPricePreview =
    priceStr.trim() !== '' && Number.isInteger(Number(priceStr)) && Number(priceStr) >= 0
      ? formatIDR(Number(priceStr))
      : null;

  return (
    <AdminLayout
      title="Events"
      subtitle="Schedule weddings, engagements, and birthdays (entered in WIB, stored in UTC)"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          New Event
        </button>
      }
    >
      <div className="space-y-4">
        <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="events-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Search
            </label>
            <input
              id="events-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Event or restaurant name..."
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>

          <div className="w-36">
            <label htmlFor="events-timeframe" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Timeframe
            </label>
            <select
              id="events-timeframe"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            >
              <option value="all">All dates</option>
              <option value="today">Today (WIB)</option>
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </select>
          </div>

          <div className="w-36">
            <label htmlFor="events-type" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Type
            </label>
            <select
              id="events-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            >
              <option value="">All types</option>
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {EVENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="w-36">
            <label htmlFor="events-status" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Status
            </label>
            <select
              id="events-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            >
              <option value="">All statuses</option>
              {EVENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {EVENT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {actionError && (
          <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-xl px-4 py-3 text-xs font-medium text-status-danger flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {loading && <LoadingBlock label="Loading events..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={loadEvents} />}
        {!loading && !error && events.length === 0 && (
          <EmptyBlock
            icon="event"
            title="No events found"
            description="Schedule an event to manage guests, QR codes, staffing, and payments."
            actionLabel="New Event"
            onAction={openCreate}
          />
        )}

        {!loading && !error && events.length > 0 && (
          <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3 pl-5 pr-3">Event</th>
                    <th className="py-3 px-3">Date &amp; Time (WIB)</th>
                    <th className="py-3 px-3">Guests / Staff</th>
                    <th className="py-3 px-3 text-right">Price</th>
                    <th className="py-3 px-3 text-right">Outstanding</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60 text-xs">
                  {events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-surface-container/40 transition-colors">
                      <td className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-sm text-inverse-surface">{ev.name}</p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <StatusBadge
                            label={EVENT_TYPE_LABELS[ev.type]}
                            tone={ev.type === 'wedding' ? 'champagne' : 'neutral'}
                          />
                          <span className="text-on-surface-variant">{ev.restaurantName}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-on-surface-variant tabular-nums whitespace-nowrap">
                        {formatWIB(ev.eventAt)}
                      </td>
                      <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">
                        <p className="text-inverse-surface font-medium">
                          {ev.guestCount} guests ({ev.totalGuestPax} pax)
                        </p>
                        <p className="text-on-surface-variant mt-0.5">
                          Staff {ev.assignedCount}/{ev.bridesmaidTotal}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-inverse-surface tabular-nums whitespace-nowrap">
                        {formatIDR(ev.price)}
                      </td>
                      <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                        <p
                          className={`font-semibold ${
                            ev.outstanding > 0
                              ? 'text-status-warning'
                              : ev.outstanding < 0
                                ? 'text-status-reserved'
                                : 'text-status-seated'
                          }`}
                        >
                          {formatIDR(ev.outstanding)}
                        </p>
                        <div className="mt-0.5">
                          <StatusBadge
                            label={
                              ev.paymentStatus.charAt(0).toUpperCase() +
                              ev.paymentStatus.slice(1)
                            }
                            tone={paymentStatusTone(ev.paymentStatus)}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge
                          label={EVENT_STATUS_LABELS[ev.status]}
                          tone={eventStatusTone(ev.status)}
                        />
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/admin/guests?eventId=${ev.id}`}
                            className="inline-flex items-center min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Guests
                          </Link>
                          <Link
                            to={`/admin/assignments?eventId=${ev.id}`}
                            className="inline-flex items-center min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Staff
                          </Link>
                          <Link
                            to={`/admin/layouts?eventId=${ev.id}`}
                            className="inline-flex items-center min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Layout
                          </Link>
                          <Link
                            to={`/admin/payments?eventId=${ev.id}`}
                            className="inline-flex items-center min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Payments
                          </Link>
                          <button
                            type="button"
                            onClick={() => openEdit(ev)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ev)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-status-danger/30 bg-surface-container-lowest font-medium text-status-danger hover:bg-status-danger-bg"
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
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Event' : 'Create Event'}
        subtitle="Enter date and time in WIB (Asia/Jakarta). Values are stored in UTC."
      >
        {restaurants.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-on-surface">
              You need at least one restaurant before creating an event.
            </p>
            <Link
              to="/admin/restaurants"
              className="inline-flex min-h-[42px] px-4 items-center rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold"
            >
              Go to Restaurants
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {formError && (
              <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
                {formError}
              </div>
            )}

            <div>
              <label htmlFor="event-name" className="block text-xs font-semibold text-inverse-surface mb-1">
                Event Name
              </label>
              <input
                id="event-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-type" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Event Type
                </label>
                <select
                  id="event-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as EventType)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                >
                  {EVENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {EVENT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="event-status" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Status
                </label>
                <select
                  id="event-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EventStatus)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                >
                  {EVENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {EVENT_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="event-restaurant" className="block text-xs font-semibold text-inverse-surface mb-1">
                Restaurant / Venue
              </label>
              <select
                id="event-restaurant"
                required
                value={restaurantId}
                onChange={(e) => setRestaurantId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-date" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Event Date (WIB)
                </label>
                <input
                  id="event-date"
                  type="date"
                  required
                  value={dateWIB}
                  onChange={(e) => setDateWIB(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="event-time" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Event Time (WIB)
                </label>
                <input
                  id="event-time"
                  type="time"
                  required
                  value={timeWIB}
                  onChange={(e) => setTimeWIB(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-price" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Package Price (IDR)
                </label>
                <input
                  id="event-price"
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
                />
                {parsedPricePreview && (
                  <p className="mt-1 text-[11px] font-medium text-secondary tabular-nums">
                    {parsedPricePreview}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="event-bridesmaids" className="block text-xs font-semibold text-inverse-surface mb-1">
                  Bridesmaid Target Count
                </label>
                <input
                  id="event-bridesmaids"
                  type="number"
                  min={0}
                  max={200}
                  step={1}
                  required
                  value={bridesmaidTotal}
                  onChange={(e) => setBridesmaidTotal(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
                />
              </div>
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
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Event'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        destructive
        title="Delete Event"
        description={`Delete "${deleteTarget?.name ?? ''}"? Events with recorded payments cannot be deleted and should be cancelled instead.`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
