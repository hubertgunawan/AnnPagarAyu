import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiFetch } from '../lib/api';
import type {
  FieldGuestRecord,
  PendingPhotoUpload,
  TodayEventRecord,
} from '../lib/fieldTypes';

const STORAGE_KEY = 'ann_active_field_event_id';

interface FieldEventContextValue {
  events: TodayEventRecord[];
  activeEvent: TodayEventRecord | null;
  activeEventId: string | null;
  setActiveEventId: (eventId: string) => void;
  dateWIB: string;
  loading: boolean;
  error: string | null;
  refreshEvents: () => Promise<void>;
  uploads: Record<string, PendingPhotoUpload>;
  startPhotoUpload: (
    guestId: string,
    guestName: string,
    eventId: string,
    blob: Blob,
    previewUrl: string
  ) => Promise<FieldGuestRecord | null>;
  retryPhotoUpload: (guestId: string) => Promise<FieldGuestRecord | null>;
  dismissUpload: (guestId: string) => void;
}

const FieldEventContext = createContext<FieldEventContextValue | null>(null);

export function FieldEventProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<TodayEventRecord[]>([]);
  const [activeEventId, setActiveEventIdState] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [dateWIB, setDateWIB] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<Record<string, PendingPhotoUpload>>({});
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;

  const setActiveEventId = useCallback((eventId: string) => {
    setActiveEventIdState(eventId);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, eventId);
    } catch {
      // Ignore storage failures in private browsing.
    }
  }, []);

  const refreshEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ dateWIB: string; events: TodayEventRecord[] }>(
        '/api/events/today'
      );
      setDateWIB(res.dateWIB);
      setEvents(res.events);
      setActiveEventIdState((prev) => {
        if (prev && res.events.some((ev) => ev.id === prev)) {
          return prev;
        }
        const nextId = res.events[0]?.id ?? null;
        try {
          if (nextId) window.sessionStorage.setItem(STORAGE_KEY, nextId);
          else window.sessionStorage.removeItem(STORAGE_KEY);
        } catch {
          // Ignore storage failures.
        }
        return nextId;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load today events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshEvents();
  }, [refreshEvents]);

  const startPhotoUpload = useCallback(
    async (
      guestId: string,
      guestName: string,
      eventId: string,
      blob: Blob,
      previewUrl: string
    ): Promise<FieldGuestRecord | null> => {
      setUploads((prev) => ({
        ...prev,
        [guestId]: {
          guestId,
          guestName,
          eventId,
          blob,
          previewUrl,
          status: 'uploading',
        },
      }));

      try {
        const formData = new FormData();
        formData.append('photo', blob, `attendance-${guestId}.jpg`);
        const res = await apiFetch<{ guest: FieldGuestRecord }>(`/api/guests/${guestId}/photo`, {
          method: 'POST',
          body: formData,
        });

        setUploads((prev) => {
          const current = prev[guestId];
          if (!current) return prev;
          return {
            ...prev,
            [guestId]: {
              ...current,
              status: 'uploaded',
              error: undefined,
            },
          };
        });
        return res.guest;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Photo upload failed';
        // Best-effort status sync so admin dashboard highlights failed uploads.
        apiFetch(`/api/guests/${guestId}/photo-status`, {
          method: 'PATCH',
          body: JSON.stringify({ photoStatus: 'failed' }),
        }).catch(() => {});

        setUploads((prev) => {
          const current = prev[guestId];
          if (!current) return prev;
          return {
            ...prev,
            [guestId]: {
              ...current,
              status: 'failed',
              error: message,
            },
          };
        });
        return null;
      }
    },
    []
  );

  const retryPhotoUpload = useCallback(
    async (guestId: string): Promise<FieldGuestRecord | null> => {
      const existing = uploadsRef.current[guestId];
      if (!existing) return null;
      return startPhotoUpload(
        existing.guestId,
        existing.guestName,
        existing.eventId,
        existing.blob,
        existing.previewUrl
      );
    },
    [startPhotoUpload]
  );

  const dismissUpload = useCallback((guestId: string) => {
    setUploads((prev) => {
      const next = { ...prev };
      delete next[guestId];
      return next;
    });
  }, []);

  const activeEvent = useMemo(
    () => events.find((ev) => ev.id === activeEventId) ?? events[0] ?? null,
    [events, activeEventId]
  );

  const value = useMemo<FieldEventContextValue>(
    () => ({
      events,
      activeEvent,
      activeEventId: activeEvent?.id ?? null,
      setActiveEventId,
      dateWIB,
      loading,
      error,
      refreshEvents,
      uploads,
      startPhotoUpload,
      retryPhotoUpload,
      dismissUpload,
    }),
    [
      events,
      activeEvent,
      setActiveEventId,
      dateWIB,
      loading,
      error,
      refreshEvents,
      uploads,
      startPhotoUpload,
      retryPhotoUpload,
      dismissUpload,
    ]
  );

  return <FieldEventContext.Provider value={value}>{children}</FieldEventContext.Provider>;
}

export function useFieldEvent(): FieldEventContextValue {
  const ctx = useContext(FieldEventContext);
  if (!ctx) {
    throw new Error('useFieldEvent must be used within FieldEventProvider');
  }
  return ctx;
}
