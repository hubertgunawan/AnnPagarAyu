import { formatIDR, formatWIB } from '@ann/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { eventStatusTone, paymentStatusTone, StatusBadge } from '../../components/admin/StatusBadge';
import {
  type DashboardResponse,
  EVENT_STATUS_LABELS,
  EVENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';
import { EASE_GENTLE, gsap, prefersReducedMotion } from '../../lib/motion';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function AdminDashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const hasAnimatedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardResponse>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useLayoutEffect(() => {
    if (loading || error || !data || hasAnimatedRef.current) return;
    if (prefersReducedMotion() || !contentRef.current) return;
    hasAnimatedRef.current = true;

    const ctx = gsap.context(() => {
      gsap.from('[data-gsap="kpi-card"]', {
        y: 12,
        opacity: 0,
        duration: 0.4,
        stagger: 0.06,
        ease: EASE_GENTLE,
        clearProps: 'transform,opacity',
      });
    }, contentRef);

    return () => ctx.revert();
  }, [loading, error, data]);

  return (
    <AdminLayout
      title="Dashboard"
      subtitle="Live overview of upcoming events, payments, and operational attention items"
      actions={
        <Link
          to="/admin/events?new=1"
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          New Event
        </Link>
      }
    >
      {loading && <LoadingBlock label="Loading dashboard metrics..." />}
      {!loading && error && <ErrorBlock message={error} onRetry={load} />}
      {!loading && !error && data && (
        <div ref={contentRef} className="space-y-6">
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div
              data-gsap="kpi-card"
              className="bg-surface-container-low border border-sand rounded-xl p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-on-surface-variant">Upcoming Events</span>
                <span className="w-8 h-8 rounded-lg bg-surface-container-high flex items-center justify-center text-secondary">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    event_available
                  </span>
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="font-headline font-bold text-3xl text-inverse-surface tabular-nums">
                  {data.kpis.upcomingEventsCount}
                </span>
                <span className="text-xs text-on-surface-variant">From today (WIB)</span>
              </div>
            </div>

            <div
              data-gsap="kpi-card"
              className="bg-surface-container-low border border-sand rounded-xl p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-on-surface-variant">
                  Total Revenue Collected
                </span>
                <span className="w-8 h-8 rounded-lg bg-status-seated-bg flex items-center justify-center text-status-seated">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    payments
                  </span>
                </span>
              </div>
              <p className="mt-3 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {formatIDR(data.kpis.totalRevenueCollected)}
              </p>
            </div>

            <div
              data-gsap="kpi-card"
              className="bg-surface-container-low border border-champagne/70 rounded-xl p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-status-warning">Outstanding Balance</span>
                <span className="w-8 h-8 rounded-lg bg-status-warning-bg flex items-center justify-center text-status-warning">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    account_balance_wallet
                  </span>
                </span>
              </div>
              <p className="mt-3 font-headline font-bold text-2xl text-status-warning tabular-nums">
                {formatIDR(data.kpis.totalOutstanding)}
              </p>
            </div>

            <div
              data-gsap="kpi-card"
              className="bg-surface-container-low border border-sand rounded-xl p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-on-surface-variant">
                  Pending Booking Requests
                </span>
                <span className="w-8 h-8 rounded-lg bg-surface-container-high flex items-center justify-center text-secondary">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    pending_actions
                  </span>
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="font-headline font-bold text-3xl text-inverse-surface tabular-nums">
                  {data.kpis.pendingBookingRequestsCount}
                </span>
                <Link
                  to="/admin/assignments"
                  className="text-xs text-secondary font-semibold hover:text-inverse-surface transition-colors"
                >
                  {data.kpis.pendingBookingRequestsCount > 0 ? 'Review queue' : 'Manage staff'}
                </Link>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 bg-surface-container-low border border-sand rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-sand flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline font-bold text-base text-inverse-surface">
                    Upcoming Events
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    Next scheduled receptions, engagements, and birthdays
                  </p>
                </div>
                <Link
                  to="/admin/events"
                  className="text-xs font-semibold text-secondary hover:text-inverse-surface transition-colors"
                >
                  View all events
                </Link>
              </div>

              {data.upcomingEvents.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium text-inverse-surface">No upcoming events yet</p>
                  <p className="text-xs text-on-surface-variant mt-1">
                    Create an event to start tracking guests, staffing, and payments.
                  </p>
                  <Link
                    to="/admin/events?new=1"
                    className="inline-flex mt-4 min-h-[40px] px-4 items-center rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85 transition-colors"
                  >
                    Create first event
                  </Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                        <th className="py-3 pl-5 pr-3">Event</th>
                        <th className="py-3 px-3">Type</th>
                        <th className="py-3 px-3">Date &amp; Time</th>
                        <th className="py-3 px-3">Staffing</th>
                        <th className="py-3 px-3 text-right">Price</th>
                        <th className="py-3 px-3 text-right">Outstanding</th>
                        <th className="py-3 pl-3 pr-5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand/60 text-xs">
                      {data.upcomingEvents.map((ev) => {
                        const understaffed = ev.assignedCount < ev.bridesmaidTotal;
                        const overstaffed = ev.assignedCount > ev.bridesmaidTotal;
                        return (
                          <tr key={ev.id} className="hover:bg-surface-container/50 transition-colors">
                            <td className="py-3.5 pl-5 pr-3">
                              <Link
                                to={`/admin/guests?eventId=${ev.id}`}
                                className="font-semibold text-inverse-surface hover:underline"
                              >
                                {ev.name}
                              </Link>
                              <p className="text-[11px] text-on-surface-variant mt-0.5">
                                {ev.restaurantName}
                              </p>
                            </td>
                            <td className="py-3.5 px-3">
                              <StatusBadge
                                label={EVENT_TYPE_LABELS[ev.type]}
                                tone={ev.type === 'wedding' ? 'champagne' : 'neutral'}
                              />
                            </td>
                            <td className="py-3.5 px-3 text-on-surface-variant tabular-nums whitespace-nowrap">
                              {formatWIB(ev.eventAt)}
                            </td>
                            <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  understaffed
                                    ? 'text-status-warning'
                                    : overstaffed
                                      ? 'text-status-reserved'
                                      : 'text-inverse-surface'
                                }`}
                                title={
                                  understaffed
                                    ? 'Understaffed'
                                    : overstaffed
                                      ? 'Overstaffed'
                                      : 'Staffed'
                                }
                              >
                                {(understaffed || overstaffed) && (
                                  <span
                                    aria-hidden="true"
                                    className="material-symbols-outlined text-[14px]"
                                  >
                                    warning
                                  </span>
                                )}
                                {ev.assignedCount}/{ev.bridesmaidTotal}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-right font-medium text-inverse-surface tabular-nums whitespace-nowrap">
                              {formatIDR(ev.price)}
                            </td>
                            <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                              <Link
                                to={`/admin/payments?eventId=${ev.id}`}
                                className={`font-semibold hover:underline ${
                                  ev.outstanding > 0
                                    ? 'text-status-warning'
                                    : ev.outstanding < 0
                                      ? 'text-status-reserved'
                                      : 'text-status-seated'
                                }`}
                              >
                                {formatIDR(ev.outstanding)}
                              </Link>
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
                            <td className="py-3.5 pl-3 pr-5 text-right">
                              <StatusBadge
                                label={EVENT_STATUS_LABELS[ev.status]}
                                tone={eventStatusTone(ev.status)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-4 space-y-5">
              <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-sand flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline font-bold text-base text-inverse-surface">
                      Recent Payments
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5">Latest recorded receipts</p>
                  </div>
                  <Link
                    to="/admin/payments"
                    className="text-xs font-semibold text-secondary hover:text-inverse-surface transition-colors"
                  >
                    Ledger
                  </Link>
                </div>
                {data.recentPayments.length === 0 ? (
                  <p className="p-5 text-xs text-on-surface-variant">
                    No payments recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-sand/60">
                    {data.recentPayments.map((payment) => (
                      <li key={payment.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-inverse-surface truncate">
                            {payment.eventName}
                          </p>
                          <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
                            {PAYMENT_METHOD_LABELS[payment.paymentMethod]} · {formatWIB(payment.paymentDate)}
                          </p>
                        </div>
                        <span className="text-xs font-bold text-status-seated tabular-nums whitespace-nowrap">
                          {formatIDR(payment.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-sand flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline font-bold text-base text-inverse-surface">
                      Pending Bookings
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      Bridesmaid requests awaiting review
                    </p>
                  </div>
                  <StatusBadge
                    label={String(data.kpis.pendingBookingRequestsCount)}
                    tone={data.kpis.pendingBookingRequestsCount > 0 ? 'warning' : 'neutral'}
                  />
                </div>
                {data.pendingBookings.length === 0 ? (
                  <p className="p-5 text-xs text-on-surface-variant">
                    No pending booking requests right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-sand/60">
                    {data.pendingBookings.map((booking) => (
                      <li key={booking.id}>
                        <Link
                          to={`/admin/assignments?eventId=${booking.eventId}`}
                          className="p-4 flex items-center gap-3 hover:bg-surface-container/50 transition-colors"
                        >
                          <div className="w-8 h-8 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center text-[11px] font-bold shrink-0">
                            {getInitials(booking.userName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-inverse-surface truncate">
                              {booking.userName}
                            </p>
                            <p className="text-[11px] text-on-surface-variant truncate">
                              {booking.eventName} · {formatWIB(booking.eventAt)}
                            </p>
                          </div>
                          <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-on-surface-variant">
                            chevron_right
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div
                className={`border rounded-xl p-4 flex items-start gap-3 ${
                  data.kpis.failedPhotoUploadsCount > 0
                    ? 'bg-status-danger-bg/60 border-status-danger/30'
                    : 'bg-surface-container-low border-sand'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    data.kpis.failedPhotoUploadsCount > 0
                      ? 'bg-status-danger-bg text-status-danger'
                      : 'bg-status-seated-bg text-status-seated'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    {data.kpis.failedPhotoUploadsCount > 0 ? 'cloud_off' : 'cloud_done'}
                  </span>
                </span>
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-inverse-surface">
                    Attendance Photo Sync
                  </h3>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    {data.kpis.failedPhotoUploadsCount > 0
                      ? `${data.kpis.failedPhotoUploadsCount} attendance photo(s) failed to upload and need retry.`
                      : 'All recorded attendance photos are synced.'}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </AdminLayout>
  );
}
