import { computePaymentStatus, getTodayWIBRangeUtc } from '@ann/shared';
import { and, asc, desc, eq, gte, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { eventAssignments, events, guests, payments, restaurants, users } from '../db/schema.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth, requireRole('admin'));

dashboardRouter.get('/', async (_req, res) => {
  const { startUtc } = getTodayWIBRangeUtc();

  const [
    eventBalanceRows,
    upcomingRaw,
    recentPayments,
    pendingBookings,
    failedPhotos,
    bookingCountRow,
    failedPhotoCountRow,
  ] = await Promise.all([
    db
      .select({
        id: events.id,
        price: events.price,
        status: events.status,
        eventAt: events.eventAt,
        paidAmount: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number),
      })
      .from(events)
      .leftJoin(payments, eq(payments.eventId, events.id))
      .groupBy(events.id),
    db
      .select({
        id: events.id,
        type: events.type,
        name: events.name,
        restaurantName: restaurants.name,
        eventAt: events.eventAt,
        price: events.price,
        bridesmaidTotal: events.bridesmaidTotal,
        status: events.status,
        paidAmount: sql<number>`coalesce((select sum(p.amount) from payments p where p.event_id = ${events.id}), 0)`.mapWith(Number),
        assignedCount: sql<number>`coalesce((select count(*) from event_assignments ea where ea.event_id = ${events.id} and ea.status = 'assigned'), 0)`.mapWith(Number),
      })
      .from(events)
      .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
      .where(and(gte(events.eventAt, startUtc), ne(events.status, 'cancelled')))
      .orderBy(asc(events.eventAt))
      .limit(10),
    db
      .select({
        id: payments.id,
        eventId: payments.eventId,
        eventName: events.name,
        amount: payments.amount,
        paymentDate: payments.paymentDate,
        paymentMethod: payments.paymentMethod,
      })
      .from(payments)
      .innerJoin(events, eq(payments.eventId, events.id))
      .orderBy(desc(payments.paymentDate), desc(payments.createdAt))
      .limit(5),
    db
      .select({
        id: eventAssignments.id,
        eventId: eventAssignments.eventId,
        eventName: events.name,
        eventAt: events.eventAt,
        userName: users.name,
        requestedAt: eventAssignments.requestedAt,
      })
      .from(eventAssignments)
      .innerJoin(events, eq(eventAssignments.eventId, events.id))
      .innerJoin(users, eq(eventAssignments.userId, users.id))
      .where(eq(eventAssignments.status, 'booked'))
      .orderBy(asc(eventAssignments.requestedAt))
      .limit(10),
    db
      .select({
        id: guests.id,
        guestName: guests.name,
        eventId: guests.eventId,
        eventName: events.name,
        checkedInAt: guests.checkedInAt,
      })
      .from(guests)
      .innerJoin(events, eq(guests.eventId, events.id))
      .where(eq(guests.photoStatus, 'failed'))
      .orderBy(desc(guests.checkedInAt))
      .limit(10),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(eventAssignments)
      .where(eq(eventAssignments.status, 'booked')),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(guests)
      .where(eq(guests.photoStatus, 'failed')),
  ]);

  const activeEvents = eventBalanceRows.filter((row) => row.status !== 'cancelled');
  const upcomingEventsCount = activeEvents.filter((row) => row.eventAt >= startUtc).length;
  const totalRevenueCollected = eventBalanceRows.reduce(
    (sum, row) => sum + Number(row.paidAmount),
    0
  );
  const totalOutstanding = activeEvents.reduce(
    (sum, row) => sum + (row.price - Number(row.paidAmount)),
    0
  );

  const upcomingEvents = upcomingRaw.map((row) => {
    const paidAmount = Number(row.paidAmount);
    const outstanding = row.price - paidAmount;
    return {
      ...row,
      paidAmount,
      assignedCount: Number(row.assignedCount),
      outstanding,
      paymentStatus: computePaymentStatus(row.price, paidAmount),
    };
  });

  res.json({
    kpis: {
      upcomingEventsCount,
      totalRevenueCollected,
      totalOutstanding,
      pendingBookingRequestsCount: Number(bookingCountRow[0]?.count ?? 0),
      failedPhotoUploadsCount: Number(failedPhotoCountRow[0]?.count ?? 0),
    },
    upcomingEvents,
    recentPayments,
    pendingBookings,
    failedPhotos,
  });
});
