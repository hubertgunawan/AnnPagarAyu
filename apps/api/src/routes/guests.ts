import crypto from 'node:crypto';
import {
  createGuestSchema,
  GUEST_TAGS,
  type GuestTag,
  importGuestsSchema,
  updateGuestSchema,
  walkInGuestSchema,
} from '@ann/shared';
import { asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { events, guests, restaurants } from '../db/schema.js';
import { parseGuestsCsv } from '../lib/csv.js';
import { enrichEventGuests } from '../lib/guestEnrichment.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { generateGuestQrDataUrl, generateGuestQrPng, generateGuestQrSvgCard } from '../lib/qr.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const eventGuestsRouter = Router({ mergeParams: true });
export const guestsRouter = Router();

eventGuestsRouter.use(requireAuth);
guestsRouter.use(requireAuth);

async function getEventWithRestaurant(eventId: string) {
  const [event] = await db
    .select({
      id: events.id,
      name: events.name,
      type: events.type,
      eventAt: events.eventAt,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      queueCounter: events.queueCounter,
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

function makeQrCode(): string {
  return `APA-${crypto.randomUUID()}`;
}

function sanitizeFilename(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guest';
}

eventGuestsRouter.get('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const event = await getEventWithRestaurant(eventId);

  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const tagParam = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
  const qrCodeParam = typeof req.query.qrCode === 'string' ? req.query.qrCode.trim() : '';

  const rawGuests = await db
    .select()
    .from(guests)
    .where(eq(guests.eventId, eventId))
    .orderBy(asc(guests.name));

  const allGuests = await enrichEventGuests(eventId, rawGuests);

  const summary = {
    totalGuests: allGuests.length,
    totalPax: allGuests.reduce((acc, g) => acc + g.totalPax, 0),
    arrivedPax: allGuests.reduce((acc, g) => acc + g.arrivedPax, 0),
    checkedInCount: allGuests.filter((g) => g.checkedInAt !== null).length,
    seatedCount: allGuests.filter((g) => g.seatedAt !== null).length,
    unseatedCount: allGuests.filter((g) => g.seatedAt === null).length,
    partialCount: allGuests.filter((g) => g.arrivedPax > 0 && g.arrivedPax < g.totalPax).length,
    failedPhotoCount: allGuests.filter((g) => g.photoStatus === 'failed').length,
  };

  let filtered = allGuests;
  if (qrCodeParam) {
    filtered = filtered.filter((g) => g.qrCode === qrCodeParam);
  }
  if (tagParam && (GUEST_TAGS as readonly string[]).includes(tagParam)) {
    filtered = filtered.filter((g) => g.tag === tagParam);
  }
  if (search) {
    const normalizedQueueSearch = search.replace(/^#/, '');
    filtered = filtered.filter((g) => {
      const queueText = g.queueNumber !== null ? String(g.queueNumber).padStart(3, '0') : '';
      return (
        g.name.toLowerCase().includes(search) ||
        (g.phoneNumber ?? '').toLowerCase().includes(search) ||
        g.qrCode.toLowerCase().includes(search) ||
        g.tag.toLowerCase().includes(search) ||
        (g.tableLabel ?? '').toLowerCase().includes(search) ||
        (normalizedQueueSearch.length > 0 && queueText.includes(normalizedQueueSearch))
      );
    });
  }

  res.json({ event, summary, guests: filtered });
});

eventGuestsRouter.post('/walk-in', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  await getEventWithRestaurant(eventId);
  const input = walkInGuestSchema.parse(req.body);

  const [created] = await db
    .insert(guests)
    .values({
      eventId,
      name: input.name,
      totalPax: input.totalPax,
      phoneNumber: input.phoneNumber ?? null,
      tag: input.tag,
      isWalkIn: true,
      qrCode: makeQrCode(),
    })
    .returning();

  const [enriched] = await enrichEventGuests(eventId, [created]);
  res.status(201).json({ guest: enriched });
});

eventGuestsRouter.post('/', requireRole('admin'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  await getEventWithRestaurant(eventId);
  const input = createGuestSchema.parse(req.body);

  const [created] = await db
    .insert(guests)
    .values({
      eventId,
      name: input.name,
      totalPax: input.totalPax,
      phoneNumber: input.phoneNumber ?? null,
      tag: input.tag,
      qrCode: makeQrCode(),
    })
    .returning();

  res.status(201).json({ guest: created });
});

eventGuestsRouter.post('/import', requireRole('admin'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  await getEventWithRestaurant(eventId);

  const parsedInput = importGuestsSchema.parse(req.body);
  let rowsToInsert: Array<{
    name: string;
    totalPax: number;
    phoneNumber: string | null;
    tag: GuestTag;
  }> = [];

  if ('csv' in parsedInput) {
    const parsedCsv = parseGuestsCsv(parsedInput.csv);
    if (parsedCsv.errors.length > 0) {
      throw new HttpError(400, 'CSV import contains invalid rows', {
        rowErrors: parsedCsv.errors,
      });
    }
    if (parsedCsv.rows.length > 1000) {
      throw new HttpError(400, 'A single import cannot exceed 1,000 guests');
    }
    rowsToInsert = parsedCsv.rows.map((row) => ({
      name: row.name,
      totalPax: row.totalPax,
      phoneNumber: row.phoneNumber,
      tag: row.tag,
    }));
  } else {
    rowsToInsert = parsedInput.guests.map((g) => ({
      name: g.name,
      totalPax: g.totalPax,
      phoneNumber: g.phoneNumber ?? null,
      tag: g.tag,
    }));
  }

  const inserted = await db.transaction(async (tx) => {
    return tx
      .insert(guests)
      .values(
        rowsToInsert.map((row) => ({
          eventId,
          name: row.name,
          totalPax: row.totalPax,
          phoneNumber: row.phoneNumber,
          tag: row.tag,
          qrCode: makeQrCode(),
        }))
      )
      .returning();
  });

  res.status(201).json({ importedCount: inserted.length, guests: inserted });
});

eventGuestsRouter.get('/qr-sheet', requireRole('admin'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const event = await getEventWithRestaurant(eventId);

  const eventGuests = await db
    .select()
    .from(guests)
    .where(eq(guests.eventId, eventId))
    .orderBy(asc(guests.name));

  const items = await Promise.all(
    eventGuests.map(async (guest) => ({
      id: guest.id,
      name: guest.name,
      totalPax: guest.totalPax,
      tag: guest.tag,
      phoneNumber: guest.phoneNumber,
      qrCode: guest.qrCode,
      qrDataUrl: await generateGuestQrDataUrl(guest.qrCode),
    }))
  );

  res.json({ event, items });
});

guestsRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'guest ID');
  const input = updateGuestSchema.parse(req.body);

  const patch: Partial<typeof guests.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.totalPax !== undefined) patch.totalPax = input.totalPax;
  if (input.arrivedPax !== undefined) patch.arrivedPax = input.arrivedPax;
  if (input.phoneNumber !== undefined) patch.phoneNumber = input.phoneNumber;
  if (input.tag !== undefined) patch.tag = input.tag;

  const [updated] = await db
    .update(guests)
    .set(patch)
    .where(eq(guests.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'Guest not found');
  }

  res.json({ guest: updated });
});

guestsRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'guest ID');
  const [deleted] = await db
    .delete(guests)
    .where(eq(guests.id, id))
    .returning({ id: guests.id });

  if (!deleted) {
    throw new HttpError(404, 'Guest not found');
  }

  res.json({ ok: true });
});

guestsRouter.get('/:id/qr', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'guest ID');
  const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'svg';
  const download = req.query.download === '1' || req.query.download === 'true';

  const [record] = await db
    .select({
      guest: guests,
      eventName: events.name,
      eventAt: events.eventAt,
      restaurantName: restaurants.name,
    })
    .from(guests)
    .innerJoin(events, eq(guests.eventId, events.id))
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(guests.id, id))
    .limit(1);

  if (!record) {
    throw new HttpError(404, 'Guest not found');
  }

  const baseName = sanitizeFilename(record.guest.name);
  if (format === 'png') {
    const png = await generateGuestQrPng(record.guest.qrCode);
    res.setHeader('Content-Type', 'image/png');
    if (download) {
      res.setHeader('Content-Disposition', `attachment; filename="qr-${baseName}.png"`);
    }
    res.send(png);
    return;
  }

  const svg = await generateGuestQrSvgCard({
    guestName: record.guest.name,
    tag: record.guest.tag,
    totalPax: record.guest.totalPax,
    qrCode: record.guest.qrCode,
    eventName: record.eventName,
    eventAt: record.eventAt,
    restaurantName: record.restaurantName,
  });

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  if (download) {
    res.setHeader('Content-Disposition', `attachment; filename="qr-${baseName}.svg"`);
  }
  res.send(svg);
});
