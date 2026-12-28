import { ANGPAO_TYPES, type AngpaoType, GUEST_TAGS, type GuestTag } from '@ann/shared';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Modal } from '../../components/admin/Modal';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import { guestTagTone, StatusBadge } from '../../components/admin/StatusBadge';
import { CameraCaptureModal } from '../../components/field/CameraCaptureModal';
import { FieldLayout } from '../../components/field/FieldLayout';
import { QrScannerModal } from '../../components/field/QrScannerModal';
import { useFieldEvent } from '../../context/FieldEventContext';
import { apiFetch, ApiError } from '../../lib/api';
import {
  ANGPAO_LABELS,
  type CheckInResponse,
  type FieldGuestRecord,
  type FieldGuestsResponse,
  formatQueueNumber,
} from '../../lib/fieldTypes';
import { type CompressedPhoto, formatBytes } from '../../lib/imageCompression';
import { EASE_GENTLE, gsap, prefersReducedMotion } from '../../lib/motion';

interface StagedPhoto {
  blob: Blob;
  previewUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  uploadStartedForGuestId: string | null;
}

export function FieldAttendancePage() {
  const {
    activeEvent,
    loading: eventsLoading,
    error: eventsError,
    refreshEvents,
    uploads,
    startPhotoUpload,
    retryPhotoUpload,
    dismissUpload,
  } = useFieldEvent();

  const confirmCardRef = useRef<HTMLElement | null>(null);

  const [guests, setGuests] = useState<FieldGuestRecord[]>([]);
  const [queueCounter, setQueueCounter] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [stagedPhoto, setStagedPhoto] = useState<StagedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<'current' | FieldGuestRecord | null>(null);

  const [search, setSearch] = useState('');
  const [selectedGuest, setSelectedGuest] = useState<FieldGuestRecord | null>(null);
  const [arrivedPax, setArrivedPax] = useState(1);
  const [allowExceedPax, setAllowExceedPax] = useState(false);
  const [angpaoType, setAngpaoType] = useState<AngpaoType>('angpao');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<CheckInResponse | null>(null);

  const [qrOpen, setQrOpen] = useState(false);
  const [qrNotice, setQrNotice] = useState<string | null>(null);

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPax, setWalkInPax] = useState(2);
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInTag, setWalkInTag] = useState<GuestTag>('Regular');
  const [walkInBusy, setWalkInBusy] = useState(false);
  const [walkInError, setWalkInError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!confirmed || prefersReducedMotion() || !confirmCardRef.current) return;

    const ctx = gsap.context(() => {
      gsap.from(confirmCardRef.current, {
        scale: 0.96,
        y: 10,
        opacity: 0,
        duration: 0.32,
        ease: EASE_GENTLE,
        clearProps: 'transform,opacity',
      });
      gsap.from('[data-gsap="queue-number"]', {
        scale: 0.9,
        duration: 0.28,
        delay: 0.08,
        ease: 'back.out(1.6)',
        clearProps: 'transform',
      });
    }, confirmCardRef);

    return () => ctx.revert();
  }, [confirmed?.guest.id, confirmed?.queueNumber]);

  const loadGuests = useCallback(async (eventId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FieldGuestsResponse>(`/api/events/${eventId}/guests`);
      setGuests(res.guests);
      setQueueCounter(res.event.queueCounter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load guests');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeEvent) {
      setGuests([]);
      setQueueCounter(0);
      return;
    }
    loadGuests(activeEvent.id);
    setSelectedGuest(null);
    setConfirmed(null);
    setStagedPhoto(null);
  }, [activeEvent, loadGuests]);

  const selectGuest = useCallback((guest: FieldGuestRecord) => {
    setSelectedGuest(guest);
    setConfirmed(null);
    setSaveError(null);
    setQrNotice(null);
    setAllowExceedPax(false);
    const defaultPax = guest.arrivedPax > 0 ? guest.arrivedPax : guest.totalPax;
    setArrivedPax(defaultPax);
    setAngpaoType(guest.angpaoType ?? 'angpao');
  }, []);

  // Start background upload automatically once BOTH a photo and a guest are ready.
  useEffect(() => {
    if (!activeEvent || !selectedGuest || !stagedPhoto) return;
    if (stagedPhoto.uploadStartedForGuestId === selectedGuest.id) return;

    const targetGuestId = selectedGuest.id;
    const targetGuestName = selectedGuest.name;
    const photoBlob = stagedPhoto.blob;
    const photoPreview = stagedPhoto.previewUrl;

    setStagedPhoto((prev) =>
      prev ? { ...prev, uploadStartedForGuestId: targetGuestId } : prev
    );

    startPhotoUpload(targetGuestId, targetGuestName, activeEvent.id, photoBlob, photoPreview).then(
      (updatedGuest) => {
        if (updatedGuest) {
          setGuests((prev) => prev.map((g) => (g.id === updatedGuest.id ? updatedGuest : g)));
          setSelectedGuest((prev) => (prev?.id === updatedGuest.id ? updatedGuest : prev));
        }
      }
    );
  }, [activeEvent, selectedGuest, stagedPhoto, startPhotoUpload]);

  function handleCameraCapture(photo: CompressedPhoto) {
    const target = cameraTarget;
    setCameraTarget(null);
    setPhotoError(null);
    if (!target) return;

    if (target === 'current') {
      setStagedPhoto({
        blob: photo.blob,
        previewUrl: photo.previewUrl,
        sizeBytes: photo.blob.size,
        width: photo.width,
        height: photo.height,
        uploadStartedForGuestId: null,
      });
      return;
    }

    if (!activeEvent) return;
    startPhotoUpload(target.id, target.name, activeEvent.id, photo.blob, photo.previewUrl).then(
      (updated) => {
        if (updated) {
          setGuests((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
        }
      }
    );
  }

  function handleQrScan(code: string) {
    setQrOpen(false);
    const trimmed = code.trim();
    const matched = guests.find((g) => g.qrCode.toLowerCase() === trimmed.toLowerCase());
    if (matched) {
      if (matched.checkedInAt !== null && matched.arrivedPax >= matched.totalPax) {
        setQrNotice(
          `${matched.name} is already checked in (${formatQueueNumber(matched.queueNumber)}).`
        );
        return;
      }
      selectGuest(matched);
      setSearch(matched.name);
      setQrNotice(`Matched ${matched.name} via QR code.`);
      return;
    }
    setQrNotice(`No guest matched QR code "${trimmed}" in this event.`);
  }

  async function handleWalkInSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeEvent) return;
    setWalkInBusy(true);
    setWalkInError(null);
    try {
      const res = await apiFetch<{ guest: FieldGuestRecord }>(
        `/api/events/${activeEvent.id}/guests/walk-in`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: walkInName.trim(),
            totalPax: walkInPax,
            phoneNumber: walkInPhone.trim() || null,
            tag: walkInTag,
          }),
        }
      );
      setGuests((prev) => [...prev, res.guest].sort((a, b) => a.name.localeCompare(b.name)));
      selectGuest(res.guest);
      setSearch(res.guest.name);
      setWalkInOpen(false);
      setWalkInName('');
      setWalkInPax(2);
      setWalkInPhone('');
      setWalkInTag('Regular');
    } catch (err) {
      setWalkInError(err instanceof Error ? err.message : 'Could not add walk-in guest');
    } finally {
      setWalkInBusy(false);
    }
  }

  async function handleSaveCheckIn() {
    if (!activeEvent || !selectedGuest) return;
    setSaving(true);
    setSaveError(null);

    const activeUpload = uploads[selectedGuest.id];
    const photoPending = Boolean(
      (stagedPhoto && activeUpload?.status !== 'uploaded') || activeUpload?.status === 'uploading'
    );

    try {
      const res = await apiFetch<CheckInResponse>(
        `/api/events/${activeEvent.id}/attendance/check-in`,
        {
          method: 'POST',
          body: JSON.stringify({
            guestId: selectedGuest.id,
            arrivedPax,
            angpaoType,
            photoPending,
            allowExceedTotalPax: allowExceedPax,
          }),
        }
      );
      setGuests((prev) => prev.map((g) => (g.id === res.guest.id ? res.guest : g)));
      setSelectedGuest(res.guest);
      setQueueCounter(res.eventQueueCounter);
      setConfirmed(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSaveError(`${err.message} Enable "Confirm extra pax" to proceed.`);
      } else {
        setSaveError(err instanceof Error ? err.message : 'Check-in failed. Please retry.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleNextGuest() {
    setConfirmed(null);
    setSelectedGuest(null);
    setStagedPhoto(null);
    setSearch('');
    setSaveError(null);
    setQrNotice(null);
    setAllowExceedPax(false);
    setAngpaoType('angpao');
  }

  const pendingGuests = useMemo(
    () => guests.filter((g) => g.checkedInAt === null || g.arrivedPax < g.totalPax),
    [guests]
  );

  const matchingGuests = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pendingGuests.slice(0, 6);
    return pendingGuests
      .filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          (g.phoneNumber ?? '').toLowerCase().includes(q) ||
          g.tag.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [pendingGuests, search]);

  const currentGuestUpload = selectedGuest ? uploads[selectedGuest.id] : undefined;
  const activeUploadList = Object.values(uploads).filter((u) => u.status === 'uploading');
  const failedMemoryUploads = Object.values(uploads).filter((u) => u.status === 'failed');
  const serverFailedGuests = guests.filter(
    (g) => g.photoStatus === 'failed' && !uploads[g.id]
  );

  const previewQueueNumber =
    selectedGuest?.queueNumber !== null && selectedGuest?.queueNumber !== undefined
      ? formatQueueNumber(selectedGuest.queueNumber)
      : formatQueueNumber(queueCounter + 1);

  const exceedsTotal = selectedGuest !== null && arrivedPax > selectedGuest.totalPax;

  return (
    <FieldLayout showEventBar maxWidthClass="max-w-xl">
      <div className="space-y-4">
        <section className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-headline font-bold text-xl text-inverse-surface leading-tight">
              Attendance
            </h1>
            {activeEvent && (
              <p className="text-xs font-medium text-on-surface-variant mt-0.5 uppercase tracking-wide">
                {activeEvent.name}
              </p>
            )}
          </div>
          {activeUploadList.length > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-status-warning-bg text-status-warning text-xs font-semibold shrink-0 tabular-nums">
              <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
                cloud_upload
              </span>
              <span>Uploading {activeUploadList.length}</span>
            </div>
          ) : failedMemoryUploads.length + serverFailedGuests.length > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-status-danger-bg text-status-danger text-xs font-semibold shrink-0 tabular-nums">
              <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
                cloud_off
              </span>
              <span>{failedMemoryUploads.length + serverFailedGuests.length} Retry</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-status-seated-bg text-status-seated text-xs font-semibold shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
                cloud_done
              </span>
              <span>Ready</span>
            </div>
          )}
        </section>

        {(failedMemoryUploads.length > 0 || serverFailedGuests.length > 0) && (
          <section
            aria-label="Failed photo uploads"
            className="rounded-xl border border-status-danger/30 bg-status-danger-bg p-3.5 space-y-2"
          >
            <p className="text-xs font-semibold text-status-danger">
              Photo upload failed. Attendance records are already saved.
            </p>
            {failedMemoryUploads.map((item) => (
              <div
                key={item.guestId}
                className="flex items-center justify-between gap-2 bg-surface-container-lowest rounded-lg px-3 py-2 border border-status-danger/20"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-inverse-surface truncate">
                    {item.guestName}
                  </p>
                  <p className="text-[11px] text-status-danger truncate">{item.error}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => retryPhotoUpload(item.guestId)}
                    className="min-h-[36px] px-3 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissUpload(item.guestId)}
                    className="min-h-[36px] px-2 text-xs font-medium text-on-surface-variant underline"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
            {serverFailedGuests.map((guest) => (
              <div
                key={guest.id}
                className="flex items-center justify-between gap-2 bg-surface-container-lowest rounded-lg px-3 py-2 border border-status-danger/20"
              >
                <span className="text-xs font-semibold text-inverse-surface truncate">
                  {guest.name}
                </span>
                <button
                  type="button"
                  onClick={() => setCameraTarget(guest)}
                  className="min-h-[36px] px-3 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold shrink-0"
                >
                  Retake Photo
                </button>
              </div>
            ))}
          </section>
        )}

        {eventsLoading && <LoadingBlock label="Checking today's events..." />}
        {!eventsLoading && eventsError && <ErrorBlock message={eventsError} onRetry={refreshEvents} />}
        {!eventsLoading && !eventsError && !activeEvent && (
          <EmptyBlock
            icon="how_to_reg"
            title="No active event today"
            description="Attendance check-in is available once you are assigned to an event happening today."
          />
        )}

        {!eventsLoading && !eventsError && activeEvent && loading && (
          <LoadingBlock label="Loading event guests..." />
        )}
        {!eventsLoading && !eventsError && activeEvent && !loading && error && (
          <ErrorBlock message={error} onRetry={() => loadGuests(activeEvent.id)} />
        )}

        {!eventsLoading && !eventsError && activeEvent && !loading && !error && confirmed && (
          <section
            ref={confirmCardRef}
            className="rounded-2xl bg-surface-container-lowest border border-status-seated/40 p-6 text-center space-y-4 shadow-sm"
          >
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-status-seated-bg text-status-seated mx-auto">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl">
                check_circle
              </span>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-on-surface-variant">
                {confirmed.isRepeatCheckIn ? 'Arrival Updated' : 'Check-In Saved'}
              </p>
              <p
                data-gsap="queue-number"
                className="font-headline font-extrabold text-5xl text-inverse-surface tracking-tight tabular-nums mt-1"
              >
                {formatQueueNumber(confirmed.queueNumber)}
              </p>
              <p className="font-headline font-bold text-lg text-inverse-surface mt-2">
                {confirmed.guest.name}
              </p>
              <p className="text-xs text-on-surface-variant mt-1 tabular-nums">
                {confirmed.guest.arrivedPax} / {confirmed.guest.totalPax} pax ·{' '}
                {confirmed.guest.angpaoType ? ANGPAO_LABELS[confirmed.guest.angpaoType] : 'No Angpao'}
                {confirmed.guest.tableLabel ? ` · ${confirmed.guest.tableLabel}` : ''}
              </p>
            </div>

            {uploads[confirmed.guest.id] && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-surface-container-high text-on-surface-variant">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                  {uploads[confirmed.guest.id].status === 'uploaded'
                    ? 'cloud_done'
                    : uploads[confirmed.guest.id].status === 'failed'
                      ? 'cloud_off'
                      : 'cloud_upload'}
                </span>
                <span>
                  {uploads[confirmed.guest.id].status === 'uploaded'
                    ? 'Photo uploaded'
                    : uploads[confirmed.guest.id].status === 'failed'
                      ? 'Photo failed (retry from banner)'
                      : 'Photo uploading in background...'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleNextGuest}
              className="w-full min-h-[48px] rounded-xl bg-inverse-surface text-inverse-primary font-headline font-bold text-sm hover:bg-on-surface transition-colors"
            >
              Next Guest
            </button>
          </section>
        )}

        {!eventsLoading && !eventsError && activeEvent && !loading && !error && !confirmed && (
          <>
            {/* Step 1: Non-blocking Guest Photo */}
            <section className="bg-surface-container-lowest rounded-xl border border-sand p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wider uppercase text-secondary">
                  Step 1: Guest Photo
                </span>
                <span className="text-xs text-on-surface-variant">Non-blocking</span>
              </div>

              {photoError && (
                <p className="text-xs text-status-danger font-medium">{photoError}</p>
              )}

              {stagedPhoto ? (
                <div className="flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container-high border border-sand shrink-0">
                    <img
                      src={stagedPhoto.previewUrl}
                      alt="Captured guest preview"
                      width={64}
                      height={64}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    {currentGuestUpload?.status === 'uploading' && (
                      <StatusBadge label="Uploading in background..." tone="warning" />
                    )}
                    {currentGuestUpload?.status === 'uploaded' && (
                      <StatusBadge label="Photo uploaded" tone="seated" />
                    )}
                    {currentGuestUpload?.status === 'failed' && (
                      <StatusBadge label="Upload failed" tone="danger" />
                    )}
                    {!currentGuestUpload && (
                      <StatusBadge label="Ready (select guest to upload)" tone="champagne" />
                    )}
                    <p className="text-[11px] text-on-surface-variant tabular-nums">
                      Compressed: {formatBytes(stagedPhoto.sizeBytes)} ({stagedPhoto.width}x
                      {stagedPhoto.height})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCameraTarget('current')}
                    className="min-h-[44px] px-3 rounded-xl border border-sand bg-surface-container-low text-xs font-semibold text-inverse-surface hover:border-inverse-surface shrink-0"
                  >
                    Retake
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCameraTarget('current')}
                  className="w-full min-h-[48px] px-4 rounded-xl border border-dashed border-secondary/60 bg-surface-container-low text-inverse-surface text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-surface-container transition-colors"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-secondary">
                    photo_camera
                  </span>
                  <span>Take Guest Photo</span>
                </button>
              )}
            </section>

            {/* Step 2: Identify Guest */}
            <section className="bg-surface-container-lowest rounded-xl border border-sand p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wider uppercase text-secondary">
                  Step 2: Identify Guest
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setWalkInError(null);
                    setWalkInOpen(true);
                  }}
                  className="min-h-[44px] px-3 rounded-lg border border-secondary/50 bg-surface-container-low text-inverse-surface text-xs font-semibold hover:bg-secondary-container/40 transition-colors"
                >
                  + Add Walk-In
                </button>
              </div>

              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="w-full min-h-[48px] rounded-xl bg-inverse-surface text-inverse-primary font-headline font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-on-surface transition-colors"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  qr_code_scanner
                </span>
                <span>Scan QR Code</span>
              </button>

              {qrNotice && (
                <p
                  role="status"
                  className="text-xs font-medium px-3 py-2 rounded-lg bg-surface-container-low border border-sand text-on-surface"
                >
                  {qrNotice}
                </p>
              )}

              <div className="relative">
                <label htmlFor="attendance-guest-search" className="sr-only">
                  Search guest name or phone
                </label>
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px] pointer-events-none"
                >
                  search
                </span>
                <input
                  id="attendance-guest-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search guest name or phone..."
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-surface-container-low border border-sand text-sm text-inverse-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-secondary"
                />
              </div>

              {selectedGuest && (
                <div className="rounded-xl bg-surface-container-low border-2 border-secondary/60 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-headline font-bold text-base text-inverse-surface truncate">
                        {selectedGuest.name}
                      </span>
                      <StatusBadge label={selectedGuest.tag} tone={guestTagTone(selectedGuest.tag)} />
                      {selectedGuest.queueNumber !== null && (
                        <StatusBadge
                          label={`Checked in ${formatQueueNumber(selectedGuest.queueNumber)}`}
                          tone="warning"
                        />
                      )}
                    </div>
                    <p className="text-xs text-on-surface-variant mt-0.5 tabular-nums">
                      {selectedGuest.totalPax} pax expected
                      {selectedGuest.tableLabel ? ` · ${selectedGuest.tableLabel}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedGuest(null)}
                    className="min-h-[36px] px-2.5 text-xs font-semibold text-secondary underline shrink-0"
                  >
                    Change
                  </button>
                </div>
              )}

              {!selectedGuest && (
                <div className="max-h-56 overflow-y-auto divide-y divide-sand/60 border border-sand rounded-xl">
                  {matchingGuests.length === 0 ? (
                    <p className="px-3 py-4 text-xs text-center text-on-surface-variant">
                      {!search.trim() && guests.length > 0 && pendingGuests.length === 0
                        ? 'All expected guests have checked in. Use + Add Walk-In for additional arrivals.'
                        : 'No matching pending guests found. Use + Add Walk-In to create a new record.'}
                    </p>
                  ) : (
                    matchingGuests.map((guest) => (
                      <button
                        key={guest.id}
                        type="button"
                        onClick={() => selectGuest(guest)}
                        className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-surface-container-lowest hover:bg-surface-container-low transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-inverse-surface truncate">
                            {guest.name}
                          </p>
                          <p className="text-xs text-on-surface-variant tabular-nums">
                            {guest.tag} · {guest.totalPax} pax
                            {guest.tableLabel ? ` · ${guest.tableLabel}` : ''}
                          </p>
                        </div>
                        {guest.checkedInAt !== null && guest.arrivedPax < guest.totalPax ? (
                          <span className="text-xs font-bold text-status-warning tabular-nums shrink-0">
                            Partial {guest.arrivedPax}/{guest.totalPax} · {formatQueueNumber(guest.queueNumber)}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-secondary shrink-0">Select</span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </section>

            {/* Step 3: Arrival & Gift Type */}
            <section className="bg-surface-container-lowest rounded-xl border border-sand p-4 space-y-4">
              <span className="block text-xs font-semibold tracking-wider uppercase text-secondary">
                Step 3: Arrival &amp; Gift Type
              </span>

              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-surface-container-low border border-sand/70">
                <div>
                  <p className="text-sm font-semibold text-inverse-surface">Arrived Pax</p>
                  <p className="text-xs text-on-surface-variant tabular-nums">
                    Expected: {selectedGuest ? `${selectedGuest.totalPax} pax` : 'Select guest'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease arrived pax"
                    onClick={() => setArrivedPax((p) => Math.max(1, p - 1))}
                    className="w-11 h-11 rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface inline-flex items-center justify-center hover:border-inverse-surface"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                      remove
                    </span>
                  </button>
                  <div className="min-w-[68px] text-center tabular-nums">
                    <span className="font-headline font-bold text-lg text-inverse-surface">
                      {arrivedPax}
                    </span>
                    {selectedGuest && (
                      <span className="text-xs text-on-surface-variant">
                        {' '}
                        / {selectedGuest.totalPax}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Increase arrived pax"
                    onClick={() => setArrivedPax((p) => Math.min(100, p + 1))}
                    className="w-11 h-11 rounded-xl border border-sand bg-surface-container-lowest text-inverse-surface inline-flex items-center justify-center hover:border-inverse-surface"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                      add
                    </span>
                  </button>
                </div>
              </div>

              {exceedsTotal && (
                <label className="flex items-start gap-2.5 rounded-xl bg-status-warning-bg border border-status-warning/40 p-3 text-xs text-status-warning">
                  <input
                    type="checkbox"
                    checked={allowExceedPax}
                    onChange={(e) => setAllowExceedPax(e.target.checked)}
                    className="mt-0.5 rounded border-status-warning text-inverse-surface focus:ring-secondary"
                  />
                  <span>
                    Arrived count ({arrivedPax}) exceeds expected total ({selectedGuest?.totalPax} pax).
                    Confirm extra pax to save.
                  </span>
                </label>
              )}

              <div>
                <p className="text-xs font-medium text-on-surface-variant mb-2">Gift Type</p>
                <div role="radiogroup" aria-label="Gift type" className="grid grid-cols-3 gap-2">
                  {ANGPAO_TYPES.map((type) => {
                    const active = angpaoType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setAngpaoType(type)}
                        className={`min-h-[44px] px-2.5 py-2 rounded-full text-xs sm:text-sm transition-colors ${
                          active
                            ? 'bg-inverse-surface text-inverse-primary font-semibold'
                            : 'bg-surface-container-low border border-sand text-on-surface font-medium hover:border-secondary'
                        }`}
                      >
                        {ANGPAO_LABELS[type]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Step 4: Queue Number & Save CTA */}
            <section className="bg-surface-container-lowest rounded-xl border border-sand p-4 space-y-3">
              {saveError && (
                <div
                  role="alert"
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium bg-status-danger-bg border border-status-danger/30 text-status-danger"
                >
                  {saveError}
                </div>
              )}

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-sand/70">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    Queue Number
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    {selectedGuest?.queueNumber !== null && selectedGuest?.queueNumber !== undefined
                      ? 'Original number preserved'
                      : 'Next available (atomic on save)'}
                  </p>
                </div>
                <span className="font-headline font-extrabold text-3xl tracking-tight tabular-nums text-inverse-surface">
                  {previewQueueNumber}
                </span>
              </div>

              <button
                type="button"
                disabled={!selectedGuest || saving || (exceedsTotal && !allowExceedPax)}
                onClick={handleSaveCheckIn}
                className="w-full min-h-[52px] rounded-xl bg-inverse-surface text-inverse-primary font-headline font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-50 hover:bg-on-surface transition-colors"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  how_to_reg
                </span>
                <span>{saving ? 'Saving Check-In...' : 'Save Check-In'}</span>
              </button>
            </section>
          </>
        )}
      </div>

      <CameraCaptureModal
        open={cameraTarget !== null}
        title={
          cameraTarget && cameraTarget !== 'current'
            ? `Retake Photo: ${cameraTarget.name}`
            : 'Take Guest Photo'
        }
        onClose={() => setCameraTarget(null)}
        onCapture={handleCameraCapture}
      />

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onScan={handleQrScan}
      />

      <Modal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="Add Walk-In Guest"
        subtitle="Creates a guest record with a unique QR code for immediate check-in."
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleWalkInSubmit} className="space-y-4">
          {walkInError && (
            <div
              role="alert"
              className="rounded-lg px-3 py-2 text-xs font-medium bg-status-danger-bg border border-status-danger/30 text-status-danger"
            >
              {walkInError}
            </div>
          )}

          <div>
            <label htmlFor="walkin-name" className="block text-xs font-semibold text-inverse-surface mb-1">
              Guest Name
            </label>
            <input
              id="walkin-name"
              type="text"
              required
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              placeholder="e.g., Hendra Wijaya"
              className="w-full min-h-[44px] px-3 rounded-lg bg-surface-container-lowest border border-sand text-sm text-inverse-surface focus:outline-none focus:ring-2 focus:ring-secondary"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="walkin-pax" className="block text-xs font-semibold text-inverse-surface mb-1">
                Total Pax
              </label>
              <input
                id="walkin-pax"
                type="number"
                min={1}
                max={100}
                required
                value={walkInPax}
                onChange={(e) => setWalkInPax(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[44px] px-3 rounded-lg bg-surface-container-lowest border border-sand text-sm text-inverse-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-secondary"
              />
            </div>

            <div>
              <label htmlFor="walkin-tag" className="block text-xs font-semibold text-inverse-surface mb-1">
                Tag
              </label>
              <select
                id="walkin-tag"
                value={walkInTag}
                onChange={(e) => setWalkInTag(e.target.value as GuestTag)}
                className="w-full min-h-[44px] px-3 rounded-lg bg-surface-container-lowest border border-sand text-sm text-inverse-surface focus:outline-none focus:ring-2 focus:ring-secondary"
              >
                {GUEST_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="walkin-phone" className="block text-xs font-semibold text-inverse-surface mb-1">
              Phone Number (optional)
            </label>
            <input
              id="walkin-phone"
              type="tel"
              value={walkInPhone}
              onChange={(e) => setWalkInPhone(e.target.value)}
              placeholder="08..."
              className="w-full min-h-[44px] px-3 rounded-lg bg-surface-container-lowest border border-sand text-sm text-inverse-surface focus:outline-none focus:ring-2 focus:ring-secondary"
            />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWalkInOpen(false)}
              className="flex-1 min-h-[44px] rounded-lg border border-sand bg-surface-container-lowest text-sm font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={walkInBusy || !walkInName.trim()}
              className="flex-1 min-h-[44px] rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold disabled:opacity-50"
            >
              {walkInBusy ? 'Adding...' : 'Add & Select'}
            </button>
          </div>
        </form>
      </Modal>
    </FieldLayout>
  );
}
