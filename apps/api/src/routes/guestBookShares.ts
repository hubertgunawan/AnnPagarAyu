import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ANGPAO_TYPES,
  DEFAULT_GUEST_BOOK_SHARE_OPTIONS,
  formatWIB,
  GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS,
  GUEST_TAGS,
  type GuestBookShareOptions,
  type GuestTag,
  createGuestBookShareSchema,
  guestBookShareOptionsSchema,
  regenerateGuestBookShareSchema,
  updateGuestBookShareSchema,
} from '@ann/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db/index.js';
import { events, guestBookShares, guests, restaurants } from '../db/schema.js';
import { type CsvCellValue, sendCsv } from '../lib/csv.js';
import { enrichEventGuests } from '../lib/guestEnrichment.js';
import { extractUploadFilename, HttpError, parseUuidParam } from '../lib/http.js';
import { storage } from '../lib/storage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { loadPublicCmsContact } from './cms.js';

export const eventGuestBookShareRouter = Router({ mergeParams: true });
export const publicGuestBookShareRouter = Router();

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

type ShareRow = typeof guestBookShares.$inferSelect;

function generateShareToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function defaultExpiryForEvent(eventAt: Date): Date {
  return new Date(eventAt.getTime() + GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
}

function normalizeOptions(raw: unknown): GuestBookShareOptions {
  const parsed = guestBookShareOptionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_GUEST_BOOK_SHARE_OPTIONS };
}

function serializeAdminShare(row: ShareRow) {
  const isExpired = row.expiresAt !== null && row.expiresAt.getTime() <= Date.now();
  const status = !row.isActive ? 'revoked' : isExpired ? 'expired' : 'active';
  return {
    id: row.id,
    eventId: row.eventId,
    token: row.token,
    sharePath: `/share/guest-book/${row.token}`,
    isActive: row.isActive,
    isExpired,
    status,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    options: normalizeOptions(row.options),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function sanitizeDownloadFilename(name: string, queueNumber: number | null, sourceFilename: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'guest';
  const queuePart = queueNumber !== null ? `-${String(queueNumber).padStart(3, '0')}` : '';
  const rawExt = path.extname(sourceFilename).toLowerCase();
  const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(rawExt) ? rawExt : '.jpg';
  return `${slug}${queuePart}${ext}`;
}

// Admin share management endpoints (admin only)
eventGuestBookShareRouter.use(requireAuth, requireRole('admin'));

eventGuestBookShareRouter.get('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');

  const [event] = await db
    .select({
      id: events.id,
      name: events.name,
      eventAt: events.eventAt,
    })
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1);

  if (!event) {
    throw new HttpError(404, 'Event not found');
  }

  const [share] = await db
    .select()
    .from(guestBookShares)
    .where(eq(guestBookShares.eventId, eventId))
    .limit(1);

  res.json({
    event: {
      id: event.id,
      name: event.name,
      eventAt: event.eventAt.toISOString(),
    },
    defaultExpiresAt: defaultExpiryForEvent(event.eventAt).toISOString(),
    share: share ? serializeAdminShare(share) : null,
  });
});

eventGuestBookShareRouter.post('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = createGuestBookShareSchema.parse(req.body ?? {});

  const [event] = await db
    .select({ id: events.id, eventAt: events.eventAt })
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1);

  if (!event) {
    throw new HttpError(404, 'Event not found');
  }

  const [existing] = await db
    .select({ id: guestBookShares.id })
    .from(guestBookShares)
    .where(eq(guestBookShares.eventId, eventId))
    .limit(1);

  if (existing) {
    throw new HttpError(409, 'A share link already exists for this event');
  }

  const expiresAt =
    input.expiresAt === undefined
      ? defaultExpiryForEvent(event.eventAt)
      : input.expiresAt === null
        ? null
        : new Date(input.expiresAt);

  const options: GuestBookShareOptions = {
    ...DEFAULT_GUEST_BOOK_SHARE_OPTIONS,
    ...(input.options ?? {}),
  };

  const now = new Date();
  const [inserted] = await db
    .insert(guestBookShares)
    .values({
      eventId,
      token: generateShareToken(),
      isActive: true,
      expiresAt,
      options,
      createdBy: req.user!.sub,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  res.status(201).json({ share: serializeAdminShare(inserted) });
});

eventGuestBookShareRouter.patch('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = updateGuestBookShareSchema.parse(req.body ?? {});

  const [existing] = await db
    .select()
    .from(guestBookShares)
    .where(eq(guestBookShares.eventId, eventId))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Share link not found for this event');
  }

  const nextOptions: GuestBookShareOptions = input.options
    ? { ...normalizeOptions(existing.options), ...input.options }
    : normalizeOptions(existing.options);

  const nextExpiresAt =
    input.expiresAt === undefined
      ? existing.expiresAt
      : input.expiresAt === null
        ? null
        : new Date(input.expiresAt);

  const [updated] = await db
    .update(guestBookShares)
    .set({
      isActive: input.isActive ?? existing.isActive,
      expiresAt: nextExpiresAt,
      options: nextOptions,
      updatedAt: new Date(),
    })
    .where(eq(guestBookShares.id, existing.id))
    .returning();

  res.json({ share: serializeAdminShare(updated) });
});

eventGuestBookShareRouter.post('/regenerate', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = regenerateGuestBookShareSchema.parse(req.body ?? {});

  const [existing] = await db
    .select()
    .from(guestBookShares)
    .where(eq(guestBookShares.eventId, eventId))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Share link not found for this event');
  }

  const nextExpiresAt =
    input.expiresAt === undefined
      ? existing.expiresAt
      : input.expiresAt === null
        ? null
        : new Date(input.expiresAt);

  const [updated] = await db
    .update(guestBookShares)
    .set({
      token: generateShareToken(),
      isActive: true,
      expiresAt: nextExpiresAt,
      updatedAt: new Date(),
    })
    .where(eq(guestBookShares.id, existing.id))
    .returning();

  res.json({ share: serializeAdminShare(updated) });
});

eventGuestBookShareRouter.delete('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');

  const [existing] = await db
    .select()
    .from(guestBookShares)
    .where(eq(guestBookShares.eventId, eventId))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Share link not found for this event');
  }

  const [updated] = await db
    .update(guestBookShares)
    .set({
      isActive: false,
      updatedAt: new Date(),
    })
    .where(eq(guestBookShares.id, existing.id))
    .returning();

  res.json({ share: serializeAdminShare(updated) });
});

// Public tokenized Bride Guest Book endpoints (read-only)
const publicGuestBookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again shortly.' },
});

publicGuestBookShareRouter.use(publicGuestBookLimiter);
publicGuestBookShareRouter.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

async function resolveValidShare(rawToken: string) {
  if (!SHARE_TOKEN_PATTERN.test(rawToken)) {
    const contact = await loadPublicCmsContact();
    throw new HttpError(404, 'This guest book link is invalid or no longer available.', {
      code: 'NOT_FOUND',
      contact,
    });
  }

  const [row] = await db
    .select({
      share: guestBookShares,
      event: {
        id: events.id,
        name: events.name,
        type: events.type,
        eventAt: events.eventAt,
      },
      restaurantName: restaurants.name,
    })
    .from(guestBookShares)
    .innerJoin(events, eq(guestBookShares.eventId, events.id))
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(guestBookShares.token, rawToken))
    .limit(1);

  if (!row) {
    const contact = await loadPublicCmsContact();
    throw new HttpError(404, 'This guest book link is invalid or no longer available.', {
      code: 'NOT_FOUND',
      contact,
    });
  }

  if (!row.share.isActive) {
    const contact = await loadPublicCmsContact();
    throw new HttpError(410, 'This guest book link has been disabled by the organizer.', {
      code: 'REVOKED',
      contact,
    });
  }

  if (row.share.expiresAt && row.share.expiresAt.getTime() <= Date.now()) {
    const contact = await loadPublicCmsContact();
    throw new HttpError(410, 'This guest book link has expired.', {
      code: 'EXPIRED',
      contact,
    });
  }

  return {
    share: row.share,
    event: row.event,
    restaurantName: row.restaurantName,
    options: normalizeOptions(row.share.options),
  };
}

publicGuestBookShareRouter.get('/:token', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { share, event, restaurantName, options } = await resolveValidShare(req.params.token);

  const rawGuests = await db
    .select()
    .from(guests)
    .where(eq(guests.eventId, share.eventId))
    .orderBy(sql`${guests.queueNumber} asc nulls last`, asc(guests.name));

  const [enriched, contact] = await Promise.all([
    enrichEventGuests(share.eventId, rawGuests),
    loadPublicCmsContact(),
  ]);

  const encodedToken = encodeURIComponent(share.token);

  // Strict allowlist projection: never expose staff IDs/names, photoStatus, qrCode, or raw upload paths.
  const allGuests = enriched.map((g) => {
    const hasUploadedFile =
      options.showPhotos &&
      g.photoStatus === 'uploaded' &&
      extractUploadFilename(g.photoUrl, 'attendance') !== null;

    const arrivalStatus =
      g.arrivedPax === 0
        ? ('not_arrived' as const)
        : g.arrivedPax < g.totalPax
          ? ('partial' as const)
          : ('arrived' as const);

    return {
      id: g.id,
      name: g.name,
      tag: g.tag,
      isWalkIn: g.isWalkIn,
      totalPax: g.totalPax,
      arrivedPax: g.arrivedPax,
      queueNumber: g.queueNumber,
      tableLabel: g.tableLabel,
      chairNumbers: g.chairNumbers,
      checkedInAt: g.checkedInAt ? g.checkedInAt.toISOString() : null,
      seatedAt: g.seatedAt ? g.seatedAt.toISOString() : null,
      arrivalStatus,
      angpaoType: options.showAngpao ? g.angpaoType : null,
      phoneNumber: options.showPhone ? g.phoneNumber : null,
      hasPhoto: hasUploadedFile,
      photoUrl: hasUploadedFile ? `/api/public/guest-book/${encodedToken}/photo/${g.id}` : null,
      photoDownloadUrl: hasUploadedFile
        ? `/api/public/guest-book/${encodedToken}/photo/${g.id}?download=1`
        : null,
    };
  });

  const totalPax = allGuests.reduce((sum, g) => sum + g.totalPax, 0);
  const arrivedPax = allGuests.reduce((sum, g) => sum + g.arrivedPax, 0);

  const summary = {
    totalGuests: allGuests.length,
    totalPax,
    arrivedPax,
    arrivalPercent: totalPax > 0 ? Math.round((arrivedPax / totalPax) * 100) : 0,
    checkedInCount: allGuests.filter((g) => g.checkedInAt !== null).length,
    partialCount: allGuests.filter((g) => g.arrivalStatus === 'partial').length,
    notArrivedCount: allGuests.filter((g) => g.arrivalStatus === 'not_arrived').length,
    seatedCount: allGuests.filter((g) => g.seatedAt !== null).length,
    walkInCount: allGuests.filter((g) => g.isWalkIn).length,
    photoCount: options.showPhotos ? allGuests.filter((g) => g.hasPhoto).length : 0,
    angpaoCount: options.showAngpao
      ? allGuests.filter((g) => g.angpaoType === 'angpao').length
      : null,
    cingciuCount: options.showAngpao
      ? allGuests.filter((g) => g.angpaoType === 'cingciu').length
      : null,
    noAngpaoCount: options.showAngpao
      ? allGuests.filter((g) => g.angpaoType === 'no_angpao').length
      : null,
  };

  const tagParam = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
  const angpaoParam = typeof req.query.angpaoType === 'string' ? req.query.angpaoType.trim() : '';
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const searchParam = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const filtered = allGuests.filter((g) => {
    if (tagParam && (GUEST_TAGS as readonly string[]).includes(tagParam)) {
      if (g.tag !== (tagParam as GuestTag)) return false;
    }
    if (options.showAngpao && angpaoParam) {
      if (angpaoParam === 'none') {
        if (g.angpaoType !== null) return false;
      } else if ((ANGPAO_TYPES as readonly string[]).includes(angpaoParam)) {
        if (g.angpaoType !== angpaoParam) return false;
      }
    }
    if (statusParam === 'arrived' && g.arrivalStatus !== 'arrived') return false;
    if (statusParam === 'partial' && g.arrivalStatus !== 'partial') return false;
    if (statusParam === 'not_arrived' && g.arrivalStatus !== 'not_arrived') return false;
    if (statusParam === 'seated' && !g.seatedAt) return false;

    if (searchParam) {
      const fields = [
        g.name,
        g.tableLabel ?? '',
        g.queueNumber !== null ? `#${String(g.queueNumber).padStart(3, '0')}` : '',
        g.tag,
        options.showPhone ? (g.phoneNumber ?? '') : '',
      ];
      if (!fields.join(' ').toLowerCase().includes(searchParam)) return false;
    }
    return true;
  });

  const wantsCsv =
    typeof req.query.format === 'string' && req.query.format.trim().toLowerCase() === 'csv';

  if (wantsCsv) {
    const headers: string[] = ['Queue No', 'Guest Name', 'Tag', 'Walk-In'];
    if (options.showPhone) headers.push('Phone');
    headers.push('Total Pax', 'Arrived Pax', 'Arrival Status');
    if (options.showAngpao) headers.push('Angpao Type');
    headers.push('Table', 'Chairs', 'Check-In Time (WIB)', 'Seated Time (WIB)');

    const csvRows: CsvCellValue[][] = filtered.map((g) => {
      const row: CsvCellValue[] = [
        g.queueNumber !== null ? `#${String(g.queueNumber).padStart(3, '0')}` : '',
        g.name,
        g.tag,
        g.isWalkIn,
      ];
      if (options.showPhone) row.push(g.phoneNumber ?? '');
      row.push(
        g.totalPax,
        g.arrivedPax,
        g.arrivalStatus === 'arrived'
          ? 'Arrived'
          : g.arrivalStatus === 'partial'
            ? 'Partial'
            : 'Not Arrived'
      );
      if (options.showAngpao) row.push(g.angpaoType ?? '');
      row.push(
        g.tableLabel ?? '',
        g.chairNumbers.join(' '),
        g.checkedInAt ? formatWIB(g.checkedInAt) : '',
        g.seatedAt ? formatWIB(g.seatedAt) : ''
      );
      return row;
    });

    sendCsv(res, `guest-book-${event.name.toLowerCase()}.csv`, headers, csvRows);
    return;
  }

  res.json({
    event: {
      name: event.name,
      type: event.type,
      eventAt: event.eventAt.toISOString(),
      restaurantName,
    },
    share: {
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      options,
    },
    summary,
    filteredCount: filtered.length,
    rows: filtered,
    contact,
    generatedAt: new Date().toISOString(),
  });
});

publicGuestBookShareRouter.get('/:token/photo/:guestId', async (req, res, next) => {
  const { share, options } = await resolveValidShare(req.params.token);
  if (!options.showPhotos) {
    throw new HttpError(403, 'Photos are hidden for this guest book link');
  }

  const guestId = parseUuidParam(req.params.guestId, 'guest ID');

  const [guest] = await db
    .select({
      id: guests.id,
      name: guests.name,
      queueNumber: guests.queueNumber,
      photoUrl: guests.photoUrl,
      photoStatus: guests.photoStatus,
    })
    .from(guests)
    .where(and(eq(guests.id, guestId), eq(guests.eventId, share.eventId)))
    .limit(1);

  if (!guest || guest.photoStatus !== 'uploaded') {
    throw new HttpError(404, 'Photo not found');
  }

  const filename = extractUploadFilename(guest.photoUrl, 'attendance');
  if (!filename) {
    throw new HttpError(404, 'Photo not found');
  }

  let filePath: string;
  try {
    filePath = storage.resolvePath('attendance', filename);
  } catch {
    throw new HttpError(404, 'Photo not found');
  }

  try {
    await fs.access(filePath);
    res.setHeader('Cache-Control', 'private, max-age=300');
    const wantsDownload = req.query.download === '1' || req.query.download === 'true';
    if (wantsDownload) {
      const downloadName = sanitizeDownloadFilename(guest.name, guest.queueNumber, filename);
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    }
    res.sendFile(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      res.status(404).json({ error: 'Photo not found' });
      return;
    }
    next(err);
  }
});
