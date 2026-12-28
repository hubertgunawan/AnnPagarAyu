import {
  formatIDR,
  formatWIB,
  PURCHASE_TYPES,
  type PurchaseType,
  toWIBInputParts,
  wibDateTimeToUtcIso,
} from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { assetStatusTone, StatusBadge } from '../../components/admin/StatusBadge';
import { ASSET_STATUS_LABELS, type PurchaseRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

interface PurchasesResponse {
  totals: {
    allAmount: number;
    assetAmount: number;
    nonAssetAmount: number;
    count: number;
  };
  purchases: PurchaseRecord[];
}

export function AdminPurchasesPage() {
  const [data, setData] = useState<PurchasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PurchaseRecord | null>(null);
  const [type, setType] = useState<PurchaseType>('asset');
  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [quantityStr, setQuantityStr] = useState('1');
  const [dateWIB, setDateWIB] = useState('');
  const [notes, setNotes] = useState('');
  const [createAsset, setCreateAsset] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PurchaseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('type', typeFilter);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString();
      const res = await apiFetch<PurchasesResponse>(`/api/purchases${qs ? `?${qs}` : ''}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load purchases');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openCreate() {
    const nowParts = toWIBInputParts(new Date());
    setEditing(null);
    setType('asset');
    setName('');
    setAmountStr('');
    setQuantityStr('1');
    setDateWIB(nowParts.date);
    setNotes('');
    setCreateAsset(true);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: PurchaseRecord) {
    const parts = toWIBInputParts(target.purchaseDate);
    setEditing(target);
    setType(target.type);
    setName(target.name);
    setAmountStr(String(target.amount));
    setQuantityStr(String(target.quantity));
    setDateWIB(parts.date);
    setNotes(target.notes ?? '');
    setCreateAsset(false);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const amount = Number(amountStr);
      const quantity = Number(quantityStr);
      if (!Number.isInteger(amount) || amount < 0) {
        throw new Error('Amount must be a non-negative whole IDR integer.');
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error('Quantity must be at least 1.');
      }
      const purchaseDate = wibDateTimeToUtcIso(dateWIB, '12:00');
      const payload = {
        type,
        name: name.trim(),
        amount,
        quantity,
        purchaseDate,
        notes: notes.trim() || null,
        ...(editing ? {} : { createAsset: type === 'asset' && createAsset }),
      };

      if (editing) {
        await apiFetch(`/api/purchases/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/purchases', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save purchase');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/purchases/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete purchase');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const amountPreview =
    amountStr.trim() !== '' && Number.isInteger(Number(amountStr)) && Number(amountStr) >= 0
      ? formatIDR(Number(amountStr))
      : null;

  return (
    <AdminLayout
      title="Purchases"
      subtitle="Log asset and non-asset expenses for financial reporting"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          Log Purchase
        </button>
      }
    >
      <div className="space-y-5">
        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-surface-container-low border border-sand rounded-xl p-5">
              <p className="text-xs font-medium text-on-surface-variant">Total Expenses</p>
              <p className="mt-2 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {formatIDR(data.totals.allAmount)}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-5">
              <p className="text-xs font-medium text-status-reserved">Asset Purchases</p>
              <p className="mt-2 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {formatIDR(data.totals.assetAmount)}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-5">
              <p className="text-xs font-medium text-on-surface-variant">Non-Asset Purchases</p>
              <p className="mt-2 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {formatIDR(data.totals.nonAssetAmount)}
              </p>
            </div>
          </div>
        )}

        <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="purchases-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Search
            </label>
            <input
              id="purchases-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Purchase name..."
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div className="w-40">
            <label htmlFor="purchases-type" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Type
            </label>
            <select
              id="purchases-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            >
              <option value="">All types</option>
              <option value="asset">Asset</option>
              <option value="non_asset">Non-Asset</option>
            </select>
          </div>
        </div>

        {loading && <LoadingBlock label="Loading purchases..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={load} />}
        {!loading && !error && data && data.purchases.length === 0 && (
          <EmptyBlock
            icon="shopping_bag"
            title="No purchases logged"
            description="Record equipment, uniforms, consumables, or other business expenses."
            actionLabel="Log Purchase"
            onAction={openCreate}
          />
        )}

        {!loading && !error && data && data.purchases.length > 0 && (
          <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3 pl-5 pr-3">Item</th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-3">Qty</th>
                    <th className="py-3 px-3">Date (WIB)</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-3">Linked Asset</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60 text-sm">
                  {data.purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-container/40">
                      <td className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-inverse-surface">{p.name}</p>
                        {p.notes && (
                          <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1">
                            {p.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge
                          label={p.type === 'asset' ? 'Asset' : 'Non-Asset'}
                          tone={p.type === 'asset' ? 'reserved' : 'neutral'}
                        />
                      </td>
                      <td className="py-3.5 px-3 tabular-nums text-xs font-semibold text-inverse-surface">
                        {p.quantity}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                        {formatWIB(p.purchaseDate)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-inverse-surface tabular-nums whitespace-nowrap">
                        {formatIDR(p.amount)}
                      </td>
                      <td className="py-3.5 px-3">
                        {p.linkedAssetId && p.linkedAssetStatus ? (
                          <Link to="/admin/assets" className="inline-flex">
                            <StatusBadge
                              label={`Tracked (${ASSET_STATUS_LABELS[p.linkedAssetStatus]})`}
                              tone={assetStatusTone(p.linkedAssetStatus)}
                            />
                          </Link>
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
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Purchase' : 'Log Purchase'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="purchase-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Item Name
            </label>
            <input
              id="purchase-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="purchase-type" className="block text-xs font-semibold text-inverse-surface mb-1">
                Type
              </label>
              <select
                id="purchase-type"
                value={type}
                onChange={(e) => setType(e.target.value as PurchaseType)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {PURCHASE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t === 'asset' ? 'Asset' : 'Non-Asset'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="purchase-date" className="block text-xs font-semibold text-inverse-surface mb-1">
                Purchase Date (WIB)
              </label>
              <input
                id="purchase-date"
                type="date"
                required
                value={dateWIB}
                onChange={(e) => setDateWIB(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="purchase-amount" className="block text-xs font-semibold text-inverse-surface mb-1">
                Amount (IDR)
              </label>
              <input
                id="purchase-amount"
                type="number"
                min={0}
                step={1}
                required
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
              {amountPreview && (
                <p className="mt-1 text-[11px] font-medium text-secondary tabular-nums">
                  {amountPreview}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="purchase-qty" className="block text-xs font-semibold text-inverse-surface mb-1">
                Quantity
              </label>
              <input
                id="purchase-qty"
                type="number"
                min={1}
                step={1}
                required
                value={quantityStr}
                onChange={(e) => setQuantityStr(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
          </div>

          {!editing && type === 'asset' && (
            <label className="flex items-center gap-2.5 text-sm text-inverse-surface bg-surface-container rounded-lg p-3 border border-sand">
              <input
                type="checkbox"
                checked={createAsset}
                onChange={(e) => setCreateAsset(e.target.checked)}
                className="w-4 h-4 accent-obsidian"
              />
              <span>Also add to Assets Management as Available</span>
            </label>
          )}

          <div>
            <label htmlFor="purchase-notes" className="block text-xs font-semibold text-inverse-surface mb-1">
              Notes (optional)
            </label>
            <textarea
              id="purchase-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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
              disabled={saving}
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Log Purchase'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        destructive
        title="Delete Purchase"
        description={`Delete "${deleteTarget?.name ?? ''}"? Any linked asset record will be kept without a purchase reference.`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
