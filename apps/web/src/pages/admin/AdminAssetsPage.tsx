import { ASSET_STATUSES, type AssetStatus, formatIDR, formatWIB } from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { assetStatusTone, StatusBadge } from '../../components/admin/StatusBadge';
import { ASSET_STATUS_LABELS, type AssetRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

interface AssetsResponse {
  summary: {
    available: number;
    inUse: number;
    broken: number;
    totalUnits: number;
    totalItems: number;
  };
  assets: AssetRecord[];
}

export function AdminAssetsPage() {
  const [data, setData] = useState<AssetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AssetRecord | null>(null);
  const [name, setName] = useState('');
  const [quantityStr, setQuantityStr] = useState('1');
  const [status, setStatus] = useState<AssetStatus>('available');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AssetRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString();
      const res = await apiFetch<AssetsResponse>(`/api/assets${qs ? `?${qs}` : ''}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load assets');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setName('');
    setQuantityStr('1');
    setStatus('available');
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: AssetRecord) {
    setEditing(target);
    setName(target.name);
    setQuantityStr(String(target.quantity));
    setStatus(target.status);
    setNotes(target.notes ?? '');
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const quantity = Number(quantityStr);
      if (!Number.isInteger(quantity) || quantity < 0) {
        throw new Error('Quantity must be a non-negative integer.');
      }
      const payload = {
        name: name.trim(),
        quantity,
        status,
        notes: notes.trim() || null,
      };
      if (editing) {
        await apiFetch(`/api/assets/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/assets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save asset');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatus(asset: AssetRecord, nextStatus: AssetStatus) {
    try {
      await apiFetch(`/api/assets/${asset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/assets/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AdminLayout
      title="Assets"
      subtitle="Track reusable inventory quantities and operational condition"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          Add Asset
        </button>
      }
    >
      <div className="space-y-5">
        {data && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface-container-low border border-sand rounded-xl p-4">
              <p className="text-xs text-status-seated font-medium">Available Units</p>
              <p className="mt-1 font-headline font-bold text-2xl text-status-seated tabular-nums">
                {data.summary.available}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-4">
              <p className="text-xs text-status-reserved font-medium">In Use Units</p>
              <p className="mt-1 font-headline font-bold text-2xl text-status-reserved tabular-nums">
                {data.summary.inUse}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-4">
              <p className="text-xs text-status-danger font-medium">Broken Units</p>
              <p className="mt-1 font-headline font-bold text-2xl text-status-danger tabular-nums">
                {data.summary.broken}
              </p>
            </div>
            <div className="bg-surface-container-low border border-sand rounded-xl p-4">
              <p className="text-xs text-on-surface-variant font-medium">Total Units</p>
              <p className="mt-1 font-headline font-bold text-2xl text-inverse-surface tabular-nums">
                {data.summary.totalUnits}
              </p>
            </div>
          </div>
        )}

        <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="assets-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Search
            </label>
            <input
              id="assets-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Asset name..."
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div className="w-40">
            <label htmlFor="assets-status" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Status
            </label>
            <select
              id="assets-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            >
              <option value="">All statuses</option>
              {ASSET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {ASSET_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading && <LoadingBlock label="Loading assets..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={load} />}
        {!loading && !error && data && data.assets.length === 0 && (
          <EmptyBlock
            icon="inventory_2"
            title="No assets tracked yet"
            description="Add assets directly here or check 'Also add to Assets Management' when logging an asset purchase."
            actionLabel="Add Asset"
            onAction={openCreate}
          />
        )}

        {!loading && !error && data && data.assets.length > 0 && (
          <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3 pl-5 pr-3">Asset</th>
                    <th className="py-3 px-3">Qty</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Originating Purchase</th>
                    <th className="py-3 px-3">Updated</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60 text-sm">
                  {data.assets.map((asset) => (
                    <tr key={asset.id} className="hover:bg-surface-container/40">
                      <td className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-inverse-surface">{asset.name}</p>
                        {asset.notes && (
                          <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1">
                            {asset.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 tabular-nums font-semibold text-inverse-surface">
                        {asset.quantity}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            label={ASSET_STATUS_LABELS[asset.status]}
                            tone={assetStatusTone(asset.status)}
                          />
                          <select
                            aria-label={`Change status for ${asset.name}`}
                            value={asset.status}
                            onChange={(e) =>
                              handleQuickStatus(asset, e.target.value as AssetStatus)
                            }
                            className="min-h-[32px] px-2 rounded-md border border-sand bg-surface-container-lowest text-xs text-on-surface"
                          >
                            {ASSET_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {ASSET_STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-xs text-on-surface-variant">
                        {asset.purchaseName ? (
                          <div>
                            <p className="font-medium text-on-surface">{asset.purchaseName}</p>
                            {asset.purchaseAmount !== null && (
                              <p className="tabular-nums">{formatIDR(asset.purchaseAmount)}</p>
                            )}
                          </div>
                        ) : (
                          'Manual entry'
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                        {formatWIB(asset.updatedAt)}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(asset)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(asset)}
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
        title={editing ? 'Edit Asset' : 'Add Asset'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="asset-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Asset Name
            </label>
            <input
              id="asset-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="asset-qty" className="block text-xs font-semibold text-inverse-surface mb-1">
                Quantity
              </label>
              <input
                id="asset-qty"
                type="number"
                min={0}
                step={1}
                required
                value={quantityStr}
                onChange={(e) => setQuantityStr(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="asset-status" className="block text-xs font-semibold text-inverse-surface mb-1">
                Status
              </label>
              <select
                id="asset-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as AssetStatus)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {ASSET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ASSET_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="asset-notes" className="block text-xs font-semibold text-inverse-surface mb-1">
              Notes (optional)
            </label>
            <textarea
              id="asset-notes"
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
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Asset'}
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
        title="Delete Asset"
        description={`Remove "${deleteTarget?.name ?? ''}" from Assets Management?`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
