import { formatWIB, ROLES, type Role } from '@ann/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { AuthImage } from '../../components/admin/AuthImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import type { AdminUserRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUserRecord | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('bridesmaid');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [avatarTarget, setAvatarTarget] = useState<AdminUserRecord | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [toggleTarget, setToggleTarget] = useState<AdminUserRecord | null>(null);
  const [toggling, setToggling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (activeFilter) params.set('active', activeFilter);
      const qs = params.toString();
      const res = await apiFetch<{ users: AdminUserRecord[] }>(`/api/users${qs ? `?${qs}` : ''}`);
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, activeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(load, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setName('');
    setUsername('');
    setPassword('');
    setRole('bridesmaid');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(target: AdminUserRecord) {
    setEditing(target);
    setName(target.name);
    setUsername(target.username);
    setPassword('');
    setRole(target.role);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        const body: Record<string, unknown> = {
          name: name.trim(),
          username: username.trim(),
          role,
        };
        if (password) body.password = password;
        await apiFetch(`/api/users/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            username: username.trim(),
            password,
            role,
          }),
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save user');
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(e: FormEvent) {
    e.preventDefault();
    if (!avatarTarget || !avatarFile) {
      setAvatarError('Please select an image file (JPEG, PNG, or WebP).');
      return;
    }
    setUploadingAvatar(true);
    setAvatarError(null);
    try {
      const formData = new FormData();
      formData.append('avatar', avatarFile);
      await apiFetch(`/api/users/${avatarTarget.id}/avatar`, {
        method: 'POST',
        body: formData,
      });
      setAvatarTarget(null);
      setAvatarFile(null);
      await load();
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Failed to upload avatar');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleToggleActive() {
    if (!toggleTarget) return;
    setToggling(true);
    setActionError(null);
    try {
      await apiFetch(`/api/users/${toggleTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !toggleTarget.isActive }),
      });
      setToggleTarget(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update account status');
      setToggleTarget(null);
    } finally {
      setToggling(false);
    }
  }

  return (
    <AdminLayout
      title="Users"
      subtitle="Manage admin, leader, and bridesmaid staff accounts (roles are fixed in v1)"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            person_add
          </span>
          Add User
        </button>
      }
    >
      <div className="space-y-4">
        <div className="bg-surface-container-low border border-sand rounded-xl p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="users-search" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Search
            </label>
            <input
              id="users-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or username..."
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
            />
          </div>

          <div className="w-40">
            <label htmlFor="users-role" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Role
            </label>
            <select
              id="users-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r} className="capitalize">
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <div className="w-40">
            <label htmlFor="users-status" className="block text-xs font-semibold text-on-surface-variant mb-1">
              Status
            </label>
            <select
              id="users-status"
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface"
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
        </div>

        {actionError && (
          <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-xl px-4 py-3 text-xs font-medium text-status-danger flex items-center justify-between gap-2">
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

        {loading && <LoadingBlock label="Loading staff accounts..." />}
        {!loading && error && <ErrorBlock message={error} onRetry={load} />}
        {!loading && !error && users.length === 0 && (
          <EmptyBlock
            icon="group"
            title="No users match your filters"
            description="Create a bridesmaid, leader, or admin account to grant access to Ann Pagar Ayu."
            actionLabel="Add User"
            onAction={openCreate}
          />
        )}

        {!loading && !error && users.length > 0 && (
          <div className="bg-surface-container-low border border-sand rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-sand bg-surface-container/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="py-3 pl-5 pr-3">User</th>
                    <th className="py-3 px-3">Username</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Created</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60 text-sm">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-surface-container/40 transition-colors">
                        <td className="py-3 pl-5 pr-3">
                          <div className="flex items-center gap-3">
                            <AuthImage
                              src={u.photoUrl}
                              alt={u.name}
                              width={36}
                              height={36}
                              className="w-9 h-9 rounded-full object-cover border border-sand shrink-0"
                              fallback={
                                <div className="w-9 h-9 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center text-xs font-bold shrink-0">
                                  {getInitials(u.name)}
                                </div>
                              }
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-inverse-surface truncate">
                                {u.name}{' '}
                                {isSelf && (
                                  <span className="text-[11px] font-medium text-on-surface-variant">
                                    (You)
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-on-surface-variant font-medium">{u.username}</td>
                        <td className="py-3 px-3">
                          <StatusBadge
                            label={u.role.charAt(0).toUpperCase() + u.role.slice(1)}
                            tone={
                              u.role === 'admin'
                                ? 'champagne'
                                : u.role === 'leader'
                                  ? 'reserved'
                                  : 'neutral'
                            }
                          />
                        </td>
                        <td className="py-3 px-3">
                          <StatusBadge
                            label={u.isActive ? 'Active' : 'Inactive'}
                            tone={u.isActive ? 'seated' : 'danger'}
                          />
                        </td>
                        <td className="py-3 px-3 text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                          {formatWIB(u.createdAt)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAvatarTarget(u);
                                setAvatarFile(null);
                                setAvatarError(null);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface transition-colors"
                            >
                              Photo
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(u)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface transition-colors"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={isSelf && u.isActive}
                              onClick={() => setToggleTarget(u)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface transition-colors disabled:opacity-40"
                            >
                              {u.isActive ? 'Deactivate' : 'Reactivate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit User Account' : 'Create User Account'}
        subtitle={
          editing
            ? 'Leave password blank to keep the current password.'
            : 'Assign a fixed role: Admin, Leader, or Bridesmaid.'
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="user-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Full Name
            </label>
            <input
              id="user-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>

          <div>
            <label htmlFor="user-username" className="block text-xs font-semibold text-inverse-surface mb-1">
              Username
            </label>
            <input
              id="user-username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
            <p className="mt-1 text-[11px] text-on-surface-variant">
              Letters, numbers, dots, underscores, and hyphens only.
            </p>
          </div>

          <div>
            <label htmlFor="user-role" className="block text-xs font-semibold text-inverse-surface mb-1">
              Role
            </label>
            <select
              id="user-role"
              value={role}
              disabled={editing?.id === currentUser?.id}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm disabled:opacity-60"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="user-password" className="block text-xs font-semibold text-inverse-surface mb-1">
              {editing ? 'New Password (optional)' : 'Password'}
            </label>
            <input
              id="user-password"
              type="password"
              required={!editing}
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={editing ? 'Leave blank to keep existing' : 'Minimum 6 characters'}
              className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface hover:border-inverse-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={avatarTarget !== null}
        onClose={() => setAvatarTarget(null)}
        title={`Upload Photo: ${avatarTarget?.name ?? ''}`}
        subtitle="Accepted formats: JPEG, PNG, or WebP (max 5 MB)."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAvatarUpload} className="space-y-4">
          {avatarError && (
            <div role="alert" className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger">
              {avatarError}
            </div>
          )}
          <div>
            <label htmlFor="user-avatar-file" className="block text-xs font-semibold text-inverse-surface mb-1">
              Image File
            </label>
            <input
              id="user-avatar-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm text-on-surface file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-sand file:bg-surface-container-high file:text-xs file:font-semibold file:text-inverse-surface"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setAvatarTarget(null)}
              className="min-h-[42px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadingAvatar}
              className="min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-60"
            >
              {uploadingAvatar ? 'Uploading...' : 'Upload Photo'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={toggleTarget !== null}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleActive}
        loading={toggling}
        destructive={toggleTarget?.isActive === true}
        title={toggleTarget?.isActive ? 'Deactivate Account' : 'Reactivate Account'}
        description={
          toggleTarget?.isActive
            ? `Deactivating ${toggleTarget.name} immediately revokes their active login sessions while preserving historical event records.`
            : `Reactivate ${toggleTarget?.name ?? ''} so they can sign in again.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
      />
    </AdminLayout>
  );
}
