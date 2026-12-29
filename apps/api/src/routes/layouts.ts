import crypto from 'node:crypto';
import {
  initLayoutSchema,
  LAYOUT_CANVAS_SIZE,
  preAssignGuestSchema,
  saveLayoutSchema,
} from '@ann/shared';
import { and, asc, desc, eq, inArray, isNotNull, ne, notInArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { events, guests, layoutElements, layouts, restaurants, seatAssignments } from '../db/schema.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const eventLayoutRouter = Router({ mergeParams: true });

eventLayoutRouter.use(requireAuth);

function normalizeRotation(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

async function getEventWithRestaurant(eventId: string) {
  const [event] = await db
    .select({
      id: events.id,
      name: events.name,
      type: events.type,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      eventAt: events.eventAt,
      status: events.status,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(events.id, eventId))
    .limit(1);

  if (!event) {
    throw new HttpError(404, 'Event not found');
  }
  return event;
}

async function findPreloadCandidate(eventId: string, restaurantId: string) {
  const [candidate] = await db
    .select({
      layoutId: layouts.id,
      eventId: events.id,
      eventName: events.name,
      eventAt: events.eventAt,
      updatedAt: layouts.updatedAt,
      elementCount: sql<number>`(select count(*) from layout_elements le where le.layout_id = ${layouts.id})`.mapWith(
        Number
      ),
    })
    .from(layouts)
    .innerJoin(events, eq(layouts.eventId, events.id))
    .where(and(eq(events.restaurantId, restaurantId), ne(events.id, eventId)))
    .orderBy(desc(events.eventAt), desc(layouts.updatedAt))
    .limit(1);

  if (!candidate) return null;
  return {
    layoutId: candidate.layoutId,
    eventId: candidate.eventId,
    eventName: candidate.eventName,
    eventAt: candidate.eventAt,
    updatedAt: candidate.updatedAt,
    elementCount: Number(candidate.elementCount),
  };
}

async function loadLayoutPayload(eventId: string) {
  const event = await getEventWithRestaurant(eventId);
  const [[layout], preloadCandidate, rawSeatAssignments, eventGuests] = await Promise.all([
    db.select().from(layouts).where(eq(layouts.eventId, eventId)).limit(1),
    findPreloadCandidate(eventId, event.restaurantId),
    db
      .select({
        id: seatAssignments.id,
        eventId: seatAssignments.eventId,
        guestId: seatAssignments.guestId,
        chairElementId: seatAssignments.chairElementId,
        assignedAt: seatAssignments.assignedAt,
        assignedBy: seatAssignments.assignedBy,
        guestName: guests.name,
        totalPax: guests.totalPax,
        arrivedPax: guests.arrivedPax,
        tag: guests.tag,
        checkedInAt: guests.checkedInAt,
        seatedAt: guests.seatedAt,
      })
      .from(seatAssignments)
      .innerJoin(guests, eq(seatAssignments.guestId, guests.id))
      .where(eq(seatAssignments.eventId, eventId)),
    db.select().from(guests).where(eq(guests.eventId, eventId)).orderBy(asc(guests.name)),
  ]);

  const elements = layout
    ? await db
        .select()
        .from(layoutElements)
        .where(eq(layoutElements.layoutId, layout.id))
        .orderBy(
          sql`${layoutElements.parentTableId} is not null`,
          asc(layoutElements.chairNumber),
          asc(layoutElements.label)
        )
    : [];

  const elementMap = new Map(elements.map((el) => [el.id, el]));
  const guestSeatsMap = new Map<string, string[]>();
  const guestTableLabelsMap = new Map<string, Set<string>>();

  for (const sa of rawSeatAssignments) {
    const existing = guestSeatsMap.get(sa.guestId) ?? [];
    existing.push(sa.chairElementId);
    guestSeatsMap.set(sa.guestId, existing);

    const chair = elementMap.get(sa.chairElementId);
    const label = chair?.parentTableId
      ? (elementMap.get(chair.parentTableId)?.label ?? 'Table')
      : 'Standalone';
    const labels = guestTableLabelsMap.get(sa.guestId) ?? new Set<string>();
    labels.add(label);
    guestTableLabelsMap.set(sa.guestId, labels);
  }

  const enrichedGuests = eventGuests.map((guest) => {
    const labels = Array.from(guestTableLabelsMap.get(guest.id) ?? []).sort((a, b) =>
      a.localeCompare(b)
    );
    return {
      id: guest.id,
      name: guest.name,
      totalPax: guest.totalPax,
      arrivedPax: guest.arrivedPax,
      phoneNumber: guest.phoneNumber,
      tag: guest.tag,
      checkedInAt: guest.checkedInAt,
      seatedAt: guest.seatedAt,
      chairElementIds: guestSeatsMap.get(guest.id) ?? [],
      tableLabel: labels.length > 0 ? labels.join(', ') : null,
    };
  });

  return {
    event,
    layout: layout ?? null,
    preloadCandidate,
    elements,
    seatAssignments: rawSeatAssignments,
    guests: enrichedGuests,
  };
}

// GET /api/events/:eventId/layout — All authenticated roles (admin editor + field map view)
eventLayoutRouter.get('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  res.json(await loadLayoutPayload(eventId));
});

// POST /api/events/:eventId/layout/init — Create blank layout or deep-copy most recent restaurant layout
eventLayoutRouter.post('/init', requireRole('admin', 'leader'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = initLayoutSchema.parse(req.body ?? {});
  const userId = req.user!.sub;

  const { replaced, preloaded } = await db.transaction(async (tx) => {
    const [event] = await tx
      .select({ id: events.id, restaurantId: events.restaurantId })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event) {
      throw new HttpError(404, 'Event not found');
    }

    const [existingLayout] = await tx
      .select()
      .from(layouts)
      .where(eq(layouts.eventId, eventId))
      .limit(1);

    if (existingLayout && !input.replace) {
      throw new HttpError(409, 'Layout already exists for this event');
    }

    let sourceLayoutId: string | null = null;
    if (input.preload) {
      const [candidate] = await tx
        .select({ id: layouts.id })
        .from(layouts)
        .innerJoin(events, eq(layouts.eventId, events.id))
        .where(and(eq(events.restaurantId, event.restaurantId), ne(events.id, eventId)))
        .orderBy(desc(events.eventAt), desc(layouts.updatedAt))
        .limit(1);
      sourceLayoutId = candidate?.id ?? null;
    }

    const now = new Date();
    let targetLayoutId: string;
    const isReplace = Boolean(existingLayout);

    if (existingLayout) {
      targetLayoutId = existingLayout.id;
      await tx
        .delete(layoutElements)
        .where(and(eq(layoutElements.layoutId, targetLayoutId), isNotNull(layoutElements.parentTableId)));
      await tx.delete(layoutElements).where(eq(layoutElements.layoutId, targetLayoutId));
      await tx
        .update(layouts)
        .set({
          sourceLayoutId,
          updatedBy: userId,
          updatedAt: now,
        })
        .where(eq(layouts.id, targetLayoutId));
    } else {
      const [created] = await tx
        .insert(layouts)
        .values({
          eventId,
          canvasWidth: LAYOUT_CANVAS_SIZE,
          canvasHeight: LAYOUT_CANVAS_SIZE,
          sourceLayoutId,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: layouts.id });
      targetLayoutId = created.id;
    }

    if (sourceLayoutId) {
      const sourceElements = await tx
        .select()
        .from(layoutElements)
        .where(eq(layoutElements.layoutId, sourceLayoutId));

      const idMap = new Map<string, string>();
      for (const el of sourceElements) {
        idMap.set(el.id, crypto.randomUUID());
      }

      const parents = sourceElements.filter((el) => el.parentTableId === null);
      const children = sourceElements.filter((el) => el.parentTableId !== null);

      if (parents.length > 0) {
        await tx.insert(layoutElements).values(
          parents.map((el) => ({
            id: idMap.get(el.id)!,
            layoutId: targetLayoutId,
            parentTableId: null,
            type: el.type,
            label: el.label,
            shape: el.shape,
            chairNumber: el.chairNumber,
            x: el.x,
            y: el.y,
            width: el.width,
            height: el.height,
            rotation: el.rotation,
            meta: el.meta,
          }))
        );
      }

      if (children.length > 0) {
        await tx.insert(layoutElements).values(
          children.map((el) => ({
            id: idMap.get(el.id)!,
            layoutId: targetLayoutId,
            parentTableId: idMap.get(el.parentTableId!) ?? null,
            type: el.type,
            label: el.label,
            shape: el.shape,
            chairNumber: el.chairNumber,
            x: el.x,
            y: el.y,
            width: el.width,
            height: el.height,
            rotation: el.rotation,
            meta: el.meta,
          }))
        );
      }
    }

    return { replaced: isReplace, preloaded: Boolean(sourceLayoutId) };
  });

  const payload = await loadLayoutPayload(eventId);
  res.status(replaced ? 200 : 201).json({ preloaded, ...payload });
});

// PUT /api/events/:eventId/layout — Atomic upsert preserving existing element IDs and seat_assignments
eventLayoutRouter.put('/', requireRole('admin', 'leader'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = saveLayoutSchema.parse(req.body);
  const userId = req.user!.sub;

  const seenIds = new Set<string>();
  const tableIds = new Set<string>();
  const tableLabels = new Set<string>();
  const chairNumbersByTable = new Map<string, Set<number>>();

  for (const el of input.elements) {
    if (seenIds.has(el.id)) {
      throw new HttpError(400, `Duplicate element ID: ${el.id}`);
    }
    seenIds.add(el.id);

    if (el.type === 'table') {
      const trimmedLabel = (el.label ?? '').trim();
      if (!trimmedLabel) {
        throw new HttpError(400, 'Every table must have a name');
      }
      const key = trimmedLabel.toLowerCase();
      if (tableLabels.has(key)) {
        throw new HttpError(400, `Table name "${trimmedLabel}" is already used in this layout`);
      }
      tableLabels.add(key);
      tableIds.add(el.id);
    }
  }

  for (const el of input.elements) {
    if (el.parentTableId !== null) {
      if (el.type !== 'chair') {
        throw new HttpError(400, 'Only chair elements can belong to a parent table');
      }
      if (!tableIds.has(el.parentTableId)) {
        throw new HttpError(400, 'Chair references a parent table that is missing from this layout');
      }
      if (el.chairNumber === null || el.chairNumber < 1) {
        throw new HttpError(400, 'Every chair belonging to a table must have a chair number');
      }
      const used = chairNumbersByTable.get(el.parentTableId) ?? new Set<number>();
      if (used.has(el.chairNumber)) {
        throw new HttpError(400, `Duplicate chair number ${el.chairNumber} on the same table`);
      }
      used.add(el.chairNumber);
      chairNumbersByTable.set(el.parentTableId, used);
    }
  }

  await db.transaction(async (tx) => {
    const [event] = await tx
      .select({ id: events.id })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event) {
      throw new HttpError(404, 'Event not found');
    }

    const now = new Date();
    let [layout] = await tx
      .select()
      .from(layouts)
      .where(eq(layouts.eventId, eventId))
      .limit(1);

    if (!layout) {
      [layout] = await tx
        .insert(layouts)
        .values({
          eventId,
          canvasWidth: LAYOUT_CANVAS_SIZE,
          canvasHeight: LAYOUT_CANVAS_SIZE,
          updatedBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    } else {
      await tx
        .update(layouts)
        .set({ updatedBy: userId, updatedAt: now })
        .where(eq(layouts.id, layout.id));
    }

    const incomingIds = input.elements.map((el) => el.id);
    if (incomingIds.length > 0) {
      const conflicts = await tx
        .select({ id: layoutElements.id })
        .from(layoutElements)
        .where(and(inArray(layoutElements.id, incomingIds), ne(layoutElements.layoutId, layout.id)));
      if (conflicts.length > 0) {
        throw new HttpError(400, 'One or more element IDs belong to another event layout');
      }
    }

    // Delete removed elements (chairs first, then parent tables / other elements).
    if (incomingIds.length > 0) {
      await tx
        .delete(layoutElements)
        .where(
          and(
            eq(layoutElements.layoutId, layout.id),
            isNotNull(layoutElements.parentTableId),
            notInArray(layoutElements.id, incomingIds)
          )
        );
      await tx
        .delete(layoutElements)
        .where(and(eq(layoutElements.layoutId, layout.id), notInArray(layoutElements.id, incomingIds)));
    } else {
      await tx
        .delete(layoutElements)
        .where(and(eq(layoutElements.layoutId, layout.id), isNotNull(layoutElements.parentTableId)));
      await tx.delete(layoutElements).where(eq(layoutElements.layoutId, layout.id));
    }

    const parents = input.elements.filter((el) => el.parentTableId === null);
    const children = input.elements.filter((el) => el.parentTableId !== null);

    // Upsert top-level elements before children referencing parent_table_id.
    for (const el of parents) {
      const values = {
        id: el.id,
        layoutId: layout.id,
        parentTableId: null,
        type: el.type,
        label: el.label ?? null,
        shape: el.shape ?? null,
        chairNumber: el.chairNumber ?? null,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        rotation: normalizeRotation(el.rotation),
        meta: el.meta ?? null,
      };
      await tx
        .insert(layoutElements)
        .values(values)
        .onConflictDoUpdate({
          target: layoutElements.id,
          set: {
            parentTableId: values.parentTableId,
            type: values.type,
            label: values.label,
            shape: values.shape,
            chairNumber: values.chairNumber,
            x: values.x,
            y: values.y,
            width: values.width,
            height: values.height,
            rotation: values.rotation,
            meta: values.meta,
          },
        });
    }

    // Clear chair_number on surviving chairs to avoid transient unique-index conflicts when renumbering.
    if (children.length > 0) {
      await tx
        .update(layoutElements)
        .set({ chairNumber: null })
        .where(
          and(
            eq(layoutElements.layoutId, layout.id),
            isNotNull(layoutElements.parentTableId)
          )
        );
    }

    for (const el of children) {
      const values = {
        id: el.id,
        layoutId: layout.id,
        parentTableId: el.parentTableId,
        type: el.type,
        label: el.label ?? null,
        shape: el.shape ?? null,
        chairNumber: el.chairNumber ?? null,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        rotation: normalizeRotation(el.rotation),
        meta: el.meta ?? null,
      };
      await tx
        .insert(layoutElements)
        .values(values)
        .onConflictDoUpdate({
          target: layoutElements.id,
          set: {
            parentTableId: values.parentTableId,
            type: values.type,
            label: values.label,
            shape: values.shape,
            chairNumber: values.chairNumber,
            x: values.x,
            y: values.y,
            width: values.width,
            height: values.height,
            rotation: values.rotation,
            meta: values.meta,
          },
        });
    }
  });

  res.json(await loadLayoutPayload(eventId));
});

// POST /api/events/:eventId/layout/pre-assign — Transactional guest pre-assignment with row locks
eventLayoutRouter.post('/pre-assign', requireRole('admin', 'leader'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = preAssignGuestSchema.parse(req.body);
  const uniqueChairIds = Array.from(new Set(input.chairElementIds));
  const userId = req.user!.sub;

  await db.transaction(async (tx) => {
    const [layout] = await tx
      .select({ id: layouts.id })
      .from(layouts)
      .where(eq(layouts.eventId, eventId))
      .limit(1);

    if (!layout) {
      throw new HttpError(404, 'Initialize and save the event layout before assigning guests');
    }

    const [guest] = await tx
      .select({ id: guests.id, eventId: guests.eventId, name: guests.name, totalPax: guests.totalPax })
      .from(guests)
      .where(eq(guests.id, input.guestId))
      .limit(1);

    if (!guest || guest.eventId !== eventId) {
      throw new HttpError(404, 'Guest not found for this event');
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
      throw new HttpError(404, 'One or more selected chairs do not exist. Save the layout first.');
    }
    if (lockedChairs.some((chair) => chair.layoutId !== layout.id || chair.type !== 'chair')) {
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
        guestId: seatAssignments.guestId,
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
      .where(and(eq(seatAssignments.eventId, eventId), eq(seatAssignments.guestId, guest.id)));

    const now = new Date();
    await tx.insert(seatAssignments).values(
      uniqueChairIds.map((chairElementId) => ({
        eventId,
        guestId: guest.id,
        chairElementId,
        assignedAt: now,
        assignedBy: userId,
      }))
    );
  });

  res.json(await loadLayoutPayload(eventId));
});

// DELETE /api/events/:eventId/layout/pre-assign/:guestId — Remove a guest's chair pre-assignment
eventLayoutRouter.delete('/pre-assign/:guestId', requireRole('admin', 'leader'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const guestId = parseUuidParam(req.params.guestId, 'guest ID');

  const [guest] = await db
    .select({ id: guests.id, eventId: guests.eventId })
    .from(guests)
    .where(eq(guests.id, guestId))
    .limit(1);

  if (!guest || guest.eventId !== eventId) {
    throw new HttpError(404, 'Guest not found for this event');
  }

  await db
    .delete(seatAssignments)
    .where(and(eq(seatAssignments.eventId, eventId), eq(seatAssignments.guestId, guestId)));

  res.json(await loadLayoutPayload(eventId));
});
