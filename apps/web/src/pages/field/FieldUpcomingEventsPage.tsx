import { formatWIB } from '@ann/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import {
  assignmentStatusTone,
  attendanceStatusTone,
  StatusBadge,
} from '../../components/admin/StatusBadge';
import { FieldLayout } from '../../components/field/FieldLayout';
import { useFieldEvent } from '../../context/FieldEventContext';
import {
  ASSIGNMENT_STATUS_LABELS,
  ATTENDANCE_STATUS_LABELS,
  EVENT_TYPE_LABELS,
} from '../../lib/adminTypes';
import { downloadAuthFile } from '../../lib/api';
import type { UpcomingEventRecord } from '../../lib/fieldTypes';
import { apiFetch } from '../../lib/api';

function makeIcsFilename(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'event';
  return `${slug}.ics`;
}

export function FieldUpcomingEventsPage() {
  const { setActiveEventId } = useFieldEvent();

  const [events, setEvents] = useState<UpcomingEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadUpcoming = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ dateWIB: string; events: UpcomingEventRecord[] }>(
        '/api/events/upcoming'
      );
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load upcoming events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUpcoming();
  }, [loadUpcoming]);

  async function handleDownloadIcs(ev: UpcomingEventRecord) {
    setDownloadingId(ev.id);
    setFeedback(null);
    try {
      await downloadAuthFile(`/api/events/${ev.id}/ics`, makeIcsFilename(ev.name));
      setFeedback({
        type: 'success',
        message: `Calendar invite downloaded for ${ev.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not download calendar file',
      });
    } finally {
      setDownloadingId(null);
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
            aria-current="page"
            className="min-h-[44px] inline-flex items-center justify-center rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold"
          >
            My Upcoming
          </Link>
          <Link
            to="/app/book"
            className="min-h-[44px] inline-flex items-center justify-center rounded-lg text-on-surface-variant text-xs font-semibold hover:text-inverse-surface transition-colors"
          >
            Book Event
          </Link>
        </nav>

        <section>
          <h1 className="font-headline font-bold text-xl text-inverse-surface">Upcoming Events</h1>
          <p className="mt-1 text-xs text-on-surface-variant leading-relaxed">
            Your assigned schedule in WIB (Asia/Jakarta). Add dates directly to your calendar.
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

        {loading && <LoadingBlock label="Loading upcoming events..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={loadUpcoming} />}
        {!loading && !error && events.length === 0 && (
          <div className="space-y-4">
            <EmptyBlock
              icon="calendar_today"
              title="No upcoming assigned events"
              description="Open the Book Event tab to request available upcoming wedding, engagement, or birthday dates."
            />
            <Link
              to="/app/book"
              className="w-full min-h-[44px] rounded-xl bg-inverse-surface text-inverse-primary text-sm font-semibold inline-flex items-center justify-center"
            >
              Browse Open Events
            </Link>
          </div>
        )}

        {!loading && !error && events.length > 0 && (
          <ul className="space-y-3">
            {events.map((ev) => (
              <li
                key={ev.id}
                className="bg-surface-container-low border border-sand rounded-xl p-4 space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge
                      label={EVENT_TYPE_LABELS[ev.type]}
                      tone={ev.type === 'wedding' ? 'champagne' : 'neutral'}
                    />
                    {ev.isTodayWIB && <StatusBadge label="Today" tone="seated" />}
                    {ev.assignment && (
                      <StatusBadge
                        label={ASSIGNMENT_STATUS_LABELS[ev.assignment.status]}
                        tone={assignmentStatusTone(ev.assignment.status)}
                      />
                    )}
                    {ev.assignment?.attendanceStatus && (
                      <StatusBadge
                        label={ATTENDANCE_STATUS_LABELS[ev.assignment.attendanceStatus]}
                        tone={attendanceStatusTone(ev.assignment.attendanceStatus)}
                      />
                    )}
                  </div>
                  <h2 className="font-headline font-bold text-base text-inverse-surface leading-snug">
                    {ev.name}
                  </h2>
                  <p className="text-xs font-medium text-on-surface">{ev.restaurantName}</p>
                  {ev.restaurantAddress && (
                    <p className="text-xs text-on-surface-variant">{ev.restaurantAddress}</p>
                  )}
                </div>

                <div className="pt-2 border-t border-sand/70 text-xs font-semibold text-inverse-surface tabular-nums">
                  {formatWIB(ev.eventAt)}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={downloadingId === ev.id}
                    onClick={() => handleDownloadIcs(ev)}
                    className="flex-1 min-h-[44px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-inverse-surface disabled:opacity-60 transition-colors"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                      calendar_add_on
                    </span>
                    <span>
                      {downloadingId === ev.id ? 'Downloading...' : 'Add to Calendar'}
                    </span>
                  </button>

                  {ev.isTodayWIB && (
                    <Link
                      to="/app/seat"
                      onClick={() => setActiveEventId(ev.id)}
                      className="flex-1 min-h-[44px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-on-surface transition-colors"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                        event_seat
                      </span>
                      <span>Open Live Ops</span>
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </FieldLayout>
  );
}
