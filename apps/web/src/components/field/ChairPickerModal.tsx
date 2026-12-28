import { useEffect, useMemo, useState } from 'react';
import type { EventLayoutResponse, LayoutElementRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';
import type { FieldGuestRecord } from '../../lib/fieldTypes';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../admin/StateBlocks';
import { Modal } from '../admin/Modal';
import { StatusBadge } from '../admin/StatusBadge';

interface ChairPickerModalProps {
  open: boolean;
  mode: 'seat' | 'move';
  eventId: string;
  guest: FieldGuestRecord | null;
  onClose: () => void;
  onComplete: (updatedGuest: FieldGuestRecord) => void;
}

interface TableGroup {
  table: LayoutElementRecord;
  chairs: LayoutElementRecord[];
  availableCount: number;
  emptyChairs: LayoutElementRecord[];
}

export function ChairPickerModal({
  open,
  mode,
  eventId,
  guest,
  onClose,
  onComplete,
}: ChairPickerModalProps) {
  const [layoutData, setLayoutData] = useState<EventLayoutResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedChairIds, setSelectedChairIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !guest) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSubmitError(null);
    setSelectedChairIds([]);

    apiFetch<EventLayoutResponse>(`/api/events/${eventId}/layout`)
      .then((res) => {
        if (!active) return;
        setLayoutData(res);
        const tables = res.elements.filter((el) => el.type === 'table');
        const initialTableId = guest.tableElementId ?? tables[0]?.id ?? null;
        setSelectedTableId(initialTableId);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load table layout');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, guest, eventId]);

  const occupiedByChair = useMemo(() => {
    const map = new Map<string, { guestId: string; guestName: string }>();
    if (!layoutData) return map;
    for (const sa of layoutData.seatAssignments) {
      map.set(sa.chairElementId, { guestId: sa.guestId, guestName: sa.guestName });
    }
    return map;
  }, [layoutData]);

  const tableGroups = useMemo<TableGroup[]>(() => {
    if (!layoutData || !guest) return [];
    const tables = layoutData.elements
      .filter((el) => el.type === 'table')
      .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));

    return tables.map((table) => {
      const chairs = layoutData.elements
        .filter((el) => el.type === 'chair' && el.parentTableId === table.id)
        .sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));

      const availableChairs = chairs.filter((c) => {
        const occ = occupiedByChair.get(c.id);
        return !occ || occ.guestId === guest.id;
      });
      const strictlyEmpty = chairs.filter((c) => !occupiedByChair.get(c.id));

      return {
        table,
        chairs,
        availableCount: availableChairs.length,
        emptyChairs: mode === 'move' ? availableChairs : strictlyEmpty.length > 0 ? strictlyEmpty : availableChairs,
      };
    });
  }, [layoutData, guest, occupiedByChair, mode]);

  const activeGroup = useMemo(
    () => tableGroups.find((g) => g.table.id === selectedTableId) ?? tableGroups[0] ?? null,
    [tableGroups, selectedTableId]
  );

  if (!guest) return null;

  const requiredPax = guest.totalPax;
  const enoughSelected = selectedChairIds.length >= requiredPax;

  function toggleChair(chairId: string) {
    setSubmitError(null);
    setSelectedChairIds((prev) =>
      prev.includes(chairId) ? prev.filter((id) => id !== chairId) : [...prev, chairId]
    );
  }

  function handleSelectTable(tableId: string) {
    setSelectedTableId(tableId);
    setSelectedChairIds([]);
    setSubmitError(null);
  }

  function handleAutoSelect() {
    if (!activeGroup) return;
    setSubmitError(null);
    const selectable = activeGroup.chairs.filter((c) => {
      const occ = occupiedByChair.get(c.id);
      return !occ || occ.guestId === guest!.id;
    });
    setSelectedChairIds(selectable.slice(0, requiredPax).map((c) => c.id));
  }

  async function handleConfirm() {
    if (!guest || !enoughSelected) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const endpoint = mode === 'move' ? `/api/guests/${guest.id}/move` : `/api/guests/${guest.id}/seat`;
      const res = await apiFetch<{ guest: FieldGuestRecord }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ chairElementIds: selectedChairIds }),
      });
      onComplete(res.guest);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not update guest seating');
    } finally {
      setSubmitting(false);
    }
  }

  const title = mode === 'move' ? `Move ${guest.name}` : `Select Seats for ${guest.name}`;
  const subtitle =
    mode === 'move'
      ? `Reassign ${guest.totalPax} required chair(s) atomically to another table.`
      : `Choose at least ${guest.totalPax} chair(s) before marking as Seated.`;

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} maxWidthClass="max-w-2xl">
      {loading && <LoadingBlock label="Loading floor layout..." />}
      {!loading && error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setLoading(true);
            apiFetch<EventLayoutResponse>(`/api/events/${eventId}/layout`)
              .then((res) => setLayoutData(res))
              .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load layout'))
              .finally(() => setLoading(false));
          }}
        />
      )}

      {!loading && !error && layoutData && tableGroups.length === 0 && (
        <EmptyBlock
          icon="table_restaurant"
          title="No tables available"
          description="Ask an admin or leader to create tables in the Layout Editor first."
        />
      )}

      {!loading && !error && layoutData && tableGroups.length > 0 && (
        <div className="space-y-4">
          {submitError && (
            <div
              role="alert"
              className="rounded-xl px-4 py-3 text-xs font-medium bg-status-danger-bg border border-status-danger/30 text-status-danger"
            >
              {submitError}
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2">
              1. Pick a Table
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
              {tableGroups.map((group) => {
                const isSelected = activeGroup?.table.id === group.table.id;
                const insufficient = group.availableCount < requiredPax;
                const isCurrent = guest.tableElementId === group.table.id;
                return (
                  <button
                    key={group.table.id}
                    type="button"
                    onClick={() => handleSelectTable(group.table.id)}
                    className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors ${
                      isSelected
                        ? 'border-inverse-surface bg-surface-container-high'
                        : insufficient
                          ? 'border-status-warning/40 bg-status-warning-bg/50 hover:border-status-warning'
                          : 'border-sand bg-surface-container-lowest hover:border-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-headline font-bold text-sm text-inverse-surface truncate">
                        {group.table.label || 'Table'}
                      </span>
                      {isCurrent && <StatusBadge label="Current" tone="reserved" />}
                    </div>
                    <p
                      className={`text-xs mt-1 tabular-nums ${
                        insufficient ? 'text-status-warning font-semibold' : 'text-on-surface-variant'
                      }`}
                    >
                      {group.availableCount} / {group.chairs.length} open
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {activeGroup && (
            <div className="space-y-3 pt-2 border-t border-sand">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide">
                    2. Choose Chairs at {activeGroup.table.label}
                  </p>
                  {activeGroup.availableCount < requiredPax && (
                    <p className="text-xs text-status-warning font-semibold mt-0.5">
                      Not enough empty chairs at this table ({activeGroup.availableCount} open, {requiredPax} needed).
                    </p>
                  )}
                </div>

                {activeGroup.availableCount >= requiredPax && (
                  <button
                    type="button"
                    onClick={handleAutoSelect}
                    className="min-h-[40px] px-3 rounded-lg border border-secondary bg-surface-container-low text-xs font-semibold text-inverse-surface hover:bg-secondary-container/50 transition-colors"
                  >
                    Auto-select {requiredPax}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {activeGroup.chairs.map((chair) => {
                  const occ = occupiedByChair.get(chair.id);
                  const occupiedByOther = occ && occ.guestId !== guest.id;
                  const isOwnCurrent = occ && occ.guestId === guest.id;
                  const isSelected = selectedChairIds.includes(chair.id);

                  return (
                    <button
                      key={chair.id}
                      type="button"
                      disabled={Boolean(occupiedByOther)}
                      onClick={() => toggleChair(chair.id)}
                      title={
                        occupiedByOther
                          ? `Occupied by ${occ.guestName}`
                          : isOwnCurrent
                            ? 'Currently assigned to this guest'
                            : `Chair ${chair.chairNumber}`
                      }
                      className={`min-h-[52px] px-2 py-2 rounded-xl border text-center transition-colors ${
                        occupiedByOther
                          ? 'border-sand bg-surface-container text-outline cursor-not-allowed opacity-70'
                          : isSelected
                            ? 'border-inverse-surface bg-inverse-surface text-inverse-primary font-semibold'
                            : isOwnCurrent
                              ? 'border-status-reserved bg-status-reserved-bg text-status-reserved font-semibold'
                              : 'border-sand bg-surface-container-lowest text-inverse-surface hover:border-secondary'
                      }`}
                    >
                      <span className="block text-sm font-bold tabular-nums">
                        #{chair.chairNumber ?? '?'}
                      </span>
                      <span className="block text-[10px] truncate mt-0.5">
                        {occupiedByOther ? occ.guestName : isOwnCurrent ? 'Current' : isSelected ? 'Selected' : 'Empty'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-sand">
            <p className="text-xs font-medium text-on-surface-variant tabular-nums">
              Selected{' '}
              <strong className={enoughSelected ? 'text-status-seated' : 'text-status-warning'}>
                {selectedChairIds.length}
              </strong>{' '}
              / {requiredPax} required chair(s)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-semibold text-on-surface hover:border-inverse-surface transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!enoughSelected || submitting}
                onClick={handleConfirm}
                className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold disabled:opacity-50 hover:bg-on-surface transition-colors"
              >
                {submitting
                  ? mode === 'move'
                    ? 'Moving...'
                    : 'Seating...'
                  : mode === 'move'
                    ? 'Confirm Move'
                    : 'Confirm & Seat'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
