import {
  formatIDR,
  formatWIB,
  PAYMENT_METHODS,
  type PaymentMethod,
  toWIBInputParts,
  wibDateTimeToUtcIso,
} from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { AuthImage } from '../../components/admin/AuthImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { paymentStatusTone, StatusBadge } from '../../components/admin/StatusBadge';
import {
  type EventPaymentSummary,
  PAYMENT_METHOD_LABELS,
  type PaymentRecord,
} from '../../lib/adminTypes';
import { apiFetch, downloadAuthFile } from '../../lib/api';

interface PaymentsApiResponse {
  summary: {
    totalContractValue: number;
    totalCollected: number;
    totalOutstanding: number;
  };
  eventSummaries: EventPaymentSummary[];
  payments: PaymentRecord[];
}

export function AdminPaymentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'balances' | 'ledger'>('balances');
  const [data, setData] = useState<PaymentsApiResponse | null>(null);
  const [allEvents, setAllEvents] = useState<EventPaymentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [eventFilter, setEventFilter] = useState(searchParams.get('eventId') ?? '');
  const [methodFilter, setMethodFilter] = useState('');
  const [search, setSearch] = useState('');

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentRecord | null>(null);
  const [eventId, setEventId] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [dateWIB, setDateWIB] = useState('');
  const [timeWIB, setTimeWIB] = useState('12:00');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Lightbox
  const [receiptTarget, setReceiptTarget] = useState<PaymentRecord | null>(null);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<PaymentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (eventFilter) params.set('eventId', eventFilter);
      if (methodFilter) params.set('paymentMethod', methodFilter);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString();
      const res = await apiFetch<PaymentsApiResponse>(`/api/payments${qs ? `?${qs}` : ''}`);
      setData(res);
      if (!eventFilter) {
        setAllEvents(res.eventSummaries);
      } else {
        const allRes = await apiFetch<PaymentsApiResponse>('/api/payments');
        setAllEvents(allRes.eventSummaries);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payments');
    } finally {
      setLoading(false);
    }
  }, [eventFilter, methodFilter, search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  function handleEventFilterChange(nextEventId: string) {
    setEventFilter(nextEventId);
    const next = new URLSearchParams(searchParams);
    if (nextEventId) next.set('eventId', nextEventId);
    else next.delete('eventId');
    setSearchParams(next, { replace: true });
  }

  const payableEvents = allEvents.filter((ev) => ev.outstanding > 0);
  const canAddForCurrentFilter = eventFilter
    ? allEvents.some((ev) => ev.eventId === eventFilter && ev.outstanding > 0)
    : payableEvents.length > 0;

  function openCreate(defaultEventId?: string) {
    const candidateId = defaultEventId ?? (eventFilter || undefined);
    const target =
      (candidateId
        ? payableEvents.find((ev) => ev.eventId === candidateId)
        : undefined) ?? payableEvents[0];
    if (!target) return;

    const nowParts = toWIBInputParts(new Date());
    setEditing(null);
    setEventId(target.eventId);
    setAmountStr(String(target.outstanding));
    setDateWIB(nowParts.date);
    setTimeWIB(nowParts.time);
    setPaymentMethod('bank_transfer');
    setNotes('');
    setReceiptFile(null);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: PaymentRecord) {
    const parts = toWIBInputParts(target.paymentDate);
    setEditing(target);
    setEventId(target.eventId);
    setAmountStr(String(target.amount));
    setDateWIB(parts.date);
    setTimeWIB(parts.time);
    setPaymentMethod(target.paymentMethod);
    setNotes(target.notes ?? '');
    setReceiptFile(null);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const amount = Number(amountStr);
      if (!Number.isInteger(amount) || amount <= 0) {
        throw new Error('Payment amount must be a positive whole IDR integer.');
      }
      if (!editing && !receiptFile) {
        throw new Error('Proof of payment receipt image is required.');
      }
      const paymentDate = wibDateTimeToUtcIso(dateWIB, timeWIB);
      const formData = new FormData();
      if (!editing) formData.append('eventId', eventId);
      formData.append('amount', String(amount));
      formData.append('paymentDate', paymentDate);
      formData.append('paymentMethod', paymentMethod);
      formData.append('notes', notes.trim());
      if (receiptFile) {
        formData.append('receipt', receiptFile);
      }

      if (editing) {
        await apiFetch(`/api/payments/${editing.id}`, {
          method: 'PATCH',
          body: formData,
        });
      } else {
        await apiFetch('/api/payments', {
          method: 'POST',
          body: formData,
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save payment');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/payments/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete payment');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const selectedEventSummary = allEvents.find((e) => e.eventId === eventId);
  const amountPreview =
    amountStr.trim() !== '' && Number.isInteger(Number(amountStr)) && Number(amountStr) > 0
      ? formatIDR(Number(amountStr))
      : null;

  return (
    <AdminLayout
      title="Sales & Payments"
      subtitle="Track partial payments with receipts. Outstanding balances are calculated dynamically."
      actions={
        <button
          type="button"
          onClick={() => openCreate()}
          disabled={!canAddForCurrentFilter}
          title={!canAddForCurrentFilter ? 'No remaining outstanding balance' : undefined}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-50"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          Record Payment
        </button>
      }
    >
      <div className="space-y-5">
        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-surface-container-low border border-sand rounded-xl p-5">
              <p className="text-xs font-medium text-on-surface-variant">Contract Value</p>
              <p className="mt-2 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {formatIDR(data.summary.totalContractValue)}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-5">
              <p className="text-xs font-medium text-status-seated">Total Collected</p>
              <p className="mt-2 font-headline font-bold text-2xl text-status-seated tabular-nums">
                {formatIDR(data.summary.totalCollected)}
              </p>
            </div>
            <div className="bg-surface-container-low border border-champagne/70 rounded-xl p-5">
              <p className="text-xs font-medium text-status-warning">Outstanding Balance</p>
              <p className="mt-2 font-headline font-bold text-2xl text-status-warning tabular-nums">
                {formatIDR(data.summary.totalOutstanding)}
              </p>
            </div>
          </div>
        )}

        <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
          <div className="inline-flex rounded-lg bg-surface-container-high p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'balances'}
              onClick={() => setTab('balances')}
              className={`min-h-[36px] px-4 rounded-md text-xs font-semibold transition-colors ${
                tab === 'balances'
                  ? 'bg-inverse-surface text-inverse-primary'
                  : 'text-on-surface-variant hover:text-inverse-surface'
              }`}
            >
              Event Balances
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ledger'}
              onClick={() => setTab('ledger')}
              className={`min-h-[36px] px-4 rounded-md text-xs font-semibold transition-colors ${
                tab === 'ledger'
                  ? 'bg-inverse-surface text-inverse-primary'
                  : 'text-on-surface-variant hover:text-inverse-surface'
              }`}
            >
              Payment Ledger
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-56">
              <label htmlFor="payments-event-filter" className="block text-xs font-semibold text-on-surface-variant mb-1">
                Event
              </label>
              <select
                id="payments-event-filter"
                value={eventFilter}
                onChange={(e) => handleEventFilterChange(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                <option value="">All events</option>
                {allEvents.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.eventName}
                  </option>
                ))}
              </select>
            </div>

            {tab === 'ledger' && (
              <>
                <div className="w-40">
                  <label htmlFor="payments-method-filter" className="block text-xs font-semibold text-on-surface-variant mb-1">
                    Method
                  </label>
                  <select
                    id="payments-method-filter"
                    value={methodFilter}
                    onChange={(e) => setMethodFilter(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                  >
                    <option value="">All methods</option>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-48">
                  <label htmlFor="payments-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
                    Search
                  </label>
                  <input
                    id="payments-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Event or note..."
                    className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {loading && <LoadingBlock label="Loading payment records..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={load} />}

        {!loading && !error && data && tab === 'balances' && (
          data.eventSummaries.length === 0 ? (
            <EmptyBlock
              icon="payments"
              title="No events to display"
              description="Create an event first to track contract prices and partial payment balances."
            />
          ) : (
            <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                      <th className="py-3 pl-5 pr-3">Event</th>
                      <th className="py-3 px-3 text-right">Price</th>
                      <th className="py-3 px-3 text-right">Collected</th>
                      <th className="py-3 px-3 text-right">Outstanding</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 pl-3 pr-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand/60 text-sm">
                    {data.eventSummaries.map((ev) => (
                      <tr key={ev.eventId} className="hover:bg-surface-container/40">
                        <td className="py-3.5 pl-5 pr-3">
                          <p className="font-semibold text-inverse-surface">{ev.eventName}</p>
                          <p className="text-xs text-on-surface-variant tabular-nums">
                            {ev.restaurantName} · {formatWIB(ev.eventAt)} · {ev.paymentCount} receipt(s)
                          </p>
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {formatIDR(ev.price)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-status-seated tabular-nums whitespace-nowrap">
                          {formatIDR(ev.paidAmount)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              ev.outstanding > 0
                                ? 'text-status-warning'
                                : ev.outstanding < 0
                                  ? 'text-status-reserved'
                                  : 'text-status-seated'
                            }
                          >
                            {formatIDR(ev.outstanding)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <StatusBadge
                            label={
                              ev.paymentStatus.charAt(0).toUpperCase() + ev.paymentStatus.slice(1)
                            }
                            tone={paymentStatusTone(ev.paymentStatus)}
                          />
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          {ev.outstanding <= 0 ? (
                            <button
                              type="button"
                              disabled
                              title="No remaining outstanding balance"
                              className="min-h-[34px] px-3 rounded-lg border border-sand bg-surface-container-high text-on-surface-variant text-xs font-medium opacity-75"
                            >
                              Fully Paid
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openCreate(ev.eventId)}
                              className="min-h-[34px] px-3 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85"
                            >
                              + Add Payment
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}

        {!loading && !error && data && tab === 'ledger' && (
          data.payments.length === 0 ? (
            <EmptyBlock
              icon="receipt_long"
              title="No payment receipts found"
              description="Record a deposit or full payment with a proof-of-payment image."
              actionLabel={canAddForCurrentFilter ? 'Record Payment' : undefined}
              onAction={canAddForCurrentFilter ? () => openCreate() : undefined}
            />
          ) : (
            <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                      <th className="py-3 pl-5 pr-3">Event</th>
                      <th className="py-3 px-3">Date (WIB)</th>
                      <th className="py-3 px-3">Method</th>
                      <th className="py-3 px-3 text-right">Amount</th>
                      <th className="py-3 px-3">Receipt</th>
                      <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand/60 text-sm">
                    {data.payments.map((p) => (
                      <tr key={p.id} className="hover:bg-surface-container/40">
                        <td className="py-3.5 pl-5 pr-3">
                          <p className="font-semibold text-inverse-surface">{p.eventName}</p>
                          {p.notes && (
                            <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1">
                              {p.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                          {formatWIB(p.paymentDate)}
                        </td>
                        <td className="py-3.5 px-3">
                          <StatusBadge
                            label={PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod}
                            tone="neutral"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-status-seated tabular-nums whitespace-nowrap">
                          {formatIDR(p.amount)}
                        </td>
                        <td className="py-3.5 px-3">
                          {p.receiptUrl ? (
                            <button
                              type="button"
                              onClick={() => setReceiptTarget(p)}
                              className="text-xs font-semibold text-secondary underline hover:text-inverse-surface"
                            >
                              View proof
                            </button>
                          ) : (
                            <span className="text-xs text-on-surface-variant">None</span>
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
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
          )
        )}
      </div>

      {/* Create / Edit Payment Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Payment' : 'Record Payment'}
        subtitle={
          editing
            ? 'Upload a new receipt image only if replacing the existing proof.'
            : 'Attach proof of payment image (JPEG, PNG, or WebP, max 10 MB).'
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="payment-event" className="block text-xs font-semibold text-inverse-surface mb-1">
              Event
            </label>
            <select
              id="payment-event"
              disabled={editing !== null}
              value={eventId}
              onChange={(e) => {
                const nextId = e.target.value;
                setEventId(nextId);
                if (!editing) {
                  const nextEvent = payableEvents.find((ev) => ev.eventId === nextId);
                  if (nextEvent) {
                    setAmountStr(String(nextEvent.outstanding));
                  }
                }
              }}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm disabled:opacity-60"
            >
              {(editing ? allEvents : payableEvents).map((ev) => (
                <option key={ev.eventId} value={ev.eventId}>
                  {ev.eventName} (Outstanding: {formatIDR(ev.outstanding)})
                </option>
              ))}
            </select>
            {selectedEventSummary && !editing && (
              <p className="mt-1 text-[11px] text-on-surface-variant tabular-nums">
                Price {formatIDR(selectedEventSummary.price)} · Paid{' '}
                {formatIDR(selectedEventSummary.paidAmount)} · Remaining{' '}
                {formatIDR(selectedEventSummary.outstanding)}
              </p>
            )}
            {!editing && selectedEventSummary && selectedEventSummary.outstanding <= 0 && (
              <p role="alert" className="mt-2 bg-status-warning-bg border border-status-warning/30 rounded-lg px-3 py-2 text-xs font-medium text-status-warning">
                This event has no remaining outstanding balance. New payments cannot be added.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="payment-amount" className="block text-xs font-semibold text-inverse-surface mb-1">
                Amount (IDR)
              </label>
              <input
                id="payment-amount"
                type="number"
                min={1}
                step={1}
                required
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
              {amountPreview && (
                <p className="mt-1 text-[11px] font-medium text-status-seated tabular-nums">
                  {amountPreview}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="payment-method" className="block text-xs font-semibold text-inverse-surface mb-1">
                Payment Method
              </label>
              <select
                id="payment-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="payment-date" className="block text-xs font-semibold text-inverse-surface mb-1">
                Payment Date (WIB)
              </label>
              <input
                id="payment-date"
                type="date"
                required
                value={dateWIB}
                onChange={(e) => setDateWIB(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="payment-time" className="block text-xs font-semibold text-inverse-surface mb-1">
                Payment Time (WIB)
              </label>
              <input
                id="payment-time"
                type="time"
                required
                value={timeWIB}
                onChange={(e) => setTimeWIB(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="payment-receipt" className="block text-xs font-semibold text-inverse-surface mb-1">
              {editing ? 'Replace Receipt Image (optional)' : 'Proof of Payment Receipt'}
            </label>
            <input
              id="payment-receipt"
              type="file"
              required={!editing}
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm text-on-surface file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-sand file:bg-surface-container-high file:text-xs file:font-semibold file:text-inverse-surface"
            />
          </div>

          <div>
            <label htmlFor="payment-notes" className="block text-xs font-semibold text-inverse-surface mb-1">
              Notes (optional)
            </label>
            <textarea
              id="payment-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., DP 50% transfer from BCA"
              className="w-full px-3 py-2 rounded-lg border border-sand bg-surface-container-lowest text-sm"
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
              disabled={
                saving ||
                (!editing && (!selectedEventSummary || selectedEventSummary.outstanding <= 0))
              }
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Record Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Receipt Lightbox */}
      <Modal
        open={receiptTarget !== null}
        onClose={() => setReceiptTarget(null)}
        title={`Receipt: ${receiptTarget?.eventName ?? ''}`}
        subtitle={
          receiptTarget
            ? `${formatIDR(receiptTarget.amount)} · ${PAYMENT_METHOD_LABELS[receiptTarget.paymentMethod]} · ${formatWIB(receiptTarget.paymentDate)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {receiptTarget?.receiptUrl && (
          <div className="space-y-4">
            <div className="flex justify-center bg-surface-container rounded-xl p-3 border border-sand">
              <AuthImage
                src={receiptTarget.receiptUrl}
                alt={`Payment receipt for ${receiptTarget.eventName}`}
                className="max-h-[60vh] w-auto rounded-lg object-contain"
                fallback={
                  <p className="text-xs text-status-danger py-10">Could not load receipt image.</p>
                }
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  downloadAuthFile(
                    receiptTarget.receiptUrl!,
                    `receipt-${receiptTarget.id.slice(0, 8)}.jpg`
                  )
                }
                className="min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85"
              >
                Download Receipt
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        destructive
        title="Delete Payment Record"
        description={`Delete payment of ${deleteTarget ? formatIDR(deleteTarget.amount) : ''} for "${deleteTarget?.eventName ?? ''}"? The event outstanding balance will recalculate immediately.`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
