import {
  BRIDESMAID_ATTENDANCE_STATUSES,
  type BridesmaidAttendanceStatus,
  formatWIB,
} from '@ann/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { AuthImage } from '../../components/admin/AuthImage';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import {
  assignmentStatusTone,
  attendanceStatusTone,
  eventStatusTone,
  StatusBadge,
} from '../../components/admin/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import {
  ASSIGNMENT_STATUS_LABELS,
  type AssignmentRecord,
  ATTENDANCE_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  type EventAssignmentsResponse,
  type EventRecord,
} from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function AdminAssignmentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState(searchParams.get('eventId') ?? '');

  const [data, setData] = useState<EventAssignmentsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [assigning, setAssigning] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<AssignmentRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);
    try {
      const res = await apiFetch<{ events: EventRecord[] }>('/api/events');
      setEvents(res.events);
      const paramId = searchParams.get('eventId');
      if (paramId && res.events.some((ev) => ev.id === paramId)) {
        setSelectedEventId(paramId);
      } else if (res.events.length > 0) {
        const preferred =
          res.events.find((ev) => ev.bookedCount > 0) ??
          res.events.find((ev) => ev.status !== 'cancelled') ??
          res.events[0];
        setSelectedEventId((prev) =>
          prev && res.events.some((ev) => ev.id === prev) ? prev : preferred.id
        );
      } else {
        setSelectedEventId('');
      }
    } catch (err) {
      setEventsError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setEventsLoading(false);
    }
  }, [searchParams]);

  const loadAssignments = useCallback(async (eventId: string) => {
    if (!eventId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<EventAssignmentsResponse>(`/api/events/${eventId}/assignments`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load event staffing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (selectedEventId) {
      loadAssignments(selectedEventId);
    }
  }, [selectedEventId, loadAssignments]);

  function handleSelectEvent(eventId: string) {
    setSelectedEventId(eventId);
    setActionError(null);
    const next = new URLSearchParams(searchParams);
    if (eventId) next.set('eventId', eventId);
    else next.delete('eventId');
    setSearchParams(next, { replace: true });
  }

  async function refreshCurrent() {
    await Promise.all([loadAssignments(selectedEventId), loadEvents()]);
  }

  async function updateAssignment(
    assignmentId: string,
    payload: {
      status?: 'assigned' | 'closed' | 'cancelled';
      attendanceStatus?: BridesmaidAttendanceStatus | null;
      cancelReason?: string | null;
    }
  ) {
    setBusyId(assignmentId);
    setActionError(null);
    try {
      await apiFetch(`/api/assignments/${assignmentId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await refreshCurrent();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update assignment');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDirectAssign() {
    if (!selectedEventId || !selectedUserId) return;
    setAssigning(true);
    setActionError(null);
    try {
      await apiFetch(`/api/events/${selectedEventId}/assignments`, {
        method: 'POST',
        body: JSON.stringify({ userId: selectedUserId }),
      });
      setAssignModalOpen(false);
      setSelectedUserId('');
      await refreshCurrent();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not assign staff member');
    } finally {
      setAssigning(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setActionError(null);
    try {
      await apiFetch(`/api/assignments/${cancelTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cancelled',
          cancelReason: cancelReason.trim() || null,
        }),
      });
      setCancelTarget(null);
      setCancelReason('');
      await refreshCurrent();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not cancel assignment');
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  }

  const bookedRows = data?.assignments.filter((a) => a.status === 'booked') ?? [];
  const assignedRows = data?.assignments.filter((a) => a.status === 'assigned') ?? [];
  const historyRows =
    data?.assignments.filter((a) => a.status === 'closed' || a.status === 'cancelled') ?? [];

  const staffing = data?.staffing;
  const willOverstaff =
    staffing !== undefined && staffing.assignedCount + 1 > staffing.target;

  return (
    <AdminLayout
      title="Staff & Bookings"
      subtitle="Approve bridesmaid booking requests, manage staffing targets, and record attendance"
      actions={
        isAdmin && data && data.event.status !== 'cancelled' ? (
          <button
            type="button"
            onClick={() => {
              setSelectedUserId(data.availableStaff[0]?.id ?? '');
              setAssignModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
              person_add
            </span>
            Assign Staff
          </button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {eventsLoading && <LoadingBlock label="Loading events..." />}
        {!eventsLoading && eventsError && <ErrorBlock message={eventsError} onRetry={loadEvents} />}
        {!eventsLoading && !eventsError && events.length === 0 && (
          <EmptyBlock
            icon="event"
            title="No events available"
            description="Create an event first before reviewing booking requests or assigning staff."
          />
        )}

        {!eventsLoading && !eventsError && events.length > 0 && (
          <>
            <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
              <div className="flex-1 min-w-[260px]">
                <label
                  htmlFor="assignments-event-select"
                  className="block text-xs font-semibold text-on-surface-variant mb-1"
                >
                  Select Event
                </label>
                <select
                  id="assignments-event-select"
                  value={selectedEventId}
                  onChange={(e) => handleSelectEvent(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-inverse-surface"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({ev.restaurantName}) · Staff {ev.assignedCount}/{ev.bridesmaidTotal}
                      {ev.bookedCount > 0 ? ` · ${ev.bookedCount} pending` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {data && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                  <StatusBadge
                    label={EVENT_STATUS_LABELS[data.event.status]}
                    tone={eventStatusTone(data.event.status)}
                  />
                  <span className="tabular-nums">{formatWIB(data.event.eventAt)}</span>
                  <Link
                    to={`/admin/layouts?eventId=${data.event.id}`}
                    className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-sand bg-surface-container-lowest font-semibold text-inverse-surface hover:border-inverse-surface"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                      grid_view
                    </span>
                    Open Layout
                  </Link>
                </div>
              )}
            </div>

            {actionError && (
              <div
                role="alert"
                className="bg-status-danger-bg border border-status-danger/30 rounded-xl px-4 py-3 text-xs font-medium text-status-danger flex items-center justify-between gap-2"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="font-semibold underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {loading && <LoadingBlock label="Loading staffing queue..." />}
            {!loading && error && (
              <ErrorBlock message={error} onRetry={() => loadAssignments(selectedEventId)} />
            )}

            {!loading && !error && data && staffing && (
              <div className="space-y-5">
                {/* Non-blocking Staffing Warning / Status Banner */}
                <section
                  aria-label="Staffing summary"
                  className={`border rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 ${
                    staffing.state === 'understaffed'
                      ? 'bg-status-warning-bg border-status-warning/40'
                      : staffing.state === 'overstaffed'
                        ? 'bg-status-reserved-bg border-status-reserved/40'
                        : 'bg-status-seated-bg border-status-seated/40'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={`material-symbols-outlined text-[22px] mt-0.5 ${
                        staffing.state === 'understaffed'
                          ? 'text-status-warning'
                          : staffing.state === 'overstaffed'
                            ? 'text-status-reserved'
                            : 'text-status-seated'
                      }`}
                    >
                      {staffing.state === 'exact' ? 'check_circle' : 'warning'}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-inverse-surface">
                        {staffing.state === 'understaffed'
                          ? `Understaffed by ${Math.abs(staffing.difference)} bridesmaid${Math.abs(staffing.difference) === 1 ? '' : 's'}`
                          : staffing.state === 'overstaffed'
                            ? `Overstaffed by ${staffing.difference} bridesmaid${staffing.difference === 1 ? '' : 's'}`
                            : 'Staffing target met'}
                      </p>
                      <p className="text-xs text-on-surface mt-0.5">
                        {staffing.state === 'exact'
                          ? 'The assigned team matches the target headcount for this event.'
                          : 'Admins are not blocked from assigning fewer or more staff than the target.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-5 text-center tabular-nums">
                    <div>
                      <p className="font-headline font-bold text-xl text-inverse-surface">
                        {staffing.assignedCount}/{staffing.target}
                      </p>
                      <p className="text-[11px] font-medium text-on-surface-variant">Assigned</p>
                    </div>
                    <div>
                      <p className="font-headline font-bold text-xl text-status-warning">
                        {staffing.bookedCount}
                      </p>
                      <p className="text-[11px] font-medium text-on-surface-variant">Booked</p>
                    </div>
                    <div>
                      <p className="font-headline font-bold text-xl text-status-danger">
                        {staffing.cancelledCount}
                      </p>
                      <p className="text-[11px] font-medium text-on-surface-variant">Cancelled</p>
                    </div>
                  </div>
                </section>

                {/* Booked Requests Queue (Shown First) */}
                <section className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-sand flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline font-bold text-base text-inverse-surface">
                        Pending Booking Requests
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Staff who requested this event slot, ordered oldest first
                      </p>
                    </div>
                    <StatusBadge
                      label={`${bookedRows.length} pending`}
                      tone={bookedRows.length > 0 ? 'warning' : 'neutral'}
                    />
                  </div>

                  {bookedRows.length === 0 ? (
                    <p className="p-5 text-xs text-on-surface-variant">
                      No pending booking requests for this event.
                    </p>
                  ) : (
                    <ul className="divide-y divide-sand/60">
                      {bookedRows.map((row) => (
                        <li
                          key={row.id}
                          className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <AuthImage
                              src={row.userPhotoUrl}
                              alt={row.userName}
                              width={40}
                              height={40}
                              className="w-10 h-10 rounded-full object-cover border border-sand shrink-0"
                              fallback={
                                <div className="w-10 h-10 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center text-xs font-bold shrink-0">
                                  {getInitials(row.userName)}
                                </div>
                              }
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-inverse-surface truncate">
                                  {row.userName}
                                </p>
                                <StatusBadge label={row.userRole} tone="neutral" />
                                <StatusBadge label="Booked" tone="warning" />
                              </div>
                              <p className="text-xs text-on-surface-variant mt-0.5 tabular-nums">
                                @{row.username}
                                {row.requestedAt ? ` · Requested ${formatWIB(row.requestedAt)}` : ''}
                              </p>
                            </div>
                          </div>

                          {isAdmin ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyId === row.id}
                                onClick={() => updateAssignment(row.id, { status: 'assigned' })}
                                className="min-h-[38px] px-3.5 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85 disabled:opacity-60"
                              >
                                {busyId === row.id ? 'Updating...' : 'Approve & Assign'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === row.id}
                                onClick={() => updateAssignment(row.id, { status: 'closed' })}
                                className="min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface disabled:opacity-60"
                              >
                                Close Request
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-on-surface-variant">
                              Awaiting admin approval
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Assigned Team + Attendance Tracking */}
                <section className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-sand flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline font-bold text-base text-inverse-surface">
                        Assigned Team &amp; Attendance
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Admins and leaders can mark attendance for bridesmaid performance reports
                      </p>
                    </div>
                    <StatusBadge label={`${assignedRows.length} assigned`} tone="seated" />
                  </div>

                  {assignedRows.length === 0 ? (
                    <p className="p-5 text-xs text-on-surface-variant">
                      No staff assigned yet. Approve a pending request or assign staff directly.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                            <th className="py-3 pl-5 pr-3">Staff Member</th>
                            <th className="py-3 px-3">Assigned (WIB)</th>
                            <th className="py-3 px-3">Attendance</th>
                            {isAdmin && <th className="py-3 pl-3 pr-5 text-right">Actions</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-sand/60 text-xs">
                          {assignedRows.map((row) => (
                            <tr key={row.id} className="hover:bg-surface-container/40 transition-colors">
                              <td className="py-3.5 pl-5 pr-3">
                                <div className="flex items-center gap-3">
                                  <AuthImage
                                    src={row.userPhotoUrl}
                                    alt={row.userName}
                                    width={36}
                                    height={36}
                                    className="w-9 h-9 rounded-full object-cover border border-sand shrink-0"
                                    fallback={
                                      <div className="w-9 h-9 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center text-[11px] font-bold shrink-0">
                                        {getInitials(row.userName)}
                                      </div>
                                    }
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-sm text-inverse-surface truncate">
                                      {row.userName}
                                    </p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="text-on-surface-variant">@{row.username}</span>
                                      <StatusBadge label={row.userRole} tone="neutral" />
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-3 text-on-surface-variant tabular-nums whitespace-nowrap">
                                {row.assignedAt ? formatWIB(row.assignedAt) : '-'}
                              </td>
                              <td className="py-3.5 px-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {BRIDESMAID_ATTENDANCE_STATUSES.map((statusOption) => {
                                    const active = row.attendanceStatus === statusOption;
                                    const activeClasses =
                                      statusOption === 'present'
                                        ? 'bg-status-seated text-white border-status-seated'
                                        : statusOption === 'late'
                                          ? 'bg-status-warning text-white border-status-warning'
                                          : 'bg-status-danger text-white border-status-danger';
                                    return (
                                      <button
                                        key={statusOption}
                                        type="button"
                                        disabled={busyId === row.id}
                                        aria-pressed={active}
                                        onClick={() =>
                                          updateAssignment(row.id, {
                                            attendanceStatus: active ? null : statusOption,
                                          })
                                        }
                                        className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-60 ${
                                          active
                                            ? activeClasses
                                            : 'border-sand bg-surface-container-lowest text-on-surface hover:border-inverse-surface'
                                        }`}
                                      >
                                        {ATTENDANCE_STATUS_LABELS[statusOption]}
                                      </button>
                                    );
                                  })}
                                  {row.attendanceStatus && (
                                    <StatusBadge
                                      label={ATTENDANCE_STATUS_LABELS[row.attendanceStatus]}
                                      tone={attendanceStatusTone(row.attendanceStatus)}
                                    />
                                  )}
                                </div>
                              </td>
                              {isAdmin && (
                                <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    disabled={busyId === row.id}
                                    onClick={() => {
                                      setCancelTarget(row);
                                      setCancelReason('');
                                    }}
                                    className="min-h-[34px] px-3 rounded-lg border border-status-danger/30 bg-surface-container-lowest font-medium text-status-danger hover:bg-status-danger-bg disabled:opacity-60"
                                  >
                                    Cancel
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Closed & Cancelled History */}
                {historyRows.length > 0 && (
                  <section className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-sand">
                      <h2 className="font-headline font-bold text-base text-inverse-surface">
                        Closed &amp; Cancelled History
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Cancelled assignments are retained permanently for performance reporting
                      </p>
                    </div>
                    <ul className="divide-y divide-sand/60">
                      {historyRows.map((row) => (
                        <li
                          key={row.id}
                          className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-inverse-surface">
                                {row.userName}
                              </span>
                              <StatusBadge
                                label={ASSIGNMENT_STATUS_LABELS[row.status]}
                                tone={assignmentStatusTone(row.status)}
                              />
                            </div>
                            {row.cancelReason && (
                              <p className="text-on-surface mt-1">Reason: {row.cancelReason}</p>
                            )}
                          </div>
                          <span className="text-on-surface-variant tabular-nums whitespace-nowrap">
                            {row.status === 'cancelled' && row.cancelledAt
                              ? `Cancelled ${formatWIB(row.cancelledAt)}`
                              : `Updated ${formatWIB(row.updatedAt)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Direct Assign Modal */}
      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title="Assign Staff Directly"
        subtitle={
          data
            ? `${data.event.name} (${staffing?.assignedCount ?? 0}/${staffing?.target ?? 0} assigned)`
            : undefined
        }
      >
        {data && data.availableStaff.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-on-surface">
              All active bridesmaids and leaders already have a booking or assignment record for this event.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {willOverstaff && (
              <div className="bg-status-reserved-bg border border-status-reserved/30 rounded-lg px-3.5 py-2.5 text-xs text-status-reserved font-medium flex items-start gap-2">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px] mt-0.5">
                  warning
                </span>
                <span>
                  Assigning another staff member will exceed the event target of{' '}
                  {staffing?.target ?? 0}. You can still proceed.
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="direct-assign-staff"
                className="block text-xs font-semibold text-inverse-surface mb-1"
              >
                Bridesmaid or Leader
              </label>
              <select
                id="direct-assign-staff"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {data?.availableStaff.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.name} (@{staff.username}) · {staff.role}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assigning || !selectedUserId}
                onClick={handleDirectAssign}
                className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
              >
                {assigning ? 'Assigning...' : 'Assign Staff'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Soft Cancel Modal */}
      <Modal
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        title="Cancel Assignment"
        subtitle="Cancelled assignments are kept on record for performance reporting."
      >
        <div className="space-y-4">
          <p className="text-sm text-on-surface">
            Cancel <strong className="text-inverse-surface">{cancelTarget?.userName}</strong> from{' '}
            <strong className="text-inverse-surface">{data?.event.name}</strong>?
          </p>
          <div>
            <label
              htmlFor="cancel-assignment-reason"
              className="block text-xs font-semibold text-inverse-surface mb-1"
            >
              Reason (optional)
            </label>
            <textarea
              id="cancel-assignment-reason"
              rows={3}
              maxLength={500}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g., Schedule conflict reported 2 days before event"
              className="w-full px-3 py-2 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
            >
              Keep Assignment
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={handleConfirmCancel}
              className="min-h-[42px] px-4 rounded-lg bg-status-danger text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
            </button>
          </div>
        </div>
      </Modal>
    </AdminLayout>
  );
}
