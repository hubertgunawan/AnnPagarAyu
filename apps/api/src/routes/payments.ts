import {
  computePaymentStatus,
  createPaymentSchema,
  PAYMENT_METHODS,
  type PaymentMethod,
  updatePaymentSchema,
} from '@ann/shared';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { events, payments, restaurants } from '../db/schema.js';
import { extractUploadFilename, HttpError, parseUuidParam } from '../lib/http.js';
import { storage } from '../lib/storage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { saveUploadedImage, singleImageUpload } from '../middleware/upload.js';

export const paymentsRouter = Router();

paymentsRouter.use(requireAuth, requireRole('admin'));

async function getEventBalance(eventId: string) {
  const [event] = await db
    .select({ id: events.id, price: events.price })
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1);

  if (!event) {
    throw new HttpError(404, 'Event not found');
  }

  const [agg] = await db
    .select({
      paidAmount: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number),
    })
    .from(payments)
    .where(eq(payments.eventId, eventId));

  const paidAmount = Number(agg?.paidAmount ?? 0);
  const outstanding = event.price - paidAmount;

  return {
    price: event.price,
    paidAmount,
    outstanding,
    paymentStatus: computePaymentStatus(event.price, paidAmount),
  };
}

function normalizeFormValue(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

paymentsRouter.get('/', async (req, res) => {
  const eventIdParam = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : '';
  const methodParam =
    typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const eventIdFilter = eventIdParam ? parseUuidParam(eventIdParam, 'event ID') : undefined;

  const eventSummariesRaw = await db
    .select({
      eventId: events.id,
      eventName: events.name,
      eventType: events.type,
      eventAt: events.eventAt,
      eventStatus: events.status,
      restaurantName: restaurants.name,
      price: events.price,
      paidAmount: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number),
      paymentCount: sql<number>`count(${payments.id})`.mapWith(Number),
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .leftJoin(payments, eq(payments.eventId, events.id))
    .where(eventIdFilter ? eq(events.id, eventIdFilter) : undefined)
    .groupBy(events.id, restaurants.name)
    .orderBy(asc(events.eventAt));

  const eventSummaries = eventSummariesRaw.map((row) => {
    const paidAmount = Number(row.paidAmount);
    const outstanding = row.price - paidAmount;
    return {
      ...row,
      paidAmount,
      paymentCount: Number(row.paymentCount),
      outstanding,
      paymentStatus: computePaymentStatus(row.price, paidAmount),
    };
  });

  const nonCancelled = eventSummaries.filter((e) => e.eventStatus !== 'cancelled');
  const summary = {
    totalContractValue: nonCancelled.reduce((sum, e) => sum + e.price, 0),
    totalCollected: nonCancelled.reduce((sum, e) => sum + e.paidAmount, 0),
    totalOutstanding: nonCancelled.reduce((sum, e) => sum + e.outstanding, 0),
  };

  const conditions = [];
  if (eventIdFilter) {
    conditions.push(eq(payments.eventId, eventIdFilter));
  }
  if (methodParam && (PAYMENT_METHODS as readonly string[]).includes(methodParam)) {
    conditions.push(eq(payments.paymentMethod, methodParam as PaymentMethod));
  }
  if (search) {
    conditions.push(
      or(ilike(events.name, `%${search}%`), ilike(payments.notes, `%${search}%`))
    );
  }

  const paymentRows = await db
    .select({
      id: payments.id,
      eventId: payments.eventId,
      eventName: events.name,
      restaurantName: restaurants.name,
      amount: payments.amount,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      receiptUrl: payments.receiptUrl,
      notes: payments.notes,
      createdBy: payments.createdBy,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .innerJoin(events, eq(payments.eventId, events.id))
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(payments.paymentDate), desc(payments.createdAt));

  res.json({ summary, eventSummaries, payments: paymentRows });
});

paymentsRouter.post('/', singleImageUpload('receipt'), async (req, res) => {
  if (!req.file) {
    throw new HttpError(400, 'Payment receipt image is required');
  }

  const parsed = createPaymentSchema.parse({
    eventId: req.body.eventId,
    amount: Number(req.body.amount),
    paymentDate: req.body.paymentDate,
    paymentMethod: req.body.paymentMethod,
    notes: normalizeFormValue(req.body.notes),
  });

  const currentBalance = await getEventBalance(parsed.eventId);
  if (currentBalance.outstanding <= 0) {
    throw new HttpError(
      400,
      'Cannot add payment because this event has no remaining outstanding balance'
    );
  }

  const saved = await saveUploadedImage('receipts', req.file);
  let created;
  try {
    const [row] = await db
      .insert(payments)
      .values({
        eventId: parsed.eventId,
        amount: parsed.amount,
        paymentDate: new Date(parsed.paymentDate),
        paymentMethod: parsed.paymentMethod,
        receiptUrl: saved.url,
        notes: parsed.notes ?? null,
        createdBy: req.user!.sub,
      })
      .returning();
    created = row;
  } catch (err) {
    await storage.delete('receipts', saved.filename).catch(() => undefined);
    throw err;
  }

  const eventBalance = await getEventBalance(parsed.eventId);
  res.status(201).json({ payment: created, eventBalance });
});

paymentsRouter.patch('/:id', singleImageUpload('receipt'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'payment ID');

  const [existing] = await db
    .select()
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Payment not found');
  }

  const payload: Record<string, unknown> = {};
  if (req.body.amount !== undefined && req.body.amount !== '') {
    payload.amount = Number(req.body.amount);
  }
  if (req.body.paymentDate !== undefined && req.body.paymentDate !== '') {
    payload.paymentDate = req.body.paymentDate;
  }
  if (req.body.paymentMethod !== undefined && req.body.paymentMethod !== '') {
    payload.paymentMethod = req.body.paymentMethod;
  }
  if (req.body.notes !== undefined) {
    payload.notes = normalizeFormValue(req.body.notes);
  }

  const input = updatePaymentSchema.parse(payload);
  const patch: Partial<typeof payments.$inferInsert> = {};
  if (input.amount !== undefined) patch.amount = input.amount;
  if (input.paymentDate !== undefined) patch.paymentDate = new Date(input.paymentDate);
  if (input.paymentMethod !== undefined) patch.paymentMethod = input.paymentMethod;
  if (input.notes !== undefined) patch.notes = input.notes;

  let uploaded: { filename: string; url: string } | null = null;
  if (req.file) {
    uploaded = await saveUploadedImage('receipts', req.file);
    patch.receiptUrl = uploaded.url;
  }

  let updated = existing;
  if (Object.keys(patch).length > 0) {
    try {
      const [row] = await db
        .update(payments)
        .set(patch)
        .where(eq(payments.id, id))
        .returning();
      updated = row;
    } catch (err) {
      if (uploaded) {
        await storage.delete('receipts', uploaded.filename).catch(() => undefined);
      }
      throw err;
    }
  }

  if (uploaded) {
    const oldFilename = extractUploadFilename(existing.receiptUrl, 'receipts');
    if (oldFilename) {
      await storage.delete('receipts', oldFilename).catch(() => undefined);
    }
  }

  const eventBalance = await getEventBalance(existing.eventId);
  res.json({ payment: updated, eventBalance });
});

paymentsRouter.delete('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'payment ID');

  const [deleted] = await db
    .delete(payments)
    .where(eq(payments.id, id))
    .returning();

  if (!deleted) {
    throw new HttpError(404, 'Payment not found');
  }

  const oldFilename = extractUploadFilename(deleted.receiptUrl, 'receipts');
  if (oldFilename) {
    await storage.delete('receipts', oldFilename).catch(() => undefined);
  }

  const eventBalance = await getEventBalance(deleted.eventId);
  res.json({ ok: true, eventBalance });
});
