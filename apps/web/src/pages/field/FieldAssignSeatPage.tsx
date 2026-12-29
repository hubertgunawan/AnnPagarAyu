import { formatWIBTime } from '@ann/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthImage } from '../../components/admin/AuthImage';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { guestTagTone, StatusBadge } from '../../components/admin/StatusBadge';
import { ChairPickerModal } from '../../components/field/ChairPickerModal';
import { FieldLayout } from '../../components/field/FieldLayout';
import { formatChairRanges } from '../../components/layout/layoutGeometry';
import { useAuth } from '../../context/AuthContext';
import { useFieldEvent } from '../../context/FieldEventContext';
import { apiFetch, ApiError } from '../../lib/api';
import {
  ANGPAO_LABELS,
  type FieldGuestRecord,
  type FieldGuestsResponse,
  formatQueueNumber,
} from '../../lib/fieldTypes';

type StatusFilter = 'all' | 'unseated' | 'partial' | 'seated';

export function FieldAssignSeatPage() {
  const { user } = useAuth();
  const {
    activeEvent,
    loading: eventsLoading,
    error: eventsError,
    refreshEvents,
    uploads,
  } = useFieldEvent();

  const canMoveGuest = user?.role === 'admin' || user?.role === 'leader';

  const [guests, setGuests] = useState<FieldGuestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [seatingId, setSeatingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [pickerState, setPickerState] = useState<{
    mode: 'seat' | 'move';
    guest: FieldGuestRecord;
  } | null>(null);
  const [photoPreviewGuest, setPhotoPreviewGuest] = useState<FieldGuestRecord | null>(null);

  const loadGuests = useCallback(async (eventId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FieldGuestsResponse>(`/api/events/${eventId}/guests`);
      setGuests(res.guests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load guest list');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeEvent) {
      setGuests([]);
      return;
    }
    loadGuests(activeEvent.id);
  }, [activeEvent, loadGuests]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const counts = useMemo(() => {
    let unseated = 0;
    let partial = 0;
    let seated = 0;
    for (const g of guests) {
      const isPartial = g.arrivedPax > 0 && g.arrivedPax < g.totalPax;
      if (isPartial) partial += 1;
      if (g.seatedAt !== null) seated += 1;
      else unseated += 1;
    }
    return { all: guests.length, unseated, partial, seated };
  }, [guests]);

  const filteredGuests = useMemo(() => {
    const query = search.trim().toLowerCase();
    const queueQuery = query.replace(/^#/, '');

    return guests
      .filter((g) => {
        const isPartial = g.arrivedPax > 0 && g.arrivedPax < g.totalPax;
        const isSeated = g.seatedAt !== null;

        if (statusFilter === 'unseated' && isSeated) return false;
        if (statusFilter === 'partial' && !isPartial) return false;
        if (statusFilter === 'seated' && !isSeated) return false;

        if (!query) return true;
        const queueText = g.queueNumber !== null ? String(g.queueNumber).padStart(3, '0') : '';
        return (
          g.name.toLowerCase().includes(query) ||
          g.tag.toLowerCase().includes(query) ||
          (g.tableLabel ?? '').toLowerCase().includes(query) ||
          g.seatGroups.some((sg) => sg.tableLabel.toLowerCase().includes(query)) ||
          (g.phoneNumber ?? '').toLowerCase().includes(query) ||
          (queueQuery.length > 0 && queueText.includes(queueQuery))
        );
      })
      .sort((a, b) => {
        // Put checked-in unseated guests first so bridesmaids serve arrivals in order.
        const aScore = a.seatedAt ? 2 : a.checkedInAt ? 0 : 1;
        const bScore = b.seatedAt ? 2 : b.checkedInAt ? 0 : 1;
        if (aScore !== bScore) return aScore - bScore;
        if (aScore === 0) return (a.queueNumber ?? 99999) - (b.queueNumber ?? 99999);
        return a.name.localeCompare(b.name);
      });
  }, [guests, search, statusFilter]);

  function replaceGuest(updated: FieldGuestRecord) {
    setGuests((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }

  async function handleSeatGuest(guest: FieldGuestRecord) {
    if (guest.chairElementIds.length === 0) {
      setPickerState({ mode: 'seat', guest });
      return;
    }

    setSeatingId(guest.id);
    setToast(null);
    try {
      const res = await apiFetch<{ guest: FieldGuestRecord }>(`/api/guests/${guest.id}/seat`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      replaceGuest(res.guest);
      setToast({
        type: 'success',
        message: `${res.guest.name} marked as Seated${
          res.guest.tableLabel
            ? res.guest.isSplitSeating
              ? ` across ${res.guest.tableLabel}`
              : ` at ${res.guest.tableLabel}`
            : ''
        }.`,
      });
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        typeof err.details === 'object' &&
        err.details !== null &&
        'requiresChairSelection' in err.details
      ) {
        setPickerState({ mode: 'seat', guest });
        return;
      }
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not seat guest',
      });
    } finally {
      setSeatingId(null);
    }
  }

  const filterChips: Array<{ key: StatusFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'unseated', label: 'Unseated', count: counts.unseated },
    { key: 'partial', label: 'Partial', count: counts.partial },
    { key: 'seated', label: 'Seated', count: counts.seated },
  ];

  return (
    <FieldLayout showEventBar maxWidthClass="max-w-lg">
      <div className="space-y-4">
        <section className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-headline font-bold text-xl text-inverse-surface leading-tight">
              Assign Seat
            </h1>
            {activeEvent ? (
              <p className="text-xs text-on-surface-variant mt-0.5 truncate tabular-nums">
                {activeEvent.name} · {formatWIBTime(activeEvent.eventAt)}
              </p>
            ) : (
              <p className="text-xs text-on-surface-variant mt-0.5">
                Today&apos;s live event seating queue
              </p>
            )}
          </div>
          {activeEvent && (
            <button
              type="button"
              onClick={() => loadGuests(activeEvent.id)}
              aria-label="Refresh guest list"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface hover:border-inverse-surface transition-colors shrink-0"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                refresh
              </span>
            </button>
          )}
        </section>

        {toast && (
          <div
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center justify-between gap-2 ${
              toast.type === 'success'
                ? 'bg-status-seated-bg border-status-seated/30 text-status-seated'
                : 'bg-status-danger-bg border-status-danger/30 text-status-danger'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {eventsLoading && <LoadingBlock label="Checking today's events..." />}
        {!eventsLoading && eventsError && (
          <ErrorBlock message={eventsError} onRetry={refreshEvents} />
        )}

        {!eventsLoading && !eventsError && !activeEvent && (
          <div className="space-y-4">
            <EmptyBlock
              icon="event_busy"
              title="No event scheduled for you today"
              description="Check your upcoming assignments or request an open event date."
            />
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to="/app/upcoming"
                className="min-h-[44px] px-4 rounded-xl bg-inverse-surface text-inverse-primary text-xs font-semibold inline-flex items-center justify-center"
              >
                Upcoming Events
              </Link>
              <Link
                to="/app/book"
                className="min-h-[44px] px-4 rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface text-xs font-semibold inline-flex items-center justify-center hover:border-inverse-surface transition-colors"
              >
                Book Event
              </Link>
            </div>
          </div>
        )}

        {!eventsLoading && !eventsError && activeEvent && (
          <>
            <section aria-label="Search and filter guests" className="space-y-3">
              <div className="relative">
                <label htmlFor="seat-guest-search" className="sr-only">
                  Search guest name, tag, table, or queue number
                </label>
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px] pointer-events-none"
                >
                  search
                </span>
                <input
                  id="seat-guest-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search guest name, tag, table, or #queue..."
                  className="w-full min-h-[48px] pl-11 pr-4 py-2.5 bg-surface-container-lowest border border-sand rounded-xl text-sm text-inverse-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-secondary focus:border-secondary"
                />
              </div>

              <div
                role="tablist"
                aria-label="Guest status filters"
                className="flex items-center gap-2 overflow-x-auto pb-1"
              >
                {filterChips.map((chip) => {
                  const active = statusFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => setStatusFilter(chip.key)}
                      className={`shrink-0 min-h-[44px] px-4 py-2 rounded-full text-xs font-semibold tabular-nums transition-colors ${
                        active
                          ? 'bg-inverse-surface text-inverse-primary'
                          : 'bg-surface-container-lowest border border-sand text-on-surface-variant hover:border-secondary hover:text-inverse-surface'
                      }`}
                    >
                      {chip.label} ({chip.count})
                    </button>
                  );
                })}
              </div>
            </section>

            {loading && <LoadingBlock label="Loading guests..." />}
            {!loading && error && (
              <ErrorBlock message={error} onRetry={() => loadGuests(activeEvent.id)} />
            )}

            {!loading && !error && filteredGuests.length === 0 && (
              <EmptyBlock
                icon="person_search"
                title={guests.length === 0 ? 'No guests yet' : 'No matching guests'}
                description={
                  guests.length === 0
                    ? 'Add guests in Admin Console or record a walk-in from the Attendance tab.'
                    : 'Try another search term or switch the status filter.'
                }
              />
            )}

            {!loading && !error && filteredGuests.length > 0 && (
              <section aria-label="Guest list" className="space-y-3">
                {filteredGuests.map((guest) => {
                  const isPartial = guest.arrivedPax > 0 && guest.arrivedPax < guest.totalPax;
                  const isSeated = guest.seatedAt !== null;
                  const isCheckedIn = guest.checkedInAt !== null;
                  const chairRange = formatChairRanges(guest.chairNumbers);
                  const hasTable = Boolean(guest.tableLabel);

                  const statusLabel = isPartial
                    ? 'Partial'
                    : isSeated
                      ? 'Seated'
                      : isCheckedIn
                        ? 'Checked In'
                        : 'Expected';
                  const statusTone = isPartial
                    ? 'warning'
                    : isSeated
                      ? 'seated'
                      : isCheckedIn
                        ? 'champagne'
                        : 'neutral';

                  return (
                    <article
                      key={guest.id}
                      className={`rounded-xl p-4 border space-y-3 ${
                        isSeated
                          ? 'bg-surface-container-low border-sand'
                          : 'bg-surface-container-lowest border-sand shadow-sm'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-3 min-w-0">
                          {isCheckedIn && (() => {
                            const localPreview = uploads[guest.id]?.previewUrl;
                            if (guest.photoUrl || localPreview) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => setPhotoPreviewGuest(guest)}
                                  aria-label={`View photo of ${guest.name}`}
                                  className="w-12 h-12 rounded-xl overflow-hidden border border-sand bg-surface-container-high shrink-0 focus:outline-none focus:ring-2 focus:ring-secondary hover:border-inverse-surface transition-colors"
                                >
                                  {guest.photoUrl ? (
                                    <AuthImage
                                      src={guest.photoUrl}
                                      alt={`${guest.name} check-in photo`}
                                      width={48}
                                      height={48}
                                      className="w-full h-full object-cover"
                                      fallback={
                                        localPreview ? (
                                          <img
                                            src={localPreview}
                                            alt={`${guest.name} check-in photo`}
                                            width={48}
                                            height={48}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <span
                                            aria-hidden="true"
                                            className="material-symbols-outlined w-full h-full flex items-center justify-center text-on-surface-variant text-[20px]"
                                          >
                                            person
                                          </span>
                                        )
                                      }
                                    />
                                  ) : (
                                    <img
                                      src={localPreview}
                                      alt={`${guest.name} check-in photo`}
                                      width={48}
                                      height={48}
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                </button>
                              );
                            }
                            if (guest.photoStatus === 'pending') {
                              return (
                                <span
                                  aria-label="Photo uploading"
                                  className="w-12 h-12 rounded-xl bg-status-warning-bg text-status-warning border border-status-warning/30 inline-flex items-center justify-center shrink-0"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                                    cloud_upload
                                  </span>
                                </span>
                              );
                            }
                            return null;
                          })()}

                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h2 className="font-headline font-bold text-base text-inverse-surface leading-snug">
                                {guest.name}
                              </h2>
                              <StatusBadge label={guest.tag} tone={guestTagTone(guest.tag)} />
                              {guest.isWalkIn && <StatusBadge label="Walk-In" tone="reserved" />}
                              {guest.isSplitSeating && (
                                <StatusBadge label="Separate Seats" tone="reserved" />
                              )}
                            </div>
                            {guest.seatGroups.length > 1 ? (
                              <div className="space-y-0.5 text-sm font-medium text-on-surface">
                                {guest.seatGroups.map((group) => {
                                  const range = formatChairRanges(group.chairNumbers);
                                  return (
                                    <p key={group.tableElementId ?? group.tableLabel}>
                                      {group.tableLabel}
                                      {range ? ` · Chairs ${range}` : ''}
                                    </p>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-sm font-medium text-on-surface">
                                {hasTable
                                  ? `${guest.tableLabel}${chairRange ? ` · Chairs ${chairRange}` : ''}`
                                  : 'No table assigned yet'}
                              </p>
                            )}
                          </div>
                        </div>
                        <StatusBadge label={statusLabel} tone={statusTone} />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-sand/60 text-xs">
                        <span className="text-on-surface-variant font-medium tabular-nums">
                          {isPartial
                            ? `${guest.arrivedPax} / ${guest.totalPax} pax arrived${guest.chairElementIds.length > 0 ? ` (all ${guest.chairElementIds.length} chairs reserved)` : ''}`
                            : isCheckedIn
                              ? `${guest.arrivedPax} / ${guest.totalPax} pax arrived`
                              : `${guest.totalPax} pax expected`}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {guest.queueNumber !== null && (
                            <span className="font-headline font-bold text-inverse-surface tabular-nums">
                              {formatQueueNumber(guest.queueNumber)}
                            </span>
                          )}
                          {guest.angpaoType && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-container-high text-on-surface-variant font-medium">
                              {ANGPAO_LABELS[guest.angpaoType]}
                            </span>
                          )}
                        </div>
                      </div>

                      {isSeated && guest.seatedAt && (
                        <p className="text-xs text-status-seated font-medium">
                          Seated{guest.seatedByName ? ` by ${guest.seatedByName}` : ''} ·{' '}
                          <span className="tabular-nums">{formatWIBTime(guest.seatedAt)}</span>
                        </p>
                      )}

                      {(!isSeated || canMoveGuest) && (
                        <div className="flex items-center gap-2 pt-1">
                          {!isSeated && (
                            <button
                              type="button"
                              disabled={seatingId === guest.id}
                              onClick={() => handleSeatGuest(guest)}
                              className="flex-1 min-h-[44px] px-4 py-2 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 hover:bg-on-surface transition-colors"
                            >
                              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                                event_seat
                              </span>
                              <span>
                                {seatingId === guest.id
                                  ? 'Seating...'
                                  : guest.chairElementIds.length > 0
                                    ? 'Seat Guest'
                                    : 'Assign & Seat'}
                              </span>
                            </button>
                          )}

                          {canMoveGuest && (
                            <button
                              type="button"
                              onClick={() => setPickerState({ mode: 'move', guest })}
                              className={`${isSeated ? 'flex-1' : ''} min-h-[44px] px-4 py-2 rounded-lg bg-surface-container-lowest border border-sand text-inverse-surface text-sm font-semibold hover:border-inverse-surface transition-colors`}
                            >
                              {hasTable ? 'Move' : 'Assign Table'}
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}
          </>
        )}
      </div>

      {activeEvent && (
        <ChairPickerModal
          open={pickerState !== null}
          mode={pickerState?.mode ?? 'seat'}
          eventId={activeEvent.id}
          guest={pickerState?.guest ?? null}
          onClose={() => setPickerState(null)}
          onComplete={(updatedGuest) => {
            replaceGuest(updatedGuest);
            const action = pickerState?.mode === 'move' ? 'moved' : 'seated';
            setPickerState(null);
            setToast({
              type: 'success',
              message: `${updatedGuest.name} ${action}${
                updatedGuest.tableLabel
                  ? updatedGuest.isSplitSeating
                    ? ` across ${updatedGuest.tableLabel}`
                    : ` to ${updatedGuest.tableLabel}`
                  : ''
              }.`,
            });
          }}
        />
      )}
      <Modal
        open={photoPreviewGuest !== null}
        onClose={() => setPhotoPreviewGuest(null)}
        title={photoPreviewGuest?.name ?? 'Guest Photo'}
        subtitle={
          photoPreviewGuest
            ? [
                photoPreviewGuest.queueNumber !== null
                  ? formatQueueNumber(photoPreviewGuest.queueNumber)
                  : null,
                photoPreviewGuest.tableLabel,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {photoPreviewGuest && (() => {
          const localPreview = uploads[photoPreviewGuest.id]?.previewUrl;
          return (
            <div className="rounded-xl overflow-hidden bg-surface-container-high border border-sand flex items-center justify-center">
              {photoPreviewGuest.photoUrl ? (
                <AuthImage
                  src={photoPreviewGuest.photoUrl}
                  alt={`${photoPreviewGuest.name} check-in photo`}
                  className="w-full max-h-[70vh] object-contain"
                  fallback={
                    localPreview ? (
                      <img
                        src={localPreview}
                        alt={`${photoPreviewGuest.name} check-in photo`}
                        className="w-full max-h-[70vh] object-contain"
                      />
                    ) : (
                      <div className="aspect-[4/3] w-full flex flex-col items-center justify-center gap-2 text-on-surface-variant text-xs">
                        <span aria-hidden="true" className="material-symbols-outlined text-3xl">
                          broken_image
                        </span>
                        <span>Photo unavailable</span>
                      </div>
                    )
                  }
                />
              ) : localPreview ? (
                <img
                  src={localPreview}
                  alt={`${photoPreviewGuest.name} check-in photo`}
                  className="w-full max-h-[70vh] object-contain"
                />
              ) : null}
            </div>
          );
        })()}
      </Modal>
    </FieldLayout>
  );
}
