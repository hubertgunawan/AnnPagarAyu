import { formatWIB, LAYOUT_CANVAS_SIZE, type TableShape } from '@ann/shared';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { guestTagTone, StatusBadge } from '../../components/admin/StatusBadge';
import {
  arrangeChairsAroundTable,
  clampCoord,
  clampPosition,
  createPathElement,
  createStageElement,
  createStandaloneChair,
  createTableWithChairs,
  formatChairRanges,
  getNextTableName,
  moveElementGroup,
  normalizeDeg,
  rotateTableGroup,
} from '../../components/layout/layoutGeometry';
import { useAuth } from '../../context/AuthContext';
import type {
  EventLayoutResponse,
  EventRecord,
  LayoutElementRecord,
  LayoutGuestRecord,
  SeatAssignmentRecord,
} from '../../lib/adminTypes';
import { apiFetch } from '../../lib/api';

type ToolMode = 'select' | 'stage' | 'path' | 'round-table' | 'rect-table' | 'chair';
type ChairStatus = 'empty' | 'reserved' | 'partial' | 'seated';

const MAX_HISTORY = 50;

const CHAIR_STYLE: Record<ChairStatus, string> = {
  empty: 'bg-ivory border-sand text-on-surface-variant',
  reserved: 'bg-status-reserved-bg border-status-reserved text-status-reserved',
  partial: 'bg-status-warning-bg border-status-warning text-status-warning',
  seated: 'bg-status-seated-bg border-status-seated text-status-seated',
};

function getChairStatus(seat: SeatAssignmentRecord | undefined): ChairStatus {
  if (!seat) return 'empty';
  if (seat.seatedAt) return 'seated';
  if (seat.arrivedPax > 0 && seat.arrivedPax < seat.totalPax) return 'partial';
  return 'reserved';
}

function toSavePayload(elements: LayoutElementRecord[]) {
  return {
    elements: elements.map((el) => ({
      id: el.id,
      parentTableId: el.parentTableId,
      type: el.type,
      label: el.label,
      shape: el.shape,
      chairNumber: el.chairNumber,
      x: Math.round(el.x),
      y: Math.round(el.y),
      width: Math.round(el.width),
      height: Math.round(el.height),
      rotation: normalizeDeg(el.rotation),
      meta: el.meta ?? null,
    })),
  };
}

interface DragState {
  kind: 'move' | 'resize' | 'rotate' | 'pan';
  elementId?: string;
  startClientX: number;
  startClientY: number;
  startScrollLeft?: number;
  startScrollTop?: number;
  startElements?: LayoutElementRecord[];
  startWidth?: number;
  startHeight?: number;
  centerClientX?: number;
  centerClientY?: number;
  moved?: boolean;
}

export function AdminLayoutEditorPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState(searchParams.get('eventId') ?? '');

  const [layoutMeta, setLayoutMeta] = useState<EventLayoutResponse | null>(null);
  const [elements, setElements] = useState<LayoutElementRecord[]>([]);
  const [historyPast, setHistoryPast] = useState<LayoutElementRecord[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<LayoutElementRecord[][]>([]);
  const [isDirty, setIsDirty] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [activeTool, setActiveTool] = useState<ToolMode>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.5);
  const [spacePressed, setSpacePressed] = useState(false);

  const [pendingEventSwitch, setPendingEventSwitch] = useState<string | null>(null);
  const [preloadConfirmOpen, setPreloadConfirmOpen] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Guest pre-assignment modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignGuestId, setAssignGuestId] = useState('');
  const [assignChairIds, setAssignChairIds] = useState<string[]>([]);
  const [assigningGuest, setAssigningGuest] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const elementsRef = useRef<LayoutElementRecord[]>(elements);
  const toastTimerRef = useRef<number | null>(null);

  elementsRef.current = elements;

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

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
        const preferred = res.events.find((ev) => ev.status !== 'cancelled') ?? res.events[0];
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

  const loadLayout = useCallback(async (eventId: string) => {
    if (!eventId) {
      setLayoutMeta(null);
      setElements([]);
      setHistoryPast([]);
      setHistoryFuture([]);
      setIsDirty(false);
      setSelectedId(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<EventLayoutResponse>(`/api/events/${eventId}/layout`);
      setLayoutMeta(res);
      setElements(res.elements);
      setHistoryPast([]);
      setHistoryFuture([]);
      setIsDirty(false);
      setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load layout');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (selectedEventId) {
      loadLayout(selectedEventId);
    }
  }, [selectedEventId, loadLayout]);

  const fitCanvas = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const availW = Math.max(300, vp.clientWidth - 48);
    const availH = Math.max(300, vp.clientHeight - 48);
    const nextZoom = Math.min(1, Math.max(0.25, Math.min(availW, availH) / LAYOUT_CANVAS_SIZE));
    setZoom(Math.round(nextZoom * 20) / 20);
  }, []);

  useEffect(() => {
    if (layoutMeta?.layout) {
      fitCanvas();
    }
  }, [layoutMeta?.layout?.id, fitCanvas]);

  const pushHistory = useCallback((snapshot: LayoutElementRecord[]) => {
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snapshot]);
    setHistoryFuture([]);
  }, []);

  const commitElements = useCallback(
    (updater: (prev: LayoutElementRecord[]) => LayoutElementRecord[]) => {
      setElements((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setHistoryPast((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
        setHistoryFuture([]);
        setIsDirty(true);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((future) => [elementsRef.current, ...future.slice(0, MAX_HISTORY - 1)]);
      setElements(previous);
      setIsDirty(true);
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const [next, ...rest] = future;
      setHistoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), elementsRef.current]);
      setElements(next);
      setIsDirty(true);
      return rest;
    });
  }, []);

  const seatByChairId = useMemo(() => {
    const map = new Map<string, SeatAssignmentRecord>();
    for (const sa of layoutMeta?.seatAssignments ?? []) {
      map.set(sa.chairElementId, sa);
    }
    return map;
  }, [layoutMeta?.seatAssignments]);

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedId) ?? null,
    [elements, selectedId]
  );

  const selectedTableChairs = useMemo(() => {
    if (!selectedElement || selectedElement.type !== 'table') return [];
    return elements
      .filter((el) => el.parentTableId === selectedElement.id)
      .sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));
  }, [elements, selectedElement]);

  const selectedTableGuestGroups = useMemo(() => {
    if (!selectedElement || selectedElement.type !== 'table') return [];
    const grouped = new Map<
      string,
      {
        guestId: string;
        guestName: string;
        tag: SeatAssignmentRecord['tag'];
        totalPax: number;
        arrivedPax: number;
        chairNumbers: number[];
        chairIds: string[];
        seatedAt: string | null;
      }
    >();
    for (const chair of selectedTableChairs) {
      const sa = seatByChairId.get(chair.id);
      if (!sa) continue;
      const existing = grouped.get(sa.guestId);
      if (existing) {
        if (chair.chairNumber !== null) existing.chairNumbers.push(chair.chairNumber);
        existing.chairIds.push(chair.id);
      } else {
        grouped.set(sa.guestId, {
          guestId: sa.guestId,
          guestName: sa.guestName,
          tag: sa.tag,
          totalPax: sa.totalPax,
          arrivedPax: sa.arrivedPax,
          chairNumbers: chair.chairNumber !== null ? [chair.chairNumber] : [],
          chairIds: [chair.id],
          seatedAt: sa.seatedAt,
        });
      }
    }
    return Array.from(grouped.values());
  }, [selectedElement, selectedTableChairs, seatByChairId]);

  const summary = useMemo(() => {
    const tables = elements.filter((el) => el.type === 'table').length;
    const chairs = elements.filter((el) => el.type === 'chair').length;
    const assignedChairs = layoutMeta?.seatAssignments.length ?? 0;
    const unassignedGuests = (layoutMeta?.guests ?? []).filter((g) => g.chairElementIds.length === 0).length;
    return { tables, chairs, assignedChairs, unassignedGuests };
  }, [elements, layoutMeta]);

  const placeElementAt = useCallback(
    (tool: ToolMode, cx: number, cy: number) => {
      if (tool === 'select') return;
      let newSelectedId: string | null = null;
      commitElements((prev) => {
        if (tool === 'stage') {
          const el = createStageElement(cx, cy);
          newSelectedId = el.id;
          return [...prev, el];
        }
        if (tool === 'path') {
          const el = createPathElement(cx, cy);
          newSelectedId = el.id;
          return [...prev, el];
        }
        if (tool === 'round-table') {
          const label = getNextTableName(prev, 'round');
          const group = createTableWithChairs('round', label, cx, cy, 8);
          newSelectedId = group[0].id;
          return [...prev, ...group];
        }
        if (tool === 'rect-table') {
          const label = getNextTableName(prev, 'rect');
          const group = createTableWithChairs('rect', label, cx, cy, 6);
          newSelectedId = group[0].id;
          return [...prev, ...group];
        }
        const chair = createStandaloneChair(cx, cy);
        newSelectedId = chair.id;
        return [...prev, chair];
      });
      if (newSelectedId) setSelectedId(newSelectedId);
      setActiveTool('select');
    },
    [commitElements]
  );

  const getViewportCenterVirtual = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return { x: LAYOUT_CANVAS_SIZE / 2, y: LAYOUT_CANVAS_SIZE / 2 };
    const cx = (vp.scrollLeft + vp.clientWidth / 2 - 24) / zoom;
    const cy = (vp.scrollTop + vp.clientHeight / 2 - 24) / zoom;
    return {
      x: clampCoord(cx),
      y: clampCoord(cy),
    };
  }, [zoom]);

  const performSave = useCallback(async (): Promise<EventLayoutResponse | null> => {
    if (!selectedEventId) return null;
    setSaving(true);
    try {
      const res = await apiFetch<EventLayoutResponse>(`/api/events/${selectedEventId}/layout`, {
        method: 'PUT',
        body: JSON.stringify(toSavePayload(elementsRef.current)),
      });
      setLayoutMeta(res);
      setElements(res.elements);
      setIsDirty(false);
      showToast('Layout saved successfully');
      return res;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save layout', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  }, [selectedEventId, showToast]);

  const performInitLayout = useCallback(
    async (preload: boolean, replace = false) => {
      if (!selectedEventId) return;
      setInitializing(true);
      try {
        const res = await apiFetch<EventLayoutResponse>(
          `/api/events/${selectedEventId}/layout/init`,
          {
            method: 'POST',
            body: JSON.stringify({ preload, replace }),
          }
        );
        setLayoutMeta(res);
        setElements(res.elements);
        setHistoryPast([]);
        setHistoryFuture([]);
        setIsDirty(false);
        setSelectedId(null);
        setPreloadConfirmOpen(false);
        showToast(
          res.preloaded
            ? 'Preloaded previous restaurant layout as an independent copy'
            : 'Created blank 2000 x 2000 canvas'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not initialize layout', 'error');
      } finally {
        setInitializing(false);
      }
    },
    [selectedEventId, showToast]
  );

  const performDeleteElement = useCallback(
    (elementId: string) => {
      commitElements((prev) =>
        prev.filter((el) => el.id !== elementId && el.parentTableId !== elementId)
      );
      if (selectedId === elementId) setSelectedId(null);
      setDeleteConfirmId(null);
    },
    [commitElements, selectedId]
  );

  const requestDeleteElement = useCallback(
    (elementId: string) => {
      const target = elementsRef.current.find((el) => el.id === elementId);
      if (!target) return;

      const hasAssignedSeats =
        target.type === 'table'
          ? elementsRef.current.some(
              (el) => el.parentTableId === target.id && seatByChairId.has(el.id)
            )
          : seatByChairId.has(target.id);

      if (hasAssignedSeats) {
        setDeleteConfirmId(elementId);
      } else {
        performDeleteElement(elementId);
      }
    },
    [seatByChairId, performDeleteElement]
  );

  // Keyboard shortcuts: Undo/Redo, Arrow nudging, Delete, Space pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.code === 'Space' && !inInput) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (layoutMeta?.layout) {
          performSave();
        }
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === 'Escape') {
        setActiveTool('select');
        setSelectedId(null);
        return;
      }

      if (!selectedId || assignModalOpen || preloadConfirmOpen || deleteConfirmId) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        requestDeleteElement(selectedId);
        return;
      }

      const step = e.shiftKey ? 1 : 10;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitElements((prev) => moveElementGroup(prev, selectedId, -step, 0));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitElements((prev) => moveElementGroup(prev, selectedId, step, 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        commitElements((prev) => moveElementGroup(prev, selectedId, 0, -step));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        commitElements((prev) => moveElementGroup(prev, selectedId, 0, step));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    selectedId,
    assignModalOpen,
    preloadConfirmOpen,
    deleteConfirmId,
    layoutMeta?.layout,
    handleUndo,
    handleRedo,
    commitElements,
    performSave,
    requestDeleteElement,
  ]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Pointer drag / resize / rotate / pan listeners
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.kind === 'pan') {
        const vp = viewportRef.current;
        if (!vp) return;
        vp.scrollLeft = (drag.startScrollLeft ?? 0) - (e.clientX - drag.startClientX);
        vp.scrollTop = (drag.startScrollTop ?? 0) - (e.clientY - drag.startClientY);
        return;
      }

      if (!drag.elementId || !drag.startElements) return;
      const dx = (e.clientX - drag.startClientX) / zoom;
      const dy = (e.clientY - drag.startClientY) / zoom;

      if (Math.abs(e.clientX - drag.startClientX) > 2 || Math.abs(e.clientY - drag.startClientY) > 2) {
        drag.moved = true;
      }

      if (drag.kind === 'move') {
        const next = moveElementGroup(drag.startElements, drag.elementId, dx, dy);
        setElements(next);
      } else if (drag.kind === 'resize') {
        const minSize = 40;
        setElements(
          drag.startElements.map((el) => {
            if (el.id !== drag.elementId) return el;
            const width = Math.max(
              minSize,
              Math.min(LAYOUT_CANVAS_SIZE - el.x, Math.round((drag.startWidth ?? el.width) + dx))
            );
            const height = Math.max(
              minSize,
              Math.min(LAYOUT_CANVAS_SIZE - el.y, Math.round((drag.startHeight ?? el.height) + dy))
            );
            return { ...el, width, height };
          })
        );
      } else if (drag.kind === 'rotate') {
        const angleRad = Math.atan2(
          e.clientY - (drag.centerClientY ?? 0),
          e.clientX - (drag.centerClientX ?? 0)
        );
        const angleDeg = normalizeDeg((angleRad * 180) / Math.PI + 90);
        const target = drag.startElements.find((el) => el.id === drag.elementId);
        if (!target) return;
        if (target.type === 'table') {
          setElements(rotateTableGroup(drag.startElements, target.id, angleDeg));
        } else {
          setElements(
            drag.startElements.map((el) =>
              el.id === target.id ? { ...el, rotation: angleDeg } : el
            )
          );
        }
      }
    };

    const onPointerUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.kind !== 'pan' && drag.moved && drag.startElements) {
        pushHistory(drag.startElements);
        setIsDirty(true);
      }
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [zoom, pushHistory]);

  function startElementDrag(e: ReactPointerEvent, el: LayoutElementRecord) {
    if (spacePressed || activeTool !== 'select') return;
    e.stopPropagation();
    setSelectedId(el.id);
    dragRef.current = {
      kind: 'move',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startElements: elementsRef.current,
      moved: false,
    };
  }

  function startResize(e: ReactPointerEvent, el: LayoutElementRecord) {
    e.stopPropagation();
    dragRef.current = {
      kind: 'resize',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startElements: elementsRef.current,
      startWidth: el.width,
      startHeight: el.height,
      moved: false,
    };
  }

  function startRotate(e: ReactPointerEvent, el: LayoutElementRecord) {
    e.stopPropagation();
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    if (!canvasRect) return;
    const centerClientX = canvasRect.left + (el.x + el.width / 2) * zoom;
    const centerClientY = canvasRect.top + (el.y + el.height / 2) * zoom;
    dragRef.current = {
      kind: 'rotate',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startElements: elementsRef.current,
      centerClientX,
      centerClientY,
      moved: false,
    };
  }

  function handleCanvasPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (spacePressed) {
      const vp = viewportRef.current;
      if (!vp) return;
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollLeft: vp.scrollLeft,
        startScrollTop: vp.scrollTop,
      };
      return;
    }

    if (activeTool !== 'select') {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vx = clampCoord((e.clientX - rect.left) / zoom);
      const vy = clampCoord((e.clientY - rect.top) / zoom);
      placeElementAt(activeTool, vx, vy);
      return;
    }

    setSelectedId(null);
  }

  function switchEvent(nextEventId: string) {
    setSelectedEventId(nextEventId);
    const next = new URLSearchParams(searchParams);
    if (nextEventId) next.set('eventId', nextEventId);
    else next.delete('eventId');
    setSearchParams(next, { replace: true });
    setPendingEventSwitch(null);
  }

  function handleEventChange(nextEventId: string) {
    if (nextEventId === selectedEventId) return;
    if (isDirty) {
      setPendingEventSwitch(nextEventId);
      return;
    }
    switchEvent(nextEventId);
  }

  function updateTableChairs(tableId: string, newCount: number, forceShape?: TableShape) {
    commitElements((prev) => {
      const table = prev.find((el) => el.id === tableId && el.type === 'table');
      if (!table) return prev;
      const updatedTable = forceShape ? { ...table, shape: forceShape } : table;
      const existingChairs = prev.filter((el) => el.parentTableId === tableId);
      const nextChairs = arrangeChairsAroundTable(updatedTable, existingChairs, newCount);
      return [
        ...prev.filter((el) => el.id !== tableId && el.parentTableId !== tableId),
        updatedTable,
        ...nextChairs,
      ];
    });
  }

  function openAssignGuestModal() {
    if (!selectedElement || selectedElement.type !== 'table' || !layoutMeta) return;
    setAssignError(null);
    const unassignedFirst =
      layoutMeta.guests.find((g) => g.chairElementIds.length === 0) ?? layoutMeta.guests[0];
    setAssignGuestId(unassignedFirst?.id ?? '');
    if (unassignedFirst) {
      const freeChairIds = selectedTableChairs
        .filter((ch) => {
          const sa = seatByChairId.get(ch.id);
          return !sa || sa.guestId === unassignedFirst.id;
        })
        .map((ch) => ch.id);
      setAssignChairIds(freeChairIds.slice(0, unassignedFirst.totalPax));
    } else {
      setAssignChairIds([]);
    }
    setAssignModalOpen(true);
  }

  function handleSelectAssignGuest(guestId: string) {
    setAssignGuestId(guestId);
    setAssignError(null);
    const guest = layoutMeta?.guests.find((g) => g.id === guestId);
    if (!guest) {
      setAssignChairIds([]);
      return;
    }
    const available = selectedTableChairs
      .filter((ch) => {
        const sa = seatByChairId.get(ch.id);
        return !sa || sa.guestId === guestId;
      })
      .map((ch) => ch.id);
    setAssignChairIds(available.slice(0, guest.totalPax));
  }

  function toggleAssignChair(chairId: string) {
    setAssignChairIds((prev) =>
      prev.includes(chairId) ? prev.filter((id) => id !== chairId) : [...prev, chairId]
    );
  }

  async function handleSubmitPreAssign() {
    if (!selectedEventId || !assignGuestId) return;
    const guest = layoutMeta?.guests.find((g) => g.id === assignGuestId);
    if (!guest) return;
    if (assignChairIds.length < guest.totalPax) {
      setAssignError(`Select at least ${guest.totalPax} chair(s) for ${guest.name}.`);
      return;
    }

    setAssigningGuest(true);
    setAssignError(null);
    try {
      // Save unsaved edits first so newly added chairs exist in PostgreSQL before pre-assignment.
      if (isDirty) {
        const saved = await performSave();
        if (!saved) {
          setAssignError('Save the layout first before assigning guests.');
          return;
        }
      }

      const res = await apiFetch<EventLayoutResponse>(
        `/api/events/${selectedEventId}/layout/pre-assign`,
        {
          method: 'POST',
          body: JSON.stringify({
            guestId: assignGuestId,
            chairElementIds: assignChairIds,
          }),
        }
      );
      setLayoutMeta(res);
      setElements(res.elements);
      setIsDirty(false);
      setAssignModalOpen(false);
      showToast(`Assigned ${guest.name} to ${selectedElement?.label ?? 'table'}`);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Could not pre-assign guest');
    } finally {
      setAssigningGuest(false);
    }
  }

  async function handleUnassignGuest(guestId: string, guestName: string) {
    if (!selectedEventId) return;
    try {
      const res = await apiFetch<EventLayoutResponse>(
        `/api/events/${selectedEventId}/layout/pre-assign/${guestId}`,
        { method: 'DELETE' }
      );
      setLayoutMeta(res);
      setElements((prev) => (isDirty ? prev : res.elements));
      showToast(`Removed chair assignment for ${guestName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove assignment', 'error');
    }
  }

  const activeAssignGuest: LayoutGuestRecord | undefined = layoutMeta?.guests.find(
    (g) => g.id === assignGuestId
  );

  const tools: Array<{ mode: ToolMode; label: string; icon: string }> = [
    { mode: 'select', label: 'Select', icon: 'arrow_selector_tool' },
    { mode: 'stage', label: 'Stage', icon: 'podium' },
    { mode: 'path', label: 'Path', icon: 'straighten' },
    { mode: 'round-table', label: 'Round', icon: 'panorama_fish_eye' },
    { mode: 'rect-table', label: 'Rect', icon: 'rectangle' },
    { mode: 'chair', label: 'Chair', icon: 'chair_alt' },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-container text-on-surface overflow-hidden">
      {/* Compact Top Toolbar */}
      <header className="min-h-[56px] bg-surface-container-low border-b border-sand px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Link
            to={user?.role === 'admin' ? '/admin/events' : '/app/seat'}
            className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-on-surface hover:border-inverse-surface transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
              arrow_back
            </span>
            <span>{user?.role === 'admin' ? 'Events' : 'Field Ops'}</span>
          </Link>

          <div className="min-w-[200px] max-w-[340px]">
            <label htmlFor="layout-event-select" className="sr-only">
              Select event layout
            </label>
            <select
              id="layout-event-select"
              value={selectedEventId}
              onChange={(e) => handleEventChange(e.target.value)}
              disabled={eventsLoading || events.length === 0}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.restaurantName})
                </option>
              ))}
            </select>
          </div>

          <span className="hidden xl:inline-flex items-center px-2.5 py-1 rounded-full bg-surface-container-high border border-sand text-[11px] font-medium text-secondary tabular-nums">
            Canvas {LAYOUT_CANVAS_SIZE} x {LAYOUT_CANVAS_SIZE}
          </span>

          {isDirty && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-status-warning-bg text-status-warning text-[11px] font-semibold">
              Unsaved changes
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {layoutMeta?.layout && layoutMeta.preloadCandidate && (
            <button
              type="button"
              disabled={initializing}
              onClick={() => setPreloadConfirmOpen(true)}
              className="min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-inverse-surface disabled:opacity-60"
            >
              Preload Previous Layout
            </button>
          )}

          <div className="flex items-center bg-surface-container border border-sand rounded-lg overflow-hidden">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.1) * 100) / 100))}
              className="min-h-[36px] px-2 text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px] block">
                remove
              </span>
            </button>
            <span className="px-2 text-xs font-semibold text-inverse-surface tabular-nums min-w-[46px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100))}
              className="min-h-[36px] px-2 text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px] block">
                add
              </span>
            </button>
            <button
              type="button"
              onClick={fitCanvas}
              className="min-h-[36px] px-2.5 border-l border-sand text-[11px] font-semibold text-secondary hover:bg-surface-container-high hover:text-inverse-surface"
            >
              Fit
            </button>
          </div>

          <div className="flex items-center gap-1 border-l border-sand pl-2">
            <button
              type="button"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface disabled:opacity-40"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                undo
              </span>
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface disabled:opacity-40"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                redo
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={saving || !layoutMeta?.layout}
            onClick={performSave}
            className="min-h-[38px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-obsidian/85 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
              check
            </span>
            <span>{saving ? 'Saving...' : 'Save Layout'}</span>
          </button>
        </div>
      </header>

      {/* Body States */}
      {eventsLoading && (
        <main className="flex-1 p-6">
          <LoadingBlock label="Loading events..." />
        </main>
      )}
      {!eventsLoading && eventsError && (
        <main className="flex-1 p-6">
          <ErrorBlock message={eventsError} onRetry={loadEvents} />
        </main>
      )}
      {!eventsLoading && !eventsError && events.length === 0 && (
        <main className="flex-1 p-6">
          <EmptyBlock
            icon="grid_view"
            title="No events found"
            description="Create an event first before designing its seating layout."
          />
        </main>
      )}

      {!eventsLoading && !eventsError && events.length > 0 && loading && (
        <main className="flex-1 p-6">
          <LoadingBlock label="Loading event layout..." />
        </main>
      )}

      {!eventsLoading && !eventsError && events.length > 0 && !loading && error && (
        <main className="flex-1 p-6">
          <ErrorBlock message={error} onRetry={() => loadLayout(selectedEventId)} />
        </main>
      )}

      {/* Layout Onboarding State (No layout created for event yet) */}
      {!eventsLoading &&
        !eventsError &&
        events.length > 0 &&
        !loading &&
        !error &&
        layoutMeta &&
        !layoutMeta.layout && (
          <main className="flex-1 canvas-dotted-grid flex items-center justify-center p-6">
            <div className="max-w-lg w-full bg-surface-container-low border border-sand rounded-xl p-6 sm:p-8 space-y-5 text-center">
              <div className="w-12 h-12 rounded-xl bg-secondary-container text-on-secondary-container mx-auto flex items-center justify-center">
                <span aria-hidden="true" className="material-symbols-outlined text-[24px]">
                  grid_view
                </span>
              </div>
              <div>
                <h1 className="font-headline font-bold text-xl text-inverse-surface">
                  Initialize Floorplan Layout
                </h1>
                <p className="text-sm text-on-surface-variant mt-1.5 leading-relaxed">
                  {layoutMeta.event.name} at <strong className="text-inverse-surface">{layoutMeta.event.restaurantName}</strong> does not have a layout yet.
                  Every event gets an isolated {LAYOUT_CANVAS_SIZE} x {LAYOUT_CANVAS_SIZE} canvas.
                </p>
              </div>

              <div className="space-y-3 text-left">
                {layoutMeta.preloadCandidate && (
                  <button
                    type="button"
                    disabled={initializing}
                    onClick={() => performInitLayout(true)}
                    className="w-full p-4 rounded-xl bg-inverse-surface text-inverse-primary hover:bg-obsidian/85 disabled:opacity-60 transition-colors flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        Preload from {layoutMeta.preloadCandidate.eventName}
                      </p>
                      <p className="text-xs text-white/75 mt-0.5 tabular-nums">
                        Deep copy {layoutMeta.preloadCandidate.elementCount} element(s) from{' '}
                        {formatWIB(layoutMeta.preloadCandidate.eventAt)}. No guest seats copied.
                      </p>
                    </div>
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                      content_copy
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={initializing}
                  onClick={() => performInitLayout(false)}
                  className="w-full p-4 rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface hover:border-inverse-surface disabled:opacity-60 transition-colors flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      Start Blank {LAYOUT_CANVAS_SIZE} x {LAYOUT_CANVAS_SIZE} Canvas
                    </p>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      Add stages, aisles, round or rectangular tables, and numbered chairs manually.
                    </p>
                  </div>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                    add
                  </span>
                </button>
              </div>
            </div>
          </main>
        )}

      {/* Main Freeform Workspace */}
      {!eventsLoading &&
        !eventsError &&
        events.length > 0 &&
        !loading &&
        !error &&
        layoutMeta?.layout && (
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
            {/* Left Tool Palette */}
            <aside
              aria-label="Layout tools"
              className="lg:w-20 bg-surface-container-low border-b lg:border-b-0 lg:border-r border-sand flex lg:flex-col items-center justify-center lg:justify-start px-2 py-2 lg:py-4 gap-1.5 shrink-0 z-20 overflow-x-auto"
            >
              {tools.map((tool) => {
                const active = activeTool === tool.mode;
                return (
                  <button
                    key={tool.mode}
                    type="button"
                    aria-pressed={active}
                    title={
                      tool.mode === 'select'
                        ? 'Select and drag elements'
                        : `Click canvas to place ${tool.label}. Double-click to place at center.`
                    }
                    onClick={() => setActiveTool(tool.mode)}
                    onDoubleClick={() => {
                      if (tool.mode !== 'select') {
                        const center = getViewportCenterVirtual();
                        placeElementAt(tool.mode, center.x, center.y);
                      }
                    }}
                    className={`min-w-[54px] lg:w-14 min-h-[48px] py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors shrink-0 ${
                      active
                        ? 'bg-inverse-surface text-inverse-primary'
                        : 'text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface'
                    }`}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                      {tool.icon}
                    </span>
                    <span className="text-[10px] font-semibold leading-none">{tool.label}</span>
                  </button>
                );
              })}
            </aside>

            {/* Center Zoomable Dotted Canvas */}
            <main
              ref={viewportRef}
              onWheel={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.1 : -0.1;
                  setZoom((z) =>
                    Math.min(1.5, Math.max(0.25, Math.round((z + delta) * 100) / 100))
                  );
                }
              }}
              className="flex-1 canvas-dotted-grid relative overflow-auto min-h-[360px]"
            >
              {activeTool !== 'select' && (
                <div className="sticky top-3 left-3 z-20 inline-flex items-center gap-2 ml-3 mt-3 px-3 py-1.5 rounded-full bg-inverse-surface text-inverse-primary text-xs font-semibold shadow-sm pointer-events-none">
                  <span>Click anywhere on the canvas to place {activeTool.replace('-', ' ')}</span>
                  <span className="text-white/70">(Esc to cancel)</span>
                </div>
              )}

              <div className="p-6 inline-block">
                <div
                  style={{
                    width: LAYOUT_CANVAS_SIZE * zoom,
                    height: LAYOUT_CANVAS_SIZE * zoom,
                  }}
                  className="relative"
                >
                  <div
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    style={{
                      width: LAYOUT_CANVAS_SIZE,
                      height: LAYOUT_CANVAS_SIZE,
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      cursor: spacePressed
                        ? 'grab'
                        : activeTool !== 'select'
                          ? 'crosshair'
                          : 'default',
                    }}
                    className="relative border border-sand/90 bg-[#F8F5EF]/70 select-none"
                  >
                    {/* Paths & Stages render below tables/chairs */}
                    {elements
                      .filter((el) => el.type === 'path' || el.type === 'stage')
                      .map((el) => {
                        const isSelected = selectedId === el.id;
                        const subtitle =
                          typeof el.meta?.subtitle === 'string' ? el.meta.subtitle : '';
                        return (
                          <div
                            key={el.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`${el.type} ${el.label ?? ''}`}
                            onPointerDown={(e) => startElementDrag(e, el)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedId(el.id);
                              }
                            }}
                            style={{
                              left: el.x,
                              top: el.y,
                              width: el.width,
                              height: el.height,
                              transform: `rotate(${el.rotation}deg)`,
                            }}
                            className={`absolute flex flex-col items-center justify-center text-center transition-shadow ${
                              el.type === 'stage'
                                ? 'bg-surface-container-lowest border-2 rounded-xl shadow-sm'
                                : 'bg-surface-container-low/85 border-2 border-dashed rounded-lg'
                            } ${
                              isSelected
                                ? 'border-inverse-surface ring-4 ring-inverse-surface/10 z-20'
                                : el.type === 'stage'
                                  ? 'border-sand z-10'
                                  : 'border-secondary/60 z-0'
                            }`}
                          >
                            <span
                              className={`font-headline font-bold tracking-[0.2em] ${
                                el.type === 'stage'
                                  ? 'text-xl text-inverse-surface'
                                  : 'text-base text-secondary'
                              }`}
                            >
                              {el.label || el.type.toUpperCase()}
                            </span>
                            {subtitle && (
                              <span className="text-xs text-on-surface-variant mt-1 tracking-wider">
                                {subtitle}
                              </span>
                            )}

                            {isSelected && (
                              <>
                                <div
                                  onPointerDown={(e) => startRotate(e, el)}
                                  title="Drag to rotate"
                                  className="absolute -top-10 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab"
                                >
                                  <div className="w-5 h-5 rounded-full bg-surface-container-lowest border-2 border-inverse-surface shadow-sm flex items-center justify-center">
                                    <div className="w-2 h-2 rounded-full bg-inverse-surface" />
                                  </div>
                                  <div className="w-0.5 h-5 bg-inverse-surface" />
                                </div>
                                <div
                                  onPointerDown={(e) => startResize(e, el)}
                                  title="Drag to resize"
                                  className="absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded bg-inverse-surface border-2 border-white shadow cursor-nwse-resize"
                                />
                              </>
                            )}
                          </div>
                        );
                      })}

                    {/* Tables */}
                    {elements
                      .filter((el) => el.type === 'table')
                      .map((el) => {
                        const isSelected = selectedId === el.id;
                        const childChairs = elements.filter((ch) => ch.parentTableId === el.id);
                        const assignedCount = childChairs.filter((ch) =>
                          seatByChairId.has(ch.id)
                        ).length;
                        return (
                          <div
                            key={el.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`Table ${el.label ?? ''}, ${childChairs.length} chairs`}
                            onPointerDown={(e) => startElementDrag(e, el)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedId(el.id);
                              }
                            }}
                            style={{
                              left: el.x,
                              top: el.y,
                              width: el.width,
                              height: el.height,
                              transform: `rotate(${el.rotation}deg)`,
                            }}
                            className={`absolute bg-surface-container-lowest flex flex-col items-center justify-center text-center shadow-sm ${
                              el.shape === 'rect' ? 'rounded-xl' : 'rounded-full'
                            } ${
                              isSelected
                                ? 'border-2 border-inverse-surface ring-4 ring-inverse-surface/10 z-20'
                                : 'border-2 border-sand z-10'
                            }`}
                          >
                            <span className="font-headline font-bold text-lg text-inverse-surface leading-tight px-2 truncate max-w-full">
                              {el.label}
                            </span>
                            <span className="text-xs font-medium text-on-surface-variant tabular-nums mt-0.5">
                              {assignedCount}/{childChairs.length} seats
                            </span>

                            {isSelected && (
                              <>
                                <div
                                  onPointerDown={(e) => startRotate(e, el)}
                                  title="Drag to rotate table and chairs"
                                  className="absolute -top-12 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab"
                                >
                                  <div className="w-6 h-6 rounded-full bg-surface-container-lowest border-2 border-inverse-surface shadow-sm flex items-center justify-center">
                                    <div className="w-2 h-2 rounded-full bg-inverse-surface" />
                                  </div>
                                  <div className="w-0.5 h-6 bg-inverse-surface" />
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}

                    {/* Chairs */}
                    {elements
                      .filter((el) => el.type === 'chair')
                      .map((el) => {
                        const isSelected = selectedId === el.id;
                        const seat = seatByChairId.get(el.id);
                        const status = getChairStatus(seat);
                        return (
                          <div
                            key={el.id}
                            role="button"
                            tabIndex={0}
                            title={
                              seat
                                ? `${seat.guestName} (${seat.arrivedPax}/${seat.totalPax} pax)`
                                : `Chair ${el.chairNumber ?? ''} (Empty)`
                            }
                            aria-label={
                              seat
                                ? `Chair ${el.chairNumber ?? ''}, assigned to ${seat.guestName}`
                                : `Chair ${el.chairNumber ?? ''}, empty`
                            }
                            onPointerDown={(e) => startElementDrag(e, el)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedId(el.id);
                              }
                            }}
                            style={{
                              left: el.x,
                              top: el.y,
                              width: el.width,
                              height: el.height,
                            }}
                            className={`absolute rounded-full border-2 flex items-center justify-center text-sm font-bold tabular-nums z-10 ${
                              CHAIR_STYLE[status]
                            } ${isSelected ? 'ring-4 ring-inverse-surface/30 border-inverse-surface z-30' : ''}`}
                          >
                            {el.chairNumber ?? 'C'}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </main>

            {/* Right Inspector Panel */}
            <aside className="lg:w-80 bg-surface-container-low border-t lg:border-t-0 lg:border-l border-sand flex flex-col justify-between shrink-0 z-20 overflow-y-auto max-h-[42vh] lg:max-h-none">
              <div className="p-5 space-y-5">
                {!selectedElement && (
                  <div className="space-y-4">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-widest text-secondary">
                        Layout Summary
                      </span>
                      <h2 className="font-headline font-bold text-base text-inverse-surface mt-0.5">
                        {layoutMeta.event.name}
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {layoutMeta.event.restaurantName}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-center tabular-nums">
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-sand">
                        <p className="font-headline font-bold text-xl text-inverse-surface">
                          {summary.tables}
                        </p>
                        <p className="text-[11px] text-on-surface-variant">Tables</p>
                      </div>
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-sand">
                        <p className="font-headline font-bold text-xl text-inverse-surface">
                          {summary.chairs}
                        </p>
                        <p className="text-[11px] text-on-surface-variant">Chairs</p>
                      </div>
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-sand">
                        <p className="font-headline font-bold text-xl text-status-reserved">
                          {summary.assignedChairs}
                        </p>
                        <p className="text-[11px] text-on-surface-variant">Assigned Seats</p>
                      </div>
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-sand">
                        <p className="font-headline font-bold text-xl text-status-warning">
                          {summary.unassignedGuests}
                        </p>
                        <p className="text-[11px] text-on-surface-variant">Unassigned Guests</p>
                      </div>
                    </div>

                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      Select any stage, path, table, or chair on the canvas to edit its properties or pre-assign guests.
                      Hold <strong className="text-inverse-surface">Space</strong> and drag to pan, or use arrow keys to nudge.
                    </p>
                  </div>
                )}

                {selectedElement && (selectedElement.type === 'stage' || selectedElement.type === 'path') && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-sand pb-3">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-widest text-secondary">
                          Selected {selectedElement.type}
                        </span>
                        <h2 className="font-headline font-bold text-base text-inverse-surface mt-0.5">
                          {selectedElement.label || selectedElement.type}
                        </h2>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete ${selectedElement.type}`}
                        onClick={() => requestDeleteElement(selectedElement.id)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-status-danger-bg hover:text-status-danger"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                          delete
                        </span>
                      </button>
                    </div>

                    <div>
                      <label htmlFor="insp-el-label" className="block text-xs font-semibold text-on-surface mb-1">
                        Label
                      </label>
                      <input
                        id="insp-el-label"
                        value={selectedElement.label ?? ''}
                        onChange={(e) =>
                          commitElements((prev) =>
                            prev.map((el) =>
                              el.id === selectedElement.id ? { ...el, label: e.target.value } : el
                            )
                          )
                        }
                        className="w-full min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-inverse-surface"
                      />
                    </div>

                    {selectedElement.type === 'stage' && (
                      <div>
                        <label htmlFor="insp-stage-sub" className="block text-xs font-semibold text-on-surface mb-1">
                          Subtitle
                        </label>
                        <input
                          id="insp-stage-sub"
                          value={
                            typeof selectedElement.meta?.subtitle === 'string'
                              ? selectedElement.meta.subtitle
                              : ''
                          }
                          onChange={(e) =>
                            commitElements((prev) =>
                              prev.map((el) =>
                                el.id === selectedElement.id
                                  ? { ...el, meta: { ...(el.meta ?? {}), subtitle: e.target.value } }
                                  : el
                              )
                            )
                          }
                          className="w-full min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs text-inverse-surface"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="insp-el-w" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Width
                        </label>
                        <input
                          id="insp-el-w"
                          type="number"
                          min={20}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.width)}
                          onChange={(e) => {
                            const width = Math.max(20, Math.min(LAYOUT_CANVAS_SIZE, Number(e.target.value) || 20));
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, width } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="insp-el-h" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Height
                        </label>
                        <input
                          id="insp-el-h"
                          type="number"
                          min={20}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.height)}
                          onChange={(e) => {
                            const height = Math.max(20, Math.min(LAYOUT_CANVAS_SIZE, Number(e.target.value) || 20));
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, height } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="insp-el-rot" className="text-xs font-semibold text-on-surface">
                          Rotation
                        </label>
                        <span className="text-xs font-semibold text-secondary tabular-nums">
                          {selectedElement.rotation}°
                        </span>
                      </div>
                      <input
                        id="insp-el-rot"
                        type="range"
                        min={0}
                        max={359}
                        value={selectedElement.rotation}
                        onChange={(e) =>
                          commitElements((prev) =>
                            prev.map((el) =>
                              el.id === selectedElement.id
                                ? { ...el, rotation: Number(e.target.value) }
                                : el
                            )
                          )
                        }
                        className="w-full editor-slider"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="insp-el-x" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position X
                        </label>
                        <input
                          id="insp-el-x"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.x)}
                          onChange={(e) => {
                            const pos = clampPosition(
                              Number(e.target.value) || 0,
                              selectedElement.y,
                              selectedElement.width,
                              selectedElement.height
                            );
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, x: pos.x } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="insp-el-y" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position Y
                        </label>
                        <input
                          id="insp-el-y"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.y)}
                          onChange={(e) => {
                            const pos = clampPosition(
                              selectedElement.x,
                              Number(e.target.value) || 0,
                              selectedElement.width,
                              selectedElement.height
                            );
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, y: pos.y } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {selectedElement && selectedElement.type === 'table' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-sand pb-3">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-widest text-secondary">
                          Selected Table ({selectedElement.shape === 'rect' ? 'Rect' : 'Round'})
                        </span>
                        <h2 className="font-headline font-bold text-base text-inverse-surface mt-0.5">
                          {selectedElement.label || 'Unnamed Table'}
                        </h2>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete table"
                        onClick={() => requestDeleteElement(selectedElement.id)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-status-danger-bg hover:text-status-danger"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                          delete
                        </span>
                      </button>
                    </div>

                    <div>
                      <label htmlFor="insp-table-name" className="block text-xs font-semibold text-on-surface mb-1">
                        Table Name (unique)
                      </label>
                      <input
                        id="insp-table-name"
                        value={selectedElement.label ?? ''}
                        onChange={(e) =>
                          commitElements((prev) =>
                            prev.map((el) =>
                              el.id === selectedElement.id ? { ...el, label: e.target.value } : el
                            )
                          )
                        }
                        className="w-full min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-inverse-surface"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-on-surface">Shape</span>
                      <div className="flex rounded-lg border border-sand overflow-hidden bg-surface-container-lowest">
                        {(['round', 'rect'] as const).map((shapeOption) => (
                          <button
                            key={shapeOption}
                            type="button"
                            onClick={() => {
                              commitElements((prev) => {
                                const table = prev.find((el) => el.id === selectedElement.id);
                                if (!table) return prev;
                                const nextW = shapeOption === 'rect' ? 280 : 160;
                                const nextH = shapeOption === 'rect' ? 120 : 160;
                                const updated = {
                                  ...table,
                                  shape: shapeOption,
                                  width: nextW,
                                  height: nextH,
                                };
                                const existingChairs = prev.filter(
                                  (el) => el.parentTableId === table.id
                                );
                                const nextChairs = arrangeChairsAroundTable(
                                  updated,
                                  existingChairs,
                                  existingChairs.length || (shapeOption === 'round' ? 8 : 6)
                                );
                                return [
                                  ...prev.filter(
                                    (el) => el.id !== table.id && el.parentTableId !== table.id
                                  ),
                                  updated,
                                  ...nextChairs,
                                ];
                              });
                            }}
                            className={`min-h-[34px] px-3 text-xs font-semibold capitalize ${
                              selectedElement.shape === shapeOption
                                ? 'bg-inverse-surface text-inverse-primary'
                                : 'text-on-surface-variant hover:bg-surface-container-high'
                            }`}
                          >
                            {shapeOption}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-on-surface">Chair Count</span>
                      <div className="flex items-center border border-sand rounded-lg bg-surface-container-lowest overflow-hidden">
                        <button
                          type="button"
                          aria-label="Decrease chairs"
                          disabled={selectedTableChairs.length <= 1}
                          onClick={() =>
                            updateTableChairs(selectedElement.id, selectedTableChairs.length - 1)
                          }
                          className="min-h-[34px] px-2.5 text-on-surface-variant hover:bg-surface-container-high disabled:opacity-40"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[14px] block">
                            remove
                          </span>
                        </button>
                        <span className="px-3 text-xs font-semibold text-inverse-surface tabular-nums">
                          {selectedTableChairs.length}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase chairs"
                          disabled={selectedTableChairs.length >= 24}
                          onClick={() =>
                            updateTableChairs(selectedElement.id, selectedTableChairs.length + 1)
                          }
                          className="min-h-[34px] px-2.5 text-on-surface-variant hover:bg-surface-container-high disabled:opacity-40"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[14px] block">
                            add
                          </span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="insp-table-rot" className="text-xs font-semibold text-on-surface">
                          Rotation
                        </label>
                        <span className="text-xs font-semibold text-secondary tabular-nums">
                          {selectedElement.rotation}°
                        </span>
                      </div>
                      <input
                        id="insp-table-rot"
                        type="range"
                        min={0}
                        max={359}
                        value={selectedElement.rotation}
                        onChange={(e) =>
                          commitElements((prev) =>
                            rotateTableGroup(prev, selectedElement.id, Number(e.target.value))
                          )
                        }
                        className="w-full editor-slider"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="insp-table-x" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position X
                        </label>
                        <input
                          id="insp-table-x"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.x)}
                          onChange={(e) => {
                            const dx = (Number(e.target.value) || 0) - selectedElement.x;
                            commitElements((prev) => moveElementGroup(prev, selectedElement.id, dx, 0));
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="insp-table-y" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position Y
                        </label>
                        <input
                          id="insp-table-y"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.y)}
                          onChange={(e) => {
                            const dy = (Number(e.target.value) || 0) - selectedElement.y;
                            commitElements((prev) => moveElementGroup(prev, selectedElement.id, 0, dy));
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => updateTableChairs(selectedElement.id, selectedTableChairs.length)}
                      className="w-full min-h-[36px] rounded-lg border border-sand bg-surface-container-lowest text-xs font-medium text-on-surface hover:border-inverse-surface"
                    >
                      Reset Chair Arrangement
                    </button>

                    {/* Pre-Assign Guest Section */}
                    <div className="pt-4 border-t border-sand space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-headline font-bold text-xs text-inverse-surface">
                          Pre-Assign Guest
                        </h3>
                        <span className="text-[11px] text-on-surface-variant tabular-nums">
                          {selectedTableChairs.filter((ch) => seatByChairId.has(ch.id)).length} /{' '}
                          {selectedTableChairs.length} assigned
                        </span>
                      </div>

                      {selectedTableGuestGroups.length > 0 && (
                        <ul className="space-y-2">
                          {selectedTableGuestGroups.map((grp) => (
                            <li
                              key={grp.guestId}
                              className="p-3 rounded-xl bg-surface-container-lowest border border-sand space-y-1.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-semibold text-inverse-surface leading-snug">
                                  {grp.guestName} ({grp.arrivedPax}/{grp.totalPax} pax)
                                </p>
                                <button
                                  type="button"
                                  aria-label={`Remove ${grp.guestName} from table`}
                                  onClick={() => handleUnassignGuest(grp.guestId, grp.guestName)}
                                  className="text-on-surface-variant hover:text-status-danger shrink-0"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    close
                                  </span>
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge label={grp.tag} tone={guestTagTone(grp.tag)} />
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-status-reserved-bg text-status-reserved border border-status-reserved/40 tabular-nums">
                                  Chairs {formatChairRanges(grp.chairNumbers)}
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}

                      <button
                        type="button"
                        onClick={openAssignGuestModal}
                        disabled={selectedTableChairs.length === 0}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest hover:border-inverse-surface text-xs font-semibold text-inverse-surface flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                          add
                        </span>
                        <span>Assign Guest</span>
                      </button>
                    </div>
                  </div>
                )}

                {selectedElement && selectedElement.type === 'chair' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-sand pb-3">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-widest text-secondary">
                          Selected Chair
                        </span>
                        <h2 className="font-headline font-bold text-base text-inverse-surface mt-0.5 tabular-nums">
                          {selectedElement.chairNumber !== null
                            ? `Chair #${selectedElement.chairNumber}`
                            : 'Standalone Chair'}
                        </h2>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete chair"
                        onClick={() => requestDeleteElement(selectedElement.id)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-status-danger-bg hover:text-status-danger"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                          delete
                        </span>
                      </button>
                    </div>

                    {selectedElement.parentTableId && (
                      <button
                        type="button"
                        onClick={() => setSelectedId(selectedElement.parentTableId)}
                        className="w-full min-h-[36px] rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-inverse-surface"
                      >
                        Select Parent Table
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="insp-ch-x" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position X
                        </label>
                        <input
                          id="insp-ch-x"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.x)}
                          onChange={(e) => {
                            const pos = clampPosition(
                              Number(e.target.value) || 0,
                              selectedElement.y,
                              selectedElement.width,
                              selectedElement.height
                            );
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, x: pos.x } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="insp-ch-y" className="block text-[11px] font-medium text-on-surface-variant mb-1">
                          Position Y
                        </label>
                        <input
                          id="insp-ch-y"
                          type="number"
                          min={0}
                          max={LAYOUT_CANVAS_SIZE}
                          value={Math.round(selectedElement.y)}
                          onChange={(e) => {
                            const pos = clampPosition(
                              selectedElement.x,
                              Number(e.target.value) || 0,
                              selectedElement.width,
                              selectedElement.height
                            );
                            commitElements((prev) =>
                              prev.map((el) => (el.id === selectedElement.id ? { ...el, y: pos.y } : el))
                            );
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-sand bg-surface-container-lowest text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    {seatByChairId.has(selectedElement.id) && (
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-sand space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                          Assigned Guest
                        </p>
                        <p className="text-xs font-semibold text-inverse-surface">
                          {seatByChairId.get(selectedElement.id)?.guestName}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Chair Status Legend */}
              <div className="p-5 border-t border-sand bg-surface-container/60 space-y-2.5 shrink-0">
                <span className="block text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Chair Status Legend
                </span>
                <div className="space-y-1.5 text-xs text-on-surface">
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${CHAIR_STYLE.empty}`} />
                    <span>Empty</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${CHAIR_STYLE.reserved}`} />
                    <span>Pre-Assigned / Reserved</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${CHAIR_STYLE.partial}`} />
                    <span>Partial Arrival</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${CHAIR_STYLE.seated}`} />
                    <span>Seated</span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

      {/* Pre-Assign Guest Modal */}
      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={`Pre-Assign Guest to ${selectedElement?.label ?? 'Table'}`}
        subtitle={
          isDirty
            ? 'Unsaved layout edits will be saved automatically before assigning seats.'
            : 'Choose a guest and select at least one chair per guest pax.'
        }
      >
        {!layoutMeta || layoutMeta.guests.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-on-surface">
              This event has no guests yet. Add guests in Guest Management before pre-assigning seats.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium"
              >
                Close
              </button>
              {user?.role === 'admin' && (
                <Link
                  to={`/admin/guests?eventId=${selectedEventId}`}
                  className="inline-flex items-center min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold"
                >
                  Open Guests
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {assignError && (
              <div
                role="alert"
                className="bg-status-danger-bg border border-status-danger/30 rounded-lg px-3 py-2 text-xs font-medium text-status-danger"
              >
                {assignError}
              </div>
            )}

            <div>
              <label htmlFor="preassign-guest" className="block text-xs font-semibold text-inverse-surface mb-1">
                Event Guest
              </label>
              <select
                id="preassign-guest"
                value={assignGuestId}
                onChange={(e) => handleSelectAssignGuest(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm"
              >
                {layoutMeta.guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.totalPax} pax · {g.tag})
                    {g.tableLabel ? ` [Currently: ${g.tableLabel}]` : ''}
                  </option>
                ))}
              </select>
            </div>

            {activeAssignGuest && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-inverse-surface">
                    Select Chairs on {selectedElement?.label}
                  </span>
                  <span
                    className={`font-semibold tabular-nums ${
                      assignChairIds.length < activeAssignGuest.totalPax
                        ? 'text-status-danger'
                        : 'text-status-seated'
                    }`}
                  >
                    {assignChairIds.length} / {activeAssignGuest.totalPax} required
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedTableChairs.map((ch) => {
                    const occupant = seatByChairId.get(ch.id);
                    const occupiedByOther =
                      Boolean(occupant) && occupant?.guestId !== activeAssignGuest.id;
                    const checked = assignChairIds.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        disabled={occupiedByOther}
                        aria-pressed={checked}
                        title={
                          occupiedByOther
                            ? `Occupied by ${occupant?.guestName}`
                            : `Toggle Chair ${ch.chairNumber}`
                        }
                        onClick={() => toggleAssignChair(ch.id)}
                        className={`min-h-[40px] min-w-[44px] px-3 rounded-lg border-2 text-xs font-bold tabular-nums transition-colors ${
                          occupiedByOther
                            ? 'bg-surface-container border-sand text-on-surface-variant/50'
                            : checked
                              ? 'bg-inverse-surface border-inverse-surface text-inverse-primary'
                              : 'bg-surface-container-lowest border-sand text-inverse-surface hover:border-inverse-surface'
                        }`}
                      >
                        #{ch.chairNumber ?? '?'}
                      </button>
                    );
                  })}
                </div>

                {assignChairIds.length < activeAssignGuest.totalPax && (
                  <p className="text-xs text-status-danger font-medium">
                    Not enough chairs selected for {activeAssignGuest.name} ({activeAssignGuest.totalPax} pax required).
                  </p>
                )}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  assigningGuest ||
                  !activeAssignGuest ||
                  assignChairIds.length < (activeAssignGuest?.totalPax ?? 1)
                }
                onClick={handleSubmitPreAssign}
                className="min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 disabled:opacity-50"
              >
                {assigningGuest ? 'Assigning...' : 'Assign Chairs'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={preloadConfirmOpen}
        onClose={() => setPreloadConfirmOpen(false)}
        onConfirm={() => performInitLayout(true, true)}
        loading={initializing}
        destructive
        title="Replace with Previous Restaurant Layout?"
        description={`Replace the current canvas with a deep copy of "${layoutMeta?.preloadCandidate?.eventName ?? ''}" (${layoutMeta?.preloadCandidate?.elementCount ?? 0} elements)? Existing guest chair assignments on this event will be cleared.`}
        confirmLabel="Replace Layout"
      />

      <ConfirmDialog
        open={pendingEventSwitch !== null}
        onClose={() => setPendingEventSwitch(null)}
        onConfirm={() => {
          if (pendingEventSwitch) switchEvent(pendingEventSwitch);
        }}
        destructive
        title="Discard Unsaved Changes?"
        description="You have unsaved edits on this layout. Switching events will discard them."
        confirmLabel="Discard & Switch"
      />

      <ConfirmDialog
        open={deleteConfirmId !== null}
        onClose={() => setDeleteConfirmId(null)}
        onConfirm={() => {
          if (deleteConfirmId) performDeleteElement(deleteConfirmId);
        }}
        destructive
        title="Delete Assigned Element?"
        description="This table or chair has guest pre-assignments. Removing it will unassign those seats when you save."
        confirmLabel="Delete"
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg flex items-center gap-2 z-50 ${
            toast.type === 'error'
              ? 'bg-status-danger text-white'
              : 'bg-inverse-surface text-inverse-primary'
          }`}
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            {toast.type === 'error' ? 'error' : 'check_circle'}
          </span>
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
