import {
  computePaymentStatus,
  createEventSchema,
  EVENT_STATUSES,
  EVENT_TYPES,
  type EventStatus,
  type EventType,
  getTodayWIBRangeUtc,
  updateEventSchema,
} from '@ann/shared';
import { and, asc, desc, eq, gte, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { eventAssignments, events, guests, layouts, payments, restaurants } from '../db/schema.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { buildEventIcs } from '../lib/ics.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const eventsRouter = Router();

eventsRouter.use(requireAuth);

export async function enrichEvents(eventRows: Array<{
  id: string;
  type: EventType;
  name: string;
  restaurantId: string;
  restaurantName: string;
  eventAt: Date;
  price: number;
  bridesmaidTotal: number;
  status: EventStatus;
  queueCounter: number;
  createdAt: Date;
  updatedAt: Date;
}>) {
  if (eventRows.length === 0) return [];
  const ids = eventRows.map((row) => row.id);

  const [paymentAggs, guestAggs, assignmentAggs] = await Promise.all([
    db
      .select({
        eventId: payments.eventId,
        paidAmount: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number),
      })
      .from(payments)
      .where(inArray(payments.eventId, ids))
      .groupBy(payments.eventId),
    db
      .select({
        eventId: guests.eventId,
        guestCount: sql<number>`count(*)`.mapWith(Number),
        totalPax: sql<number>`coalesce(sum(${guests.totalPax}), 0)`.mapWith(Number),
      })
      .from(guests)
      .where(inArray(guests.eventId, ids))
      .groupBy(guests.eventId),
    db
      .select({
        eventId: eventAssignments.eventId,
        assignedCount: sql<number>`count(*) filter (where ${eventAssignments.status} = 'assigned')`.mapWith(Number),
        bookedCount: sql<number>`count(*) filter (where ${eventAssignments.status} = 'booked')`.mapWith(Number),
      })
      .from(eventAssignments)
      .where(inArray(eventAssignments.eventId, ids))
      .groupBy(eventAssignments.eventId),
  ]);

  const paidMap = new Map(paymentAggs.map((row) => [row.eventId, Number(row.paidAmount)]));
  const guestMap = new Map(guestAggs.map((row) => [row.eventId, row]));
  const assignmentMap = new Map(assignmentAggs.map((row) => [row.eventId, row]));

  return eventRows.map((row) => {
    const paidAmount = paidMap.get(row.id) ?? 0;
    const outstanding = row.price - paidAmount;
    const guestStats = guestMap.get(row.id);
    const assignmentStats = assignmentMap.get(row.id);

    return {
      ...row,
      paidAmount,
      outstanding,
      paymentStatus: computePaymentStatus(row.price, paidAmount),
      guestCount: Number(guestStats?.guestCount ?? 0),
      totalGuestPax: Number(guestStats?.totalPax ?? 0),
      assignedCount: Number(assignmentStats?.assignedCount ?? 0),
      bookedCount: Number(assignmentStats?.bookedCount ?? 0),
    };
  });
}

eventsRouter.get('/', requireRole('admin', 'leader'), async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const typeParam = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const restaurantIdParam =
    typeof req.query.restaurantId === 'string' ? req.query.restaurantId.trim() : '';
  const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : 'all';

  const conditions = [];
  if (search) {
    conditions.push(or(ilike(events.name, `%${search}%`), ilike(restaurants.name, `%${search}%`)));
  }
  if (typeParam && (EVENT_TYPES as readonly string[]).includes(typeParam)) {
    conditions.push(eq(events.type, typeParam as EventType));
  }
  if (statusParam && (EVENT_STATUSES as readonly string[]).includes(statusParam)) {
    conditions.push(eq(events.status, statusParam as EventStatus));
  }
  if (restaurantIdParam) {
    conditions.push(eq(events.restaurantId, parseUuidParam(restaurantIdParam, 'restaurant ID')));
  }

  const { startUtc, endUtc } = getTodayWIBRangeUtc();
  if (timeframe === 'today') {
    conditions.push(gte(events.eventAt, startUtc), lt(events.eventAt, endUtc));
  } else if (timeframe === 'upcoming') {
    conditions.push(gte(events.eventAt, startUtc));
  } else if (timeframe === 'past') {
    conditions.push(lt(events.eventAt, startUtc));
  }

  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      name: events.name,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      eventAt: events.eventAt,
      price: events.price,
      bridesmaidTotal: events.bridesmaidTotal,
      status: events.status,
      queueCounter: events.queueCounter,
      createdAt: events.createdAt,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(timeframe === 'upcoming' || timeframe === 'today' ? asc(events.eventAt) : desc(events.eventAt));

  res.json({ events: await enrichEvents(rows) });
});

eventsRouter.get('/today', async (req, res) => {
  const userId = req.user!.sub;
  const userRole = req.user!.role;
  const { startUtc, endUtc, dateWIB } = getTodayWIBRangeUtc();

  const rows =
    userRole === 'admin'
      ? await db
          .select({
            id: events.id,
            type: events.type,
            name: events.name,
            restaurantId: events.restaurantId,
            restaurantName: restaurants.name,
            restaurantAddress: restaurants.address,
            eventAt: events.eventAt,
            bridesmaidTotal: events.bridesmaidTotal,
            status: events.status,
            queueCounter: events.queueCounter,
          })
          .from(events)
          .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
          .where(and(gte(events.eventAt, startUtc), lt(events.eventAt, endUtc), ne(events.status, 'cancelled')))
          .orderBy(asc(events.eventAt))
      : await db
          .select({
            id: events.id,
            type: events.type,
            name: events.name,
            restaurantId: events.restaurantId,
            restaurantName: restaurants.name,
            restaurantAddress: restaurants.address,
            eventAt: events.eventAt,
            bridesmaidTotal: events.bridesmaidTotal,
            status: events.status,
            queueCounter: events.queueCounter,
          })
          .from(events)
          .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
          .innerJoin(
            eventAssignments,
            and(
              eq(eventAssignments.eventId, events.id),
              eq(eventAssignments.userId, userId),
              eq(eventAssignments.status, 'assigned')
            )
          )
          .where(and(gte(events.eventAt, startUtc), lt(events.eventAt, endUtc), ne(events.status, 'cancelled')))
          .orderBy(asc(events.eventAt));

  if (rows.length === 0) {
    res.json({ dateWIB, events: [] });
    return;
  }

  const eventIds = rows.map((row) => row.id);
  const [guestAggs, layoutRows, myAssignmentRows] = await Promise.all([
    db
      .select({
        eventId: guests.eventId,
        guestCount: sql<number>`count(*)`.mapWith(Number),
        checkedInCount:
          sql<number>`count(*) filter (where ${guests.checkedInAt} is not null)`.mapWith(Number),
        seatedCount:
          sql<number>`count(*) filter (where ${guests.seatedAt} is not null)`.mapWith(Number),
      })
      .from(guests)
      .where(inArray(guests.eventId, eventIds))
      .groupBy(guests.eventId),
    db
      .select({ eventId: layouts.eventId })
      .from(layouts)
      .where(inArray(layouts.eventId, eventIds)),
    db
      .select({
        id: eventAssignments.id,
        eventId: eventAssignments.eventId,
        status: eventAssignments.status,
        attendanceStatus: eventAssignments.attendanceStatus,
        assignedAt: eventAssignments.assignedAt,
      })
      .from(eventAssignments)
      .where(and(eq(eventAssignments.userId, userId), inArray(eventAssignments.eventId, eventIds))),
  ]);

  const guestMap = new Map(guestAggs.map((g) => [g.eventId, g]));
  const layoutSet = new Set(layoutRows.map((l) => l.eventId));
  const myAssignmentMap = new Map(myAssignmentRows.map((a) => [a.eventId, a]));

  res.json({
    dateWIB,
    events: rows.map((row) => {
      const g = guestMap.get(row.id);
      return {
        ...row,
        guestCount: Number(g?.guestCount ?? 0),
        checkedInCount: Number(g?.checkedInCount ?? 0),
        seatedCount: Number(g?.seatedCount ?? 0),
        hasLayout: layoutSet.has(row.id),
        myAssignment: myAssignmentMap.get(row.id) ?? null,
      };
    }),
  });
});

eventsRouter.get('/upcoming', async (req, res) => {
  const userId = req.user!.sub;
  const userRole = req.user!.role;
  const { startUtc, endUtc, dateWIB } = getTodayWIBRangeUtc();

  const rows =
    userRole === 'admin'
      ? await db
          .select({
            id: events.id,
            type: events.type,
            name: events.name,
            restaurantId: events.restaurantId,
            restaurantName: restaurants.name,
            restaurantAddress: restaurants.address,
            eventAt: events.eventAt,
            bridesmaidTotal: events.bridesmaidTotal,
            status: events.status,
          })
          .from(events)
          .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
          .where(and(gte(events.eventAt, startUtc), ne(events.status, 'cancelled')))
          .orderBy(asc(events.eventAt))
      : await db
          .select({
            id: events.id,
            type: events.type,
            name: events.name,
            restaurantId: events.restaurantId,
            restaurantName: restaurants.name,
            restaurantAddress: restaurants.address,
            eventAt: events.eventAt,
            bridesmaidTotal: events.bridesmaidTotal,
            status: events.status,
          })
          .from(events)
          .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
          .innerJoin(
            eventAssignments,
            and(
              eq(eventAssignments.eventId, events.id),
              eq(eventAssignments.userId, userId),
              eq(eventAssignments.status, 'assigned')
            )
          )
          .where(and(gte(events.eventAt, startUtc), ne(events.status, 'cancelled')))
          .orderBy(asc(events.eventAt));

  if (rows.length === 0) {
    res.json({ dateWIB, events: [] });
    return;
  }

  const eventIds = rows.map((row) => row.id);
  const assignmentRows = await db
    .select({
      id: eventAssignments.id,
      eventId: eventAssignments.eventId,
      status: eventAssignments.status,
      attendanceStatus: eventAssignments.attendanceStatus,
      assignedAt: eventAssignments.assignedAt,
    })
    .from(eventAssignments)
    .where(and(eq(eventAssignments.userId, userId), inArray(eventAssignments.eventId, eventIds)));

  const assignmentMap = new Map(assignmentRows.map((a) => [a.eventId, a]));

  res.json({
    dateWIB,
    events: rows.map((row) => ({
      ...row,
      isTodayWIB: row.eventAt >= startUtc && row.eventAt < endUtc,
      assignment: assignmentMap.get(row.id) ?? null,
    })),
  });
});

eventsRouter.get('/open', async (req, res) => {
  const userId = req.user!.sub;
  const { startUtc } = getTodayWIBRangeUtc();

  const myEventRows = await db
    .select({ eventId: eventAssignments.eventId })
    .from(eventAssignments)
    .where(eq(eventAssignments.userId, userId));
  const myEventIds = myEventRows.map((row) => row.eventId);

  const eligibility =
    myEventIds.length > 0
      ? or(inArray(events.status, ['open', 'assigned']), inArray(events.id, myEventIds))
      : inArray(events.status, ['open', 'assigned']);

  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      name: events.name,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      eventAt: events.eventAt,
      price: events.price,
      bridesmaidTotal: events.bridesmaidTotal,
      status: events.status,
      queueCounter: events.queueCounter,
      createdAt: events.createdAt,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(and(gte(events.eventAt, startUtc), eligibility))
    .orderBy(asc(events.eventAt));

  if (rows.length === 0) {
    res.json({ events: [] });
    return;
  }

  const eventIds = rows.map((row) => row.id);
  const [assignmentCounts, myAssignments] = await Promise.all([
    db
      .select({
        eventId: eventAssignments.eventId,
        assignedCount:
          sql<number>`count(*) filter (where ${eventAssignments.status} = 'assigned')`.mapWith(
            Number
          ),
        bookedCount:
          sql<number>`count(*) filter (where ${eventAssignments.status} = 'booked')`.mapWith(Number),
      })
      .from(eventAssignments)
      .where(inArray(eventAssignments.eventId, eventIds))
      .groupBy(eventAssignments.eventId),
    db
      .select({
        id: eventAssignments.id,
        eventId: eventAssignments.eventId,
        status: eventAssignments.status,
        attendanceStatus: eventAssignments.attendanceStatus,
        requestedAt: eventAssignments.requestedAt,
        assignedAt: eventAssignments.assignedAt,
        cancelledAt: eventAssignments.cancelledAt,
        cancelReason: eventAssignments.cancelReason,
      })
      .from(eventAssignments)
      .where(and(eq(eventAssignments.userId, userId), inArray(eventAssignments.eventId, eventIds))),
  ]);

  const countMap = new Map(assignmentCounts.map((row) => [row.eventId, row]));
  const myMap = new Map(myAssignments.map((row) => [row.eventId, row]));

  const result = rows.map((row) => {
    const counts = countMap.get(row.id);
    const myAssignment = myMap.get(row.id) ?? null;

    let bookingState: 'available' | 'booked' | 'assigned' | 'cancelled' | 'closed' = 'available';
    if (myAssignment?.status === 'assigned') {
      bookingState = 'assigned';
    } else if (myAssignment?.status === 'booked') {
      bookingState = 'booked';
    } else if (myAssignment?.status === 'cancelled') {
      bookingState = 'cancelled';
    } else if (myAssignment?.status === 'closed' || row.status !== 'open') {
      bookingState = 'closed';
    }

    return {
      id: row.id,
      type: row.type,
      name: row.name,
      restaurantId: row.restaurantId,
      restaurantName: row.restaurantName,
      eventAt: row.eventAt,
      bridesmaidTotal: row.bridesmaidTotal,
      status: row.status,
      assignedCount: Number(counts?.assignedCount ?? 0),
      bookedCount: Number(counts?.bookedCount ?? 0),
      myAssignment,
      bookingState,
    };
  });

  res.json({ events: result });
});

eventsRouter.get('/:id/ics', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'event ID');
  const userId = req.user!.sub;
  const userRole = req.user!.role;

  const [row] = await db
    .select({
      id: events.id,
      type: events.type,
      name: events.name,
      eventAt: events.eventAt,
      restaurantName: restaurants.name,
      restaurantAddress: restaurants.address,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(events.id, id))
    .limit(1);

  if (!row) {
    throw new HttpError(404, 'Event not found');
  }

  if (userRole !== 'admin') {
    const [assignment] = await db
      .select({ status: eventAssignments.status })
      .from(eventAssignments)
      .where(and(eq(eventAssignments.eventId, id), eq(eventAssignments.userId, userId)))
      .limit(1);

    if (!assignment || (assignment.status !== 'assigned' && assignment.status !== 'booked')) {
      throw new HttpError(403, 'You do not have permission to download this event calendar file');
    }
  }

  const slug =
    row.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'event';

  const ics = buildEventIcs({
    id: row.id,
    name: row.name,
    type: row.type,
    eventAt: row.eventAt,
    restaurantName: row.restaurantName,
    restaurantAddress: row.restaurantAddress,
  });

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}.ics"`);
  res.send(ics);
});

eventsRouter.get('/:id', requireRole('admin', 'leader'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'event ID');

  const [row] = await db
    .select({
      id: events.id,
      type: events.type,
      name: events.name,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      eventAt: events.eventAt,
      price: events.price,
      bridesmaidTotal: events.bridesmaidTotal,
      status: events.status,
      queueCounter: events.queueCounter,
      createdAt: events.createdAt,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(events.id, id))
    .limit(1);

  if (!row) {
    throw new HttpError(404, 'Event not found');
  }

  const [enriched] = await enrichEvents([row]);
  res.json({ event: enriched });
});

eventsRouter.post('/', requireRole('admin'), async (req, res) => {
  const input = createEventSchema.parse(req.body);

  const [restaurant] = await db
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new HttpError(404, 'Selected restaurant was not found');
  }

  const [created] = await db
    .insert(events)
    .values({
      type: input.type,
      name: input.name,
      restaurantId: input.restaurantId,
      eventAt: new Date(input.eventAt),
      price: input.price,
      bridesmaidTotal: input.bridesmaidTotal,
      status: input.status,
    })
    .returning();

  const [enriched] = await enrichEvents([{ ...created, restaurantName: restaurant.name }]);
  res.status(201).json({ event: enriched });
});

eventsRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'event ID');
  const input = updateEventSchema.parse(req.body);

  let restaurantName: string | undefined;
  if (input.restaurantId !== undefined) {
    const [restaurant] = await db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, input.restaurantId))
      .limit(1);
    if (!restaurant) {
      throw new HttpError(404, 'Selected restaurant was not found');
    }
    restaurantName = restaurant.name;
  }

  const patch: Partial<typeof events.$inferInsert> = { updatedAt: new Date() };
  if (input.type !== undefined) patch.type = input.type;
  if (input.name !== undefined) patch.name = input.name;
  if (input.restaurantId !== undefined) patch.restaurantId = input.restaurantId;
  if (input.eventAt !== undefined) patch.eventAt = new Date(input.eventAt);
  if (input.price !== undefined) patch.price = input.price;
  if (input.bridesmaidTotal !== undefined) patch.bridesmaidTotal = input.bridesmaidTotal;
  if (input.status !== undefined) patch.status = input.status;

  const [updated] = await db
    .update(events)
    .set(patch)
    .where(eq(events.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'Event not found');
  }

  if (!restaurantName) {
    const [restaurant] = await db
      .select({ name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, updated.restaurantId))
      .limit(1);
    restaurantName = restaurant?.name ?? '';
  }

  const [enriched] = await enrichEvents([{ ...updated, restaurantName }]);
  res.json({ event: enriched });
});

eventsRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'event ID');

  const [existing] = await db
    .select({ id: events.id })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Event not found');
  }

  const [paymentCount] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(payments)
    .where(eq(payments.eventId, id));

  if (Number(paymentCount?.count ?? 0) > 0) {
    throw new HttpError(
      409,
      'Cannot delete an event with recorded payments. Cancel the event instead.'
    );
  }

  await db.delete(events).where(eq(events.id, id));
  res.json({ ok: true });
});
