import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { StatusBadge } from '../../components/admin/StatusBadge';
import type { RestaurantRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

export function AdminRestaurantsPage() {
  const [restaurants, setRestaurants] = useState<RestaurantRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantRecord | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<RestaurantRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiFetch<{ restaurants: RestaurantRecord[] }>(`/api/restaurants${qs}`);
      setRestaurants(res.restaurants);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurants');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setName('');
    setAddress('');
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: RestaurantRecord) {
    setEditing(target);
    setName(target.name);
    setAddress(target.address ?? '');
    setNotes(target.notes ?? '');
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: name.trim(),
        address: address.trim() || null,
        notes: notes.trim() || null,
      };
      if (editing) {
        await apiFetch(`/api/restaurants/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/restaurants', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save restaurant');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await apiFetch(`/api/restaurants/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete restaurant');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AdminLayout
      title="Restaurants"
      subtitle="Venues where events take place and where previous floor layouts can be reused"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            add
          </span>
          Add Restaurant
        </button>
      }
    >
      <div className="space-y-4">
        <div className="bg-surface-container-low border border-sand rounded-xl p-4">
          <label htmlFor="restaurants-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
            Search Venues
          </label>
          <input
            id="restaurants-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by restaurant name..."
            className="w-full max-w-sm min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
          />
        </div>

        {actionError && (
          <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-xl px-4 py-3 text-xs font-medium text-status-danger flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {loading && <LoadingBlock label="Loading restaurants..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={load} />}
        {!loading && !error && restaurants.length === 0 && (
          <EmptyBlock
            icon="restaurant"
            title="No restaurants found"
            description="Add a venue before scheduling events and designing floor layouts."
            actionLabel="Add Restaurant"
            onAction={openCreate}
          />
        )}

        {!loading && !error && restaurants.length > 0 && (
          <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3 pl-5 pr-3">Name</th>
                    <th className="py-3 px-3">Address</th>
                    <th className="py-3 px-3">Events</th>
                    <th className="py-3 px-3">Saved Layout</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60 text-sm">
                  {restaurants.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-container/40 transition-colors">
                      <td className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-inverse-surface">{r.name}</p>
                        {r.notes && (
                          <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1">
                            {r.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-on-surface-variant">
                        {r.address || 'Not specified'}
                      </td>
                      <td className="py-3.5 px-3 text-sm font-semibold text-inverse-surface tabular-nums">
                        {r.eventCount}
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge
                          label={r.hasPreviousLayout ? 'Available to preload' : 'None yet'}
                          tone={r.hasPreviousLayout ? 'seated' : 'neutral'}
                        />
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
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
        title={editing ? 'Edit Restaurant' : 'Add Restaurant'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="restaurant-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Venue Name
            </label>
            <input
              id="restaurant-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div>
            <label htmlFor="restaurant-address" className="block text-xs font-semibold text-inverse-surface mb-1">
              Address (optional)
            </label>
            <input
              id="restaurant-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>
          <div>
            <label htmlFor="restaurant-notes" className="block text-xs font-semibold text-inverse-surface mb-1">
              Notes (optional)
            </label>
            <textarea
              id="restaurant-notes"
              rows={3}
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
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Restaurant'}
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
        title="Delete Restaurant"
        description={`Delete "${deleteTarget?.name ?? ''}"? Restaurants linked to existing events cannot be deleted.`}
        confirmLabel="Delete"
      />
    </AdminLayout>
  );
}
