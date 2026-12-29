import { useEffect, useMemo, useState } from 'react';
import type { EventLayoutResponse, LayoutElementRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';
import type { FieldGuestRecord } from '../../lib/fieldTypes';
import { Modal } from '../admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../admin/StateBlocks';
import { StatusBadge } from '../admin/StatusBadge';

type SeatingMode = 'single' | 'separate';

interface ChairPickerModalProps {
  open: boolean;
  mode: 'seat' | 'move';
  eventId: string;
  guest: FieldGuestRecord | null;
  onClose: () => void;
  onComplete: (updatedGuest: FieldGuestRecord) => void;
}

const STANDALONE_GROUP_ID = '__standalone__';

interface TableGroup {
  id: string;
  label: string;
  isStandalone: boolean;
  chairs: LayoutElementRecord[];
  availableCount: number;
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
  const [seatingMode, setSeatingMode] = useState<SeatingMode>('single');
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

        const occupied = new Map<string, string>();
        for (const sa of res.seatAssignments) {
          occupied.set(sa.chairElementId, sa.guestId);
        }

        const tables = res.elements
          .filter((el) => el.type === 'table')
          .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
        const standaloneChairs = res.elements.filter(
          (el) => el.type === 'chair' && el.parentTableId === null
        );

        const anySingleTableFits = tables.some((table) => {
          const openCount = res.elements.filter((el) => {
            if (el.type !== 'chair' || el.parentTableId !== table.id) return false;
            const occGuestId = occupied.get(el.id);
            return !occGuestId || occGuestId === guest.id;
          }).length;
          return openCount >= guest.totalPax;
        });

        const shouldStartSeparate = guest.isSplitSeating || (!anySingleTableFits && (tables.length > 1 || standaloneChairs.length > 0));
        setSeatingMode(shouldStartSeparate ? 'separate' : 'single');

        if (shouldStartSeparate && guest.chairElementIds.length > 0) {
          setSelectedChairIds(guest.chairElementIds);
        }

        const initialTableId =
          guest.tableElementId ?? tables[0]?.id ?? (standaloneChairs.length > 0 ? STANDALONE_GROUP_ID : null);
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

    const groups: TableGroup[] = tables.map((table) => {
      const chairs = layoutData.elements
        .filter((el) => el.type === 'chair' && el.parentTableId === table.id)
        .sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));

      const availableCount = chairs.filter((c) => {
        const occ = occupiedByChair.get(c.id);
        return !occ || occ.guestId === guest.id;
      }).length;

      return {
        id: table.id,
        label: table.label || 'Table',
        isStandalone: false,
        chairs,
        availableCount,
      };
    });

    const standaloneChairs = layoutData.elements
      .filter((el) => el.type === 'chair' && el.parentTableId === null)
      .sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));

    if (standaloneChairs.length > 0) {
      const availableCount = standaloneChairs.filter((c) => {
        const occ = occupiedByChair.get(c.id);
        return !occ || occ.guestId === guest.id;
      }).length;

      groups.push({
        id: STANDALONE_GROUP_ID,
        label: 'Standalone',
        isStandalone: true,
        chairs: standaloneChairs,
        availableCount,
      });
    }

    return groups;
  }, [layoutData, guest, occupiedByChair]);

  const chairToGroupMap = useMemo(() => {
    const map = new Map<string, { groupId: string; groupLabel: string; chairNumber: number | null }>();
    for (const group of tableGroups) {
      for (const chair of group.chairs) {
        map.set(chair.id, {
          groupId: group.id,
          groupLabel: group.label,
          chairNumber: chair.chairNumber,
        });
      }
    }
    return map;
  }, [tableGroups]);

  const selectedCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const chairId of selectedChairIds) {
      const info = chairToGroupMap.get(chairId);
      if (!info) continue;
      counts.set(info.groupId, (counts.get(info.groupId) ?? 0) + 1);
    }
    return counts;
  }, [selectedChairIds, chairToGroupMap]);

  const selectedSummaryGroups = useMemo(() => {
    const byGroup = new Map<string, { groupId: string; label: string; chairs: Array<{ id: string; num: number | null }> }>();
    for (const chairId of selectedChairIds) {
      const info = chairToGroupMap.get(chairId);
      if (!info) continue;
      const existing = byGroup.get(info.groupId);
      if (existing) {
        existing.chairs.push({ id: chairId, num: info.chairNumber });
      } else {
        byGroup.set(info.groupId, {
          groupId: info.groupId,
          label: info.groupLabel,
          chairs: [{ id: chairId, num: info.chairNumber }],
        });
      }
    }
    return Array.from(byGroup.values())
      .map((group) => ({
        ...group,
        chairs: [...group.chairs].sort((a, b) => (a.num ?? 0) - (b.num ?? 0)),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [selectedChairIds, chairToGroupMap]);

  const activeGroup = useMemo(
    () => tableGroups.find((g) => g.id === selectedTableId) ?? tableGroups[0] ?? null,
    [tableGroups, selectedTableId]
  );

  if (!guest) return null;

  const requiredPax = guest.totalPax;
  const enoughSelected = selectedChairIds.length >= requiredPax;
  const remainingNeeded = Math.max(0, requiredPax - selectedChairIds.length);
  const currentGroupIdSet = new Set(guest.seatGroups.map((g) => g.tableElementId ?? STANDALONE_GROUP_ID));

  function toggleChair(chairId: string) {
    setSubmitError(null);
    setSelectedChairIds((prev) =>
      prev.includes(chairId) ? prev.filter((id) => id !== chairId) : [...prev, chairId]
    );
  }

  function handleSwitchMode(nextMode: SeatingMode) {
    setSubmitError(null);
    setSeatingMode(nextMode);
    if (nextMode === 'single' && activeGroup) {
      // Keep only chairs belonging to the active table when returning to single-table mode.
      setSelectedChairIds((prev) =>
        prev.filter((id) => chairToGroupMap.get(id)?.groupId === activeGroup.id)
      );
    }
  }

  function handleSelectTable(tableId: string) {
    setSelectedTableId(tableId);
    setSubmitError(null);
    if (seatingMode === 'single') {
      setSelectedChairIds([]);
    }
  }

  function handleAutoSelectSingle() {
    if (!activeGroup) return;
    setSubmitError(null);
    const selectable = activeGroup.chairs.filter((c) => {
      const occ = occupiedByChair.get(c.id);
      return !occ || occ.guestId === guest!.id;
    });
    setSelectedChairIds(selectable.slice(0, requiredPax).map((c) => c.id));
  }

  function handleAutoFillSeparate() {
    if (!activeGroup || remainingNeeded <= 0) return;
    setSubmitError(null);
    const selectedSet = new Set(selectedChairIds);
    const additional = activeGroup.chairs
      .filter((c) => {
        if (selectedSet.has(c.id)) return false;
        const occ = occupiedByChair.get(c.id);
        return !occ || occ.guestId === guest!.id;
      })
      .slice(0, remainingNeeded)
      .map((c) => c.id);
    if (additional.length > 0) {
      setSelectedChairIds((prev) => [...prev, ...additional]);
    }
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
      ? `Reassign ${guest.totalPax} required chair(s) atomically on one table or across separate seats.`
      : `Choose at least ${guest.totalPax} chair(s) on one table or split across separate seats.`;

  const activeUnselectedOpenCount = activeGroup
    ? activeGroup.chairs.filter((c) => {
        if (selectedChairIds.includes(c.id)) return false;
        const occ = occupiedByChair.get(c.id);
        return !occ || occ.guestId === guest.id;
      }).length
    : 0;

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

          <div
            role="tablist"
            aria-label="Seating mode"
            className="grid grid-cols-2 p-1 rounded-xl bg-surface-container-high border border-sand"
          >
            <button
              type="button"
              role="tab"
              aria-selected={seatingMode === 'single'}
              onClick={() => handleSwitchMode('single')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
                seatingMode === 'single'
                  ? 'bg-inverse-surface text-inverse-primary'
                  : 'text-on-surface-variant hover:text-inverse-surface'
              }`}
            >
              Same Table
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={seatingMode === 'separate'}
              onClick={() => handleSwitchMode('separate')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
                seatingMode === 'separate'
                  ? 'bg-inverse-surface text-inverse-primary'
                  : 'text-on-surface-variant hover:text-inverse-surface'
              }`}
            >
              Separate Seats
            </button>
          </div>

          {seatingMode === 'separate' && (
            <p className="text-xs text-on-surface-variant bg-surface-container-low border border-sand rounded-xl px-3.5 py-2.5">
              Switching tables keeps your selected chairs so you can split {guest.name} across multiple tables or standalone chairs.
            </p>
          )}

          <div>
            <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2">
              1. Pick a Table
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
              {tableGroups.map((group) => {
                const isSelected = activeGroup?.id === group.id;
                const insufficientInSingle =
                  seatingMode === 'single' && group.availableCount < requiredPax;
                const isCurrent = currentGroupIdSet.has(group.id);
                const pickedCount = selectedCountByGroup.get(group.id) ?? 0;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => handleSelectTable(group.id)}
                    className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors ${
                      isSelected
                        ? 'border-inverse-surface bg-surface-container-high'
                        : insufficientInSingle
                          ? 'border-status-warning/40 bg-status-warning-bg/50 hover:border-status-warning'
                          : 'border-sand bg-surface-container-lowest hover:border-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-headline font-bold text-sm text-inverse-surface truncate">
                        {group.label}
                      </span>
                      {pickedCount > 0 ? (
                        <StatusBadge label={`${pickedCount} picked`} tone="seated" />
                      ) : isCurrent ? (
                        <StatusBadge label="Current" tone="reserved" />
                      ) : null}
                    </div>
                    <p
                      className={`text-xs mt-1 tabular-nums ${
                        insufficientInSingle
                          ? 'text-status-warning font-semibold'
                          : 'text-on-surface-variant'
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
                    2. Choose Chairs at {activeGroup.label}
                  </p>
                  {seatingMode === 'single' && activeGroup.availableCount < requiredPax && (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <p className="text-xs text-status-warning font-semibold">
                        Not enough empty chairs at this table ({activeGroup.availableCount} open, {requiredPax} needed).
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSwitchMode('separate')}
                        className="text-xs font-semibold text-inverse-surface underline hover:text-secondary"
                      >
                        Split across separate tables
                      </button>
                    </div>
                  )}
                </div>

                {seatingMode === 'single' && activeGroup.availableCount >= requiredPax && (
                  <button
                    type="button"
                    onClick={handleAutoSelectSingle}
                    className="min-h-[44px] px-3 rounded-lg border border-secondary bg-surface-container-low text-xs font-semibold text-inverse-surface hover:bg-secondary-container/50 transition-colors"
                  >
                    Auto-select {requiredPax}
                  </button>
                )}

                {seatingMode === 'separate' && remainingNeeded > 0 && activeUnselectedOpenCount > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoFillSeparate}
                    className="min-h-[44px] px-3 rounded-lg border border-secondary bg-surface-container-low text-xs font-semibold text-inverse-surface hover:bg-secondary-container/50 transition-colors"
                  >
                    Auto-fill {Math.min(remainingNeeded, activeUnselectedOpenCount)}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {activeGroup.chairs.map((chair, idx) => {
                  const occ = occupiedByChair.get(chair.id);
                  const occupiedByOther = occ && occ.guestId !== guest.id;
                  const isOwnCurrent = occ && occ.guestId === guest.id;
                  const isSelected = selectedChairIds.includes(chair.id);
                  const displayNum = chair.chairNumber ?? idx + 1;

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
                            : `${activeGroup.label} Chair ${displayNum}`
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
                        #{displayNum}
                      </span>
                      <span className="block text-[10px] truncate mt-0.5">
                        {occupiedByOther ? occ.guestName : isSelected ? 'Selected' : isOwnCurrent ? 'Current' : 'Empty'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {seatingMode === 'separate' && selectedSummaryGroups.length > 0 && (
            <div className="rounded-xl bg-surface-container-low border border-sand p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-inverse-surface">
                  Selected Seats ({selectedSummaryGroups.length}{' '}
                  {selectedSummaryGroups.length === 1 ? 'table' : 'tables'})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSubmitError(null);
                    setSelectedChairIds([]);
                  }}
                  className="text-xs font-semibold text-status-danger underline"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedSummaryGroups.map((group) => (
                  <div
                    key={group.groupId}
                    className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-sand bg-surface-container-lowest px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-inverse-surface">{group.label}:</span>
                    {group.chairs.map((chair) => (
                      <button
                        key={chair.id}
                        type="button"
                        onClick={() => toggleChair(chair.id)}
                        aria-label={`Remove ${group.label} chair ${chair.num ?? ''}`}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface hover:bg-status-danger-bg hover:text-status-danger tabular-nums transition-colors"
                      >
                        <span>#{chair.num ?? '?'}</span>
                        <span aria-hidden="true" className="text-[11px]">
                          x
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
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
              {selectedSummaryGroups.length > 1 ? ` across ${selectedSummaryGroups.length} tables` : ''}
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
