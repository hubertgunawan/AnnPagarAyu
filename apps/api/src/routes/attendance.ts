import {
  checkInGuestSchema,
  moveGuestSchema,
  seatGuestSchema,
  updatePhotoStatusSchema,
} from '@ann/shared';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { events, guests, layoutElements, layouts, seatAssignments } from '../db/schema.js';
import { enrichEventGuests } from '../lib/guestEnrichment.js';
import { extractUploadFilename, HttpError, parseUuidParam } from '../lib/http.js';
import { storage } from '../lib/storage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { saveUploadedImage, singleImageUpload } from '../middleware/upload.js';

export const eventAttendanceRouter = Router({ mergeParams: true });
export const guestOpsRouter = Router();

eventAttendanceRouter.use(requireAuth);
guestOpsRouter.use(requireAuth);

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

// POST /api/events/:eventId/attendance/check-in — Atomic queue numbering + non-blocking photo status
eventAttendanceRouter.post('/check-in', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = checkInGuestSchema.parse(req.body);
  const userId = req.user!.sub;

  const result = await db.transaction(async (tx) => {
    const [event] = await tx
      .select({
        id: events.id,
        queueCounter: events.queueCounter,
        status: events.status,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .for('update');

    if (!event) {
      throw new HttpError(404, 'Event not found');
    }

    const [guest] = await tx
      .select()
      .from(guests)
      .where(
        input.guestId
          ? and(eq(guests.id, input.guestId), eq(guests.eventId, eventId))
          : and(eq(guests.qrCode, input.qrCode!), eq(guests.eventId, eventId))
      )
      .limit(1);

    if (!guest) {
      throw new HttpError(404, 'Guest not found for this event');
    }

    if (input.arrivedPax > guest.totalPax && !input.allowExceedTotalPax) {
      throw new HttpError(
        409,
        `Arrived pax (${input.arrivedPax}) exceeds expected total pax (${guest.totalPax})`,
        {
          totalPax: guest.totalPax,
          arrivedPax: input.arrivedPax,
          exceedsTotalPax: true,
        }
      );
    }

    const now = new Date();
    const isRepeatCheckIn = guest.queueNumber !== null;
    let queueNumber: number;
    let eventQueueCounter = event.queueCounter;

    if (!isRepeatCheckIn) {
      queueNumber = event.queueCounter + 1;
      eventQueueCounter = queueNumber;
      await tx
        .update(events)
        .set({ queueCounter: eventQueueCounter, updatedAt: now })
        .where(eq(events.id, eventId));
    } else {
      queueNumber = guest.queueNumber!;
    }

    // Do not downgrade an already uploaded photo if the background upload beat this request.
    let nextPhotoStatus = guest.photoStatus;
    if (input.photoPending && guest.photoStatus !== 'uploaded') {
      nextPhotoStatus = 'pending';
    }

    const [updated] = await tx
      .update(guests)
      .set({
        queueNumber,
        arrivedPax: input.arrivedPax,
        angpaoType: input.angpaoType,
        photoStatus: nextPhotoStatus,
        checkedInAt: guest.checkedInAt ?? now,
        checkedInBy: userId,
        updatedAt: now,
      })
      .where(eq(guests.id, guest.id))
      .returning();

    return { updated, queueNumber, isRepeatCheckIn, eventQueueCounter };
  });

  const [enriched] = await enrichEventGuests(eventId, [result.updated]);
  res.json({
    guest: enriched,
    queueNumber: result.queueNumber,
    isRepeatCheckIn: result.isRepeatCheckIn,
    eventQueueCounter: result.eventQueueCounter,
  });
});

// POST /api/guests/:id/photo — Upload compressed attendance photo asynchronously
guestOpsRouter.post('/:id/photo', singleImageUpload('photo'), async (req, res) => {
  const guestId = parseUuidParam(req.params.id, 'guest ID');
  if (!req.file) {
    throw new HttpError(400, 'Photo file is required');
  }

  const [existing] = await db.select().from(guests).where(eq(guests.id, guestId)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Guest not found');
  }

  const saved = await saveUploadedImage('attendance', req.file);
  const [updated] = await db
    .update(guests)
    .set({
      photoUrl: saved.url,
      photoStatus: 'uploaded',
      updatedAt: new Date(),
    })
    .where(eq(guests.id, guestId))
    .returning();

  const oldFilename = extractUploadFilename(existing.photoUrl, 'attendance');
  if (oldFilename && oldFilename !== saved.filename) {
    storage.delete('attendance', oldFilename).catch(() => {});
  }

  const [enriched] = await enrichEventGuests(updated.eventId, [updated]);
  res.json({ guest: enriched });
});

// PATCH /api/guests/:id/photo-status — Mark pending/failed/none without losing check-in data
guestOpsRouter.patch('/:id/photo-status', async (req, res) => {
  const guestId = parseUuidParam(req.params.id, 'guest ID');
  const input = updatePhotoStatusSchema.parse(req.body);

  const [existing] = await db.select().from(guests).where(eq(guests.id, guestId)).limit(1);
  if (!existing) {
    throw new HttpError(404, 'Guest not found');
  }

  if (input.photoStatus === 'uploaded' && !existing.photoUrl) {
    throw new HttpError(400, 'Cannot mark photo uploaded without an uploaded file');
  }

  const [updated] = await db
    .update(guests)
    .set({
      photoStatus: input.photoStatus,
      updatedAt: new Date(),
    })
    .where(eq(guests.id, guestId))
    .returning();

  const [enriched] = await enrichEventGuests(updated.eventId, [updated]);
  res.json({ guest: enriched });
});

// POST /api/guests/:id/seat — Seat guest (keeping partial arrival chairs reserved)
guestOpsRouter.post('/:id/seat', async (req, res) => {
  const guestId = parseUuidParam(req.params.id, 'guest ID');
  const input = seatGuestSchema.parse(req.body ?? {});
  const userId = req.user!.sub;
  const userRole = req.user!.role;

  const updated = await db.transaction(async (tx) => {
    const [guest] = await tx.select().from(guests).where(eq(guests.id, guestId)).limit(1);
    if (!guest) {
      throw new HttpError(404, 'Guest not found');
    }

    const existingAssignments = await tx
      .select({ chairElementId: seatAssignments.chairElementId })
      .from(seatAssignments)
      .where(and(eq(seatAssignments.eventId, guest.eventId), eq(seatAssignments.guestId, guest.id)));
    const existingChairIds = existingAssignments.map((row) => row.chairElementId);

    const hasIncomingChairs = input.chairElementIds !== undefined && input.chairElementIds.length > 0;
    if (hasIncomingChairs) {
      const uniqueChairIds = Array.from(new Set(input.chairElementIds!));
      const changingExistingSeats =
        existingChairIds.length > 0 && !setsEqual(existingChairIds, uniqueChairIds);

      if (changingExistingSeats && userRole === 'bridesmaid') {
        throw new HttpError(403, 'Only leaders and admins can move a guest to different seats');
      }

      if (existingChairIds.length === 0 || changingExistingSeats) {
        const [layout] = await tx
          .select({ id: layouts.id })
          .from(layouts)
          .where(eq(layouts.eventId, guest.eventId))
          .limit(1);

        if (!layout) {
          throw new HttpError(404, 'No layout exists for this event yet');
        }

        const lockedChairs = await tx
          .select({
            id: layoutElements.id,
            layoutId: layoutElements.layoutId,
            type: layoutElements.type,
          })
          .from(layoutElements)
          .where(inArray(layoutElements.id, uniqueChairIds))
          .for('update');

        if (lockedChairs.length !== uniqueChairIds.length) {
          throw new HttpError(404, 'One or more selected chairs do not exist');
        }
        if (lockedChairs.some((c) => c.layoutId !== layout.id || c.type !== 'chair')) {
          throw new HttpError(400, 'Selected elements must be valid chairs in this event layout');
        }

        if (uniqueChairIds.length < guest.totalPax) {
          throw new HttpError(
            409,
            `Select at least ${guest.totalPax} chair(s) for ${guest.name} (${uniqueChairIds.length} selected)`,
            { requiredPax: guest.totalPax, selectedChairs: uniqueChairIds.length }
          );
        }

        const occupied = await tx
          .select({
            chairElementId: seatAssignments.chairElementId,
            guestName: guests.name,
          })
          .from(seatAssignments)
          .innerJoin(guests, eq(seatAssignments.guestId, guests.id))
          .where(
            and(
              inArray(seatAssignments.chairElementId, uniqueChairIds),
              ne(seatAssignments.guestId, guest.id)
            )
          );

        if (occupied.length > 0) {
          throw new HttpError(
            409,
            `One or more selected chairs are already assigned to ${occupied[0].guestName}`
          );
        }

        await tx
          .delete(seatAssignments)
          .where(
            and(eq(seatAssignments.eventId, guest.eventId), eq(seatAssignments.guestId, guest.id))
          );

        const now = new Date();
        await tx.insert(seatAssignments).values(
          uniqueChairIds.map((chairElementId) => ({
            eventId: guest.eventId,
            guestId: guest.id,
            chairElementId,
            assignedAt: now,
            assignedBy: userId,
          }))
        );
      }
    } else if (existingChairIds.length === 0) {
      throw new HttpError(409, 'Select chairs for this guest before seating', {
        requiresChairSelection: true,
        requiredPax: guest.totalPax,
      });
    }

    const now = new Date();
    const [saved] = await tx
      .update(guests)
      .set({
        seatedBy: userId,
        seatedAt: now,
        updatedAt: now,
      })
      .where(eq(guests.id, guest.id))
      .returning();

    return saved;
  });

  const [enriched] = await enrichEventGuests(updated.eventId, [updated]);
  res.json({ guest: enriched });
});

// POST /api/guests/:id/move — Atomic table/chair move (leader & admin only)
guestOpsRouter.post('/:id/move', requireRole('admin', 'leader'), async (req, res) => {
  const guestId = parseUuidParam(req.params.id, 'guest ID');
  const input = moveGuestSchema.parse(req.body);
  const uniqueChairIds = Array.from(new Set(input.chairElementIds));
  const userId = req.user!.sub;

  const updated = await db.transaction(async (tx) => {
    const [guest] = await tx.select().from(guests).where(eq(guests.id, guestId)).limit(1);
    if (!guest) {
      throw new HttpError(404, 'Guest not found');
    }

    const [layout] = await tx
      .select({ id: layouts.id })
      .from(layouts)
      .where(eq(layouts.eventId, guest.eventId))
      .limit(1);

    if (!layout) {
      throw new HttpError(404, 'No layout exists for this event yet');
    }

    const lockedChairs = await tx
      .select({
        id: layoutElements.id,
        layoutId: layoutElements.layoutId,
        type: layoutElements.type,
      })
      .from(layoutElements)
      .where(inArray(layoutElements.id, uniqueChairIds))
      .for('update');

    if (lockedChairs.length !== uniqueChairIds.length) {
      throw new HttpError(404, 'One or more target chairs do not exist');
    }
    if (lockedChairs.some((c) => c.layoutId !== layout.id || c.type !== 'chair')) {
      throw new HttpError(400, 'Selected elements must be valid chairs in this event layout');
    }

    if (uniqueChairIds.length < guest.totalPax) {
      throw new HttpError(
        409,
        `Target table selection needs at least ${guest.totalPax} empty chair(s) (${uniqueChairIds.length} selected)`,
        { requiredPax: guest.totalPax, selectedChairs: uniqueChairIds.length }
      );
    }

    const occupied = await tx
      .select({
        chairElementId: seatAssignments.chairElementId,
        guestName: guests.name,
      })
      .from(seatAssignments)
      .innerJoin(guests, eq(seatAssignments.guestId, guests.id))
      .where(
        and(
          inArray(seatAssignments.chairElementId, uniqueChairIds),
          ne(seatAssignments.guestId, guest.id)
        )
      );

    if (occupied.length > 0) {
      throw new HttpError(
        409,
        `One or more target chairs are already assigned to ${occupied[0].guestName}`
      );
    }

    await tx
      .delete(seatAssignments)
      .where(and(eq(seatAssignments.eventId, guest.eventId), eq(seatAssignments.guestId, guest.id)));

    const now = new Date();
    await tx.insert(seatAssignments).values(
      uniqueChairIds.map((chairElementId) => ({
        eventId: guest.eventId,
        guestId: guest.id,
        chairElementId,
        assignedAt: now,
        assignedBy: userId,
      }))
    );

    if (guest.seatedAt !== null) {
      const [saved] = await tx
        .update(guests)
        .set({
          seatedBy: userId,
          seatedAt: now,
          updatedAt: now,
        })
        .where(eq(guests.id, guest.id))
        .returning();
      return saved;
    }

    return guest;
  });

  const [enriched] = await enrichEventGuests(updated.eventId, [updated]);
  res.json({ guest: enriched });
});
