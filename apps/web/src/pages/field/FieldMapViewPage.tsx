import { LAYOUT_CANVAS_SIZE } from '@ann/shared';
import {
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { guestTagTone, StatusBadge } from '../../components/admin/StatusBadge';
import { FieldLayout } from '../../components/field/FieldLayout';
import { formatChairRanges } from '../../components/layout/layoutGeometry';
import { useFieldEvent } from '../../context/FieldEventContext';
import type { EventLayoutResponse, LayoutElementRecord, SeatAssignmentRecord } from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

type ChairStatus = 'empty' | 'reserved' | 'partial' | 'seated';

const CHAIR_STYLE: Record<ChairStatus, string> = {
  empty: 'bg-surface-container-lowest border-sand text-on-surface-variant',
  reserved: 'bg-status-reserved-bg border-status-reserved text-status-reserved',
  partial: 'bg-status-warning-bg border-status-warning text-status-warning',
  seated: 'bg-status-seated-bg border-status-seated text-status-seated',
};

const CHAIR_STATUS_LABEL: Record<ChairStatus, string> = {
  empty: 'Empty',
  reserved: 'Reserved',
  partial: 'Partial',
  seated: 'Seated',
};

function getChairStatus(sa: SeatAssignmentRecord | undefined): ChairStatus {
  if (!sa) return 'empty';
  if (sa.arrivedPax > 0 && sa.arrivedPax < sa.totalPax) return 'partial';
  if (sa.seatedAt !== null) return 'seated';
  return 'reserved';
}

function clampZoom(z: number): number {
  return Math.max(0.18, Math.min(1.6, z));
}

export function FieldMapViewPage() {
  const { activeEvent, loading: eventsLoading, error: eventsError, refreshEvents } = useFieldEvent();

  const viewportRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number; panX: number; panY: number } | null>(
    null
  );
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const draggedRef = useRef(false);

  const [data, setData] = useState<EventLayoutResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [zoom, setZoom] = useState(0.35);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  const fitToView = useCallback((elements: LayoutElementRecord[]) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    if (elements.length === 0) {
      const nextZoom = clampZoom(Math.min(rect.width, rect.height) / LAYOUT_CANVAS_SIZE);
      setZoom(nextZoom);
      setPan({
        x: (rect.width - LAYOUT_CANVAS_SIZE * nextZoom) / 2,
        y: (rect.height - LAYOUT_CANVAS_SIZE * nextZoom) / 2,
      });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of elements) {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }
    const pad = 90;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(200, maxY - minY + pad * 2);
    const nextZoom = clampZoom(Math.min(rect.width / contentW, rect.height / contentH));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    setZoom(nextZoom);
    setPan({
      x: rect.width / 2 - centerX * nextZoom,
      y: rect.height / 2 - centerY * nextZoom,
    });
  }, []);

  const loadLayout = useCallback(
    async (eventId: string) => {
      setLoading(true);
      setError(null);
      setSelectedElementId(null);
      try {
        const res = await apiFetch<EventLayoutResponse>(`/api/events/${eventId}/layout`);
        setData(res);
        window.requestAnimationFrame(() => fitToView(res.elements));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load floor map');
      } finally {
        setLoading(false);
      }
    },
    [fitToView]
  );

  useEffect(() => {
    if (!activeEvent) {
      setData(null);
      return;
    }
    loadLayout(activeEvent.id);
  }, [activeEvent, loadLayout]);

  const assignmentByChair = useMemo(() => {
    const map = new Map<string, SeatAssignmentRecord>();
    if (!data) return map;
    for (const sa of data.seatAssignments) {
      map.set(sa.chairElementId, sa);
    }
    return map;
  }, [data]);

  const statusCounts = useMemo(() => {
    const counts: Record<ChairStatus, number> = { empty: 0, reserved: 0, partial: 0, seated: 0 };
    if (!data) return counts;
    for (const el of data.elements) {
      if (el.type === 'chair') {
        counts[getChairStatus(assignmentByChair.get(el.id))] += 1;
      }
    }
    return counts;
  }, [data, assignmentByChair]);

  const selectedInfo = useMemo(() => {
    if (!data || !selectedElementId) return null;
    const el = data.elements.find((item) => item.id === selectedElementId);
    if (!el) return null;

    if (el.type === 'chair') {
      const sa = assignmentByChair.get(el.id);
      const table = el.parentTableId ? data.elements.find((t) => t.id === el.parentTableId) : null;
      return {
        kind: 'chair' as const,
        element: el,
        tableLabel: table?.label ?? 'Standalone Chair',
        status: getChairStatus(sa),
        assignment: sa ?? null,
      };
    }

    if (el.type === 'table') {
      const chairs = data.elements
        .filter((c) => c.type === 'chair' && c.parentTableId === el.id)
        .sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));
      const guestsMap = new Map<
        string,
        { guestName: string; tag: SeatAssignmentRecord['tag']; arrivedPax: number; totalPax: number; status: ChairStatus; chairNums: number[] }
      >();
      for (const c of chairs) {
        const sa = assignmentByChair.get(c.id);
        if (!sa) continue;
        const existing = guestsMap.get(sa.guestId);
        if (existing) {
          if (c.chairNumber !== null) existing.chairNums.push(c.chairNumber);
        } else {
          guestsMap.set(sa.guestId, {
            guestName: sa.guestName,
            tag: sa.tag,
            arrivedPax: sa.arrivedPax,
            totalPax: sa.totalPax,
            status: getChairStatus(sa),
            chairNums: c.chairNumber !== null ? [c.chairNumber] : [],
          });
        }
      }
      const occupiedCount = chairs.filter((c) => assignmentByChair.has(c.id)).length;
      return {
        kind: 'table' as const,
        element: el,
        chairCount: chairs.length,
        occupiedCount,
        guests: Array.from(guestsMap.values()),
      };
    }

    return null;
  }, [data, selectedElementId, assignmentByChair]);

  function zoomAroundCenter(factor: number) {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setZoom((prev) => {
      const next = clampZoom(prev * factor);
      const ratio = next / prev;
      setPan((p) => ({
        x: cx - (cx - p.x) * ratio,
        y: cy - (cy - p.y) * ratio,
      }));
      return next;
    });
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      draggedRef.current = false;
      panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      draggedRef.current = true;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = { dist, zoom, panX: pan.x, panY: pan.y };
      panStartRef.current = null;
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStartRef.current.dist > 0) {
        const nextZoom = clampZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist));
        const vp = viewportRef.current;
        if (vp) {
          const rect = vp.getBoundingClientRect();
          const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
          const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
          const ratio = nextZoom / pinchStartRef.current.zoom;
          setZoom(nextZoom);
          setPan({
            x: midX - (midX - pinchStartRef.current.panX) * ratio,
            y: midY - (midY - pinchStartRef.current.panY) * ratio,
          });
        }
      }
      return;
    }

    if (pointersRef.current.size === 1 && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      if (Math.hypot(dx, dy) > 4) draggedRef.current = true;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      panStartRef.current = null;
      pinchStartRef.current = null;
    }
  }

  function handleWheel(e: ReactWheelEvent<HTMLDivElement>) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    setZoom((prev) => {
      const next = clampZoom(prev * factor);
      const ratio = next / prev;
      setPan((p) => ({
        x: mx - (mx - p.x) * ratio,
        y: my - (my - p.y) * ratio,
      }));
      return next;
    });
  }

  return (
    <FieldLayout showEventBar maxWidthClass="max-w-5xl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline font-bold text-xl text-inverse-surface">Floor Map</h1>
            <p className="text-xs text-on-surface-variant">
              Read-only view. Pinch or scroll to zoom, drag to pan, tap a table or chair for details.
            </p>
          </div>
          {activeEvent && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => zoomAroundCenter(0.8)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface hover:border-inverse-surface"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  remove
                </span>
              </button>
              <span className="min-w-[52px] text-center text-xs font-semibold text-inverse-surface tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => zoomAroundCenter(1.25)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface hover:border-inverse-surface"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  add
                </span>
              </button>
              <button
                type="button"
                onClick={() => data && fitToView(data.elements)}
                className="min-h-[44px] px-3 rounded-xl border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-inverse-surface"
              >
                Fit
              </button>
              <button
                type="button"
                aria-label="Refresh map"
                onClick={() => loadLayout(activeEvent.id)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface hover:border-inverse-surface"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  refresh
                </span>
              </button>
            </div>
          )}
        </div>

        {eventsLoading && <LoadingBlock label="Checking today's events..." />}
        {!eventsLoading && eventsError && <ErrorBlock message={eventsError} onRetry={refreshEvents} />}
        {!eventsLoading && !eventsError && !activeEvent && (
          <EmptyBlock
            icon="map"
            title="No active event today"
            description="Once you are assigned to an event scheduled today, its seating map appears here."
          />
        )}

        {!eventsLoading && !eventsError && activeEvent && (
          <>
            {loading && <LoadingBlock label="Loading seating map..." />}
            {!loading && error && (
              <ErrorBlock message={error} onRetry={() => loadLayout(activeEvent.id)} />
            )}

            {!loading && !error && data && !data.layout && (
              <EmptyBlock
                icon="grid_off"
                title="Layout not created yet"
                description="Ask an admin or leader to set up the floor layout in Layout Editor."
              />
            )}

            {!loading && !error && data && data.layout && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                  {(['empty', 'reserved', 'partial', 'seated'] as ChairStatus[]).map((status) => (
                    <span
                      key={status}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border tabular-nums ${CHAIR_STYLE[status]}`}
                    >
                      <span>{CHAIR_STATUS_LABEL[status]}</span>
                      <span>({statusCounts[status]})</span>
                    </span>
                  ))}
                </div>

                <div
                  ref={viewportRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onWheel={handleWheel}
                  style={{ touchAction: 'none' }}
                  className="relative w-full h-[58vh] min-h-[360px] max-h-[680px] overflow-hidden rounded-2xl border border-sand bg-[#F8F5EF] canvas-dotted-grid select-none cursor-grab active:cursor-grabbing"
                >
                  <div
                    style={{
                      width: LAYOUT_CANVAS_SIZE,
                      height: LAYOUT_CANVAS_SIZE,
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                      transformOrigin: '0 0',
                    }}
                    className="relative bg-white/60 border border-dashed border-sand/90"
                  >
                    {data.elements
                      .filter((el) => el.type === 'path' || el.type === 'stage')
                      .map((el) => (
                        <div
                          key={el.id}
                          style={{
                            left: el.x,
                            top: el.y,
                            width: el.width,
                            height: el.height,
                            transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                          }}
                          className={`absolute flex items-center justify-center rounded-xl border text-center pointer-events-none ${
                            el.type === 'stage'
                              ? 'bg-inverse-surface text-inverse-primary border-inverse-surface font-headline font-bold text-2xl tracking-widest uppercase'
                              : 'bg-surface-container-high/90 text-on-surface-variant border-sand font-semibold text-base tracking-widest uppercase'
                          }`}
                        >
                          {el.label || el.type}
                        </div>
                      ))}

                    {data.elements
                      .filter((el) => el.type === 'table')
                      .map((el) => {
                        const isSelected = selectedElementId === el.id;
                        return (
                          <button
                            key={el.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (draggedRef.current) return;
                              setSelectedElementId(el.id);
                            }}
                            style={{
                              left: el.x,
                              top: el.y,
                              width: el.width,
                              height: el.height,
                              transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                            }}
                            className={`absolute flex items-center justify-center px-2 text-center font-headline font-bold text-lg text-inverse-surface bg-surface-container-lowest border-2 transition-colors ${
                              el.shape === 'rect' ? 'rounded-xl' : 'rounded-full'
                            } ${isSelected ? 'border-inverse-surface ring-4 ring-champagne/60' : 'border-champagne'}`}
                          >
                            <span
                              style={el.rotation ? { transform: `rotate(${-el.rotation}deg)` } : undefined}
                              className="truncate"
                            >
                              {el.label || 'Table'}
                            </span>
                          </button>
                        );
                      })}

                    {data.elements
                      .filter((el) => el.type === 'chair')
                      .map((el) => {
                        const sa = assignmentByChair.get(el.id);
                        const status = getChairStatus(sa);
                        const isSelected = selectedElementId === el.id;
                        return (
                          <button
                            key={el.id}
                            type="button"
                            aria-label={`Chair ${el.chairNumber ?? ''}, ${CHAIR_STATUS_LABEL[status]}${sa ? `, ${sa.guestName}` : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (draggedRef.current) return;
                              setSelectedElementId(el.id);
                            }}
                            style={{
                              left: el.x,
                              top: el.y,
                              width: el.width,
                              height: el.height,
                            }}
                            className={`absolute rounded-full border-2 flex items-center justify-center text-sm font-bold tabular-nums transition-transform ${
                              CHAIR_STYLE[status]
                            } ${isSelected ? 'ring-4 ring-inverse-surface/30 scale-110 z-10' : ''}`}
                          >
                            {el.chairNumber ?? ''}
                          </button>
                        );
                      })}
                  </div>
                </div>

                {selectedInfo && (
                  <section
                    aria-live="polite"
                    className="rounded-xl bg-surface-container-lowest border border-sand p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="font-headline font-bold text-base text-inverse-surface">
                          {selectedInfo.kind === 'chair'
                            ? `${selectedInfo.tableLabel} · Chair #${selectedInfo.element.chairNumber ?? '?'}`
                            : selectedInfo.element.label || 'Table'}
                        </h2>
                        {selectedInfo.kind === 'table' && (
                          <p className="text-xs text-on-surface-variant tabular-nums">
                            {selectedInfo.occupiedCount} / {selectedInfo.chairCount} chairs assigned
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedElementId(null)}
                        aria-label="Close details"
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                          close
                        </span>
                      </button>
                    </div>

                    {selectedInfo.kind === 'chair' && (
                      <div className="space-y-1.5">
                        <StatusBadge
                          label={CHAIR_STATUS_LABEL[selectedInfo.status]}
                          tone={
                            selectedInfo.status === 'seated'
                              ? 'seated'
                              : selectedInfo.status === 'partial'
                                ? 'warning'
                                : selectedInfo.status === 'reserved'
                                  ? 'reserved'
                                  : 'neutral'
                          }
                        />
                        {selectedInfo.assignment ? (
                          <div className="text-sm text-on-surface space-y-0.5">
                            <p className="font-semibold flex items-center gap-2 flex-wrap">
                              <span>{selectedInfo.assignment.guestName}</span>
                              <StatusBadge
                                label={selectedInfo.assignment.tag}
                                tone={guestTagTone(selectedInfo.assignment.tag)}
                              />
                            </p>
                            <p className="text-xs text-on-surface-variant tabular-nums">
                              {selectedInfo.assignment.arrivedPax} / {selectedInfo.assignment.totalPax} pax arrived
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-on-surface-variant">
                            This chair is currently empty and available.
                          </p>
                        )}
                      </div>
                    )}

                    {selectedInfo.kind === 'table' && (
                      <div className="space-y-2">
                        {selectedInfo.guests.length === 0 ? (
                          <p className="text-xs text-on-surface-variant">
                            No guests are assigned to this table yet.
                          </p>
                        ) : (
                          <ul className="space-y-2">
                            {selectedInfo.guests.map((g, idx) => (
                              <li
                                key={`${g.guestName}-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low border border-sand/70 px-3 py-2 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold text-inverse-surface truncate">
                                    {g.guestName}
                                  </span>
                                  <StatusBadge label={g.tag} tone={guestTagTone(g.tag)} />
                                </div>
                                <div className="flex items-center gap-2 tabular-nums">
                                  <span className="text-on-surface-variant">
                                    Chairs {formatChairRanges(g.chairNums)} · {g.arrivedPax}/{g.totalPax} pax
                                  </span>
                                  <StatusBadge
                                    label={CHAIR_STATUS_LABEL[g.status]}
                                    tone={
                                      g.status === 'seated'
                                        ? 'seated'
                                        : g.status === 'partial'
                                          ? 'warning'
                                          : 'reserved'
                                    }
                                  />
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>
    </FieldLayout>
  );
}
