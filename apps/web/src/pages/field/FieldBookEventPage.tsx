import { formatWIB } from '@ann/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { FieldLayout } from '../../components/field/FieldLayout';
import { EVENT_TYPE_LABELS, type OpenEventRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

const BOOKING_LABELS: Record<OpenEventRecord['bookingState'], string> = {
  available: 'Available',
  booked: 'Booked (Pending Approval)',
  assigned: 'Assigned',
  cancelled: 'Cancelled',
  closed: 'Closed',
};

function bookingBadgeTone(state: OpenEventRecord['bookingState']) {
  if (state === 'assigned') return 'seated';
  if (state === 'booked') return 'warning';
  if (state === 'cancelled') return 'danger';
  if (state === 'available') return 'champagne';
  return 'neutral';
}

export function FieldBookEventPage() {
  const [events, setEvents] = useState<OpenEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadOpenEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ events: OpenEventRecord[] }>('/api/events/open');
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load open events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOpenEvents();
  }, [loadOpenEvents]);

  async function handleRequestSlot(event: OpenEventRecord) {
    setRequestingId(event.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/events/${event.id}/book`, { method: 'POST' });
      setFeedback({
        type: 'success',
        message: `Request sent for ${event.name}. Waiting for admin approval.`,
      });
      await loadOpenEvents();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not submit booking request',
      });
    } finally {
      setRequestingId(null);
    }
  }

  return (
    <FieldLayout maxWidthClass="max-w-lg">
      <div className="space-y-4">
        <nav
          aria-label="Events views"
          className="grid grid-cols-2 p-1 rounded-xl bg-surface-container-high border border-sand"
        >
          <Link
            to="/app/upcoming"
            className="min-h-[44px] inline-flex items-center justify-center rounded-lg text-on-surface-variant text-xs font-semibold hover:text-inverse-surface transition-colors"
          >
            My Upcoming
          </Link>
          <Link
            to="/app/book"
            aria-current="page"
            className="min-h-[44px] inline-flex items-center justify-center rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold"
          >
            Book Event
          </Link>
        </nav>

        <section>
          <h1 className="font-headline font-bold text-xl text-inverse-surface">Book Event</h1>
          <p className="mt-1 text-xs text-on-surface-variant leading-relaxed">
            Submit a request for open upcoming dates. Admins review and confirm each assignment.
          </p>
        </section>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-xs font-medium border flex items-start justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-status-seated-bg border-status-seated/30 text-status-seated'
                : 'bg-status-danger-bg border-status-danger/30 text-status-danger'
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading && <LoadingBlock label="Loading open events..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={loadOpenEvents} />}
        {!loading && !error && events.length === 0 && (
          <EmptyBlock
            icon="event_busy"
            title="No open events right now"
            description="Check back later when new wedding, engagement, or birthday dates open for booking."
          />
        )}

        {!loading && !error && events.length > 0 && (
          <ul className="space-y-3">
            {events.map((ev) => {
              const canRequest = ev.bookingState === 'available';
              const isBusy = requestingId === ev.id;
              return (
                <li
                  key={ev.id}
                  className="bg-surface-container-low border border-sand rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <StatusBadge
                          label={EVENT_TYPE_LABELS[ev.type]}
                          tone={ev.type === 'wedding' ? 'champagne' : 'neutral'}
                        />
                        <StatusBadge
                          label={BOOKING_LABELS[ev.bookingState]}
                          tone={bookingBadgeTone(ev.bookingState)}
                        />
                      </div>
                      <h2 className="font-headline font-bold text-base text-inverse-surface leading-snug">
                        {ev.name}
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-1">{ev.restaurantName}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant pt-2 border-t border-sand/70">
                    <span className="tabular-nums font-medium text-on-surface">
                      {formatWIB(ev.eventAt)}
                    </span>
                    <span className="tabular-nums">
                      Staff {ev.assignedCount}/{ev.bridesmaidTotal}
                    </span>
                  </div>

                  {ev.bookingState === 'cancelled' && ev.myAssignment?.cancelReason && (
                    <p className="text-xs text-status-danger bg-status-danger-bg/60 rounded-lg px-3 py-2">
                      Note: {ev.myAssignment.cancelReason}
                    </p>
                  )}

                  {canRequest ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRequestSlot(ev)}
                      className="w-full min-h-[44px] rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface disabled:opacity-60 transition-colors"
                    >
                      {isBusy ? 'Sending Request...' : 'Request Slot'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="w-full min-h-[44px] rounded-lg border border-sand bg-surface-container text-sm font-semibold text-on-surface-variant"
                    >
                      {ev.bookingState === 'booked'
                        ? 'Booked (Pending Admin)'
                        : ev.bookingState === 'assigned'
                          ? 'Assigned to You'
                          : ev.bookingState === 'cancelled'
                            ? 'Cancelled'
                            : 'Closed'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </FieldLayout>
  );
}
