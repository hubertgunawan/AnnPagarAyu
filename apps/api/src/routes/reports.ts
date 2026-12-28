import {
  ANGPAO_TYPES,
  ASSET_STATUSES,
  type AssetStatus,
  computePaymentStatus,
  formatWIB,
  GUEST_TAGS,
  type GuestTag,
  wibDateRangeToUtc,
} from '@ann/shared';
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { type Request, Router } from 'express';
import { db } from '../db/index.js';
import {
  assets,
  eventAssignments,
  events,
  guests,
  payments,
  purchases,
  restaurants,
  users,
} from '../db/schema.js';
import { sendCsv } from '../lib/csv.js';
import { enrichEventGuests } from '../lib/guestEnrichment.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireRole('admin'));

function parseWibDateFilters(req: Request): {
  from: string | null;
  to: string | null;
  startUtc?: Date;
  endUtcExclusive?: Date;
} {
  const from = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : null;
  const to = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : null;

  try {
    const { startUtc, endUtcExclusive } = wibDateRangeToUtc(from ?? undefined, to ?? undefined);
    return { from, to, startUtc, endUtcExclusive };
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : 'Invalid date range filter');
  }
}

function wantsCsv(req: Request): boolean {
  return typeof req.query.format === 'string' && req.query.format.trim().toLowerCase() === 'csv';
}

// 1. Guest Book Report
reportsRouter.get('/guest-book', async (req, res) => {
  const eventIdParam = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : '';
  if (!eventIdParam) {
    throw new HttpError(400, 'eventId query parameter is required');
  }
  const eventId = parseUuidParam(eventIdParam, 'event ID');

  const tagParam = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
  const angpaoParam = typeof req.query.angpaoType === 'string' ? req.query.angpaoType.trim() : '';
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const searchParam = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const [eventRow] = await db
    .select({
      id: events.id,
      name: events.name,
      type: events.type,
      eventAt: events.eventAt,
      status: events.status,
      restaurantName: restaurants.name,
    })
    .from(events)
    .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
    .where(eq(events.id, eventId))
    .limit(1);

  if (!eventRow) {
    throw new HttpError(404, 'Event not found');
  }

  const rawGuests = await db
    .select()
    .from(guests)
    .where(eq(guests.eventId, eventId))
    .orderBy(sql`${guests.queueNumber} asc nulls last`, asc(guests.name));

  const enriched = await enrichEventGuests(eventId, rawGuests);

  const filtered = enriched.filter((guest) => {
    if (tagParam && (GUEST_TAGS as readonly string[]).includes(tagParam)) {
      if (guest.tag !== (tagParam as GuestTag)) return false;
    }
    if (angpaoParam) {
      if (angpaoParam === 'none') {
        if (guest.angpaoType !== null) return false;
      } else if ((ANGPAO_TYPES as readonly string[]).includes(angpaoParam)) {
        if (guest.angpaoType !== angpaoParam) return false;
      }
    }
    if (statusParam === 'checked_in' && !guest.checkedInAt) return false;
    if (statusParam === 'seated' && !guest.seatedAt) return false;
    if (statusParam === 'not_arrived' && guest.arrivedPax > 0) return false;

    if (searchParam) {
      const hay = [
        guest.name,
        guest.phoneNumber ?? '',
        guest.tableLabel ?? '',
        guest.queueNumber !== null ? `#${String(guest.queueNumber).padStart(3, '0')}` : '',
        guest.tag,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchParam)) return false;
    }
    return true;
  });

  const summary = {
    totalGuests: filtered.length,
    totalPax: filtered.reduce((sum, g) => sum + g.totalPax, 0),
    arrivedPax: filtered.reduce((sum, g) => sum + g.arrivedPax, 0),
    checkedInCount: filtered.filter((g) => g.checkedInAt !== null).length,
    seatedCount: filtered.filter((g) => g.seatedAt !== null).length,
    walkInCount: filtered.filter((g) => g.isWalkIn).length,
    angpaoCount: filtered.filter((g) => g.angpaoType === 'angpao').length,
    cingciuCount: filtered.filter((g) => g.angpaoType === 'cingciu').length,
    noAngpaoCount: filtered.filter((g) => g.angpaoType === 'no_angpao').length,
    photoUploadedCount: filtered.filter((g) => g.photoStatus === 'uploaded').length,
    photoFailedCount: filtered.filter((g) => g.photoStatus === 'failed').length,
  };

  if (wantsCsv(req)) {
    const csvRows = filtered.map((g) => [
      g.queueNumber !== null ? `#${String(g.queueNumber).padStart(3, '0')}` : '',
      g.name,
      g.tag,
      g.isWalkIn,
      g.phoneNumber ?? '',
      g.totalPax,
      g.arrivedPax,
      g.angpaoType ?? '',
      g.tableLabel ?? '',
      g.chairNumbers.join(' '),
      g.checkedInAt ? formatWIB(g.checkedInAt) : '',
      g.checkedInByName ?? '',
      g.seatedAt ? formatWIB(g.seatedAt) : '',
      g.seatedByName ?? '',
      g.photoStatus,
    ]);

    sendCsv(
      res,
      `guest-book-${eventRow.name.toLowerCase()}.csv`,
      [
        'Queue No',
        'Guest Name',
        'Tag',
        'Walk-In',
        'Phone',
        'Total Pax',
        'Arrived Pax',
        'Angpao Type',
        'Table',
        'Chairs',
        'Check-In Time (WIB)',
        'Checked In By',
        'Seated Time (WIB)',
        'Seated By',
        'Photo Status',
      ],
      csvRows
    );
    return;
  }

  res.json({
    event: {
      ...eventRow,
      eventAt: eventRow.eventAt.toISOString(),
    },
    summary,
    rows: filtered.map((g) => ({
      id: g.id,
      name: g.name,
      tag: g.tag,
      isWalkIn: g.isWalkIn,
      phoneNumber: g.phoneNumber,
      totalPax: g.totalPax,
      arrivedPax: g.arrivedPax,
      queueNumber: g.queueNumber,
      angpaoType: g.angpaoType,
      tableLabel: g.tableLabel,
      chairNumbers: g.chairNumbers,
      checkedInAt: g.checkedInAt ? g.checkedInAt.toISOString() : null,
      checkedInByName: g.checkedInByName,
      seatedAt: g.seatedAt ? g.seatedAt.toISOString() : null,
      seatedByName: g.seatedByName,
      photoUrl: g.photoUrl,
      photoStatus: g.photoStatus,
    })),
  });
});

// 2. Financial Report (dynamic outstanding computed per event)
reportsRouter.get('/financial', async (req, res) => {
  const { from, to, startUtc, endUtcExclusive } = parseWibDateFilters(req);
  const eventIdParam = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : '';
  const eventIdFilter = eventIdParam ? parseUuidParam(eventIdParam, 'event ID') : undefined;
  const includeCancelled = req.query.includeCancelled === 'true';

  const eventConditions = [];
  if (startUtc) eventConditions.push(gte(events.eventAt, startUtc));
  if (endUtcExclusive) eventConditions.push(lt(events.eventAt, endUtcExclusive));
  if (eventIdFilter) eventConditions.push(eq(events.id, eventIdFilter));
  if (!includeCancelled) eventConditions.push(ne(events.status, 'cancelled'));

  const purchaseConditions = [];
  if (startUtc) purchaseConditions.push(gte(purchases.purchaseDate, startUtc));
  if (endUtcExclusive) purchaseConditions.push(lt(purchases.purchaseDate, endUtcExclusive));

  const [eventRowsRaw, purchaseRows] = await Promise.all([
    db
      .select({
        eventId: events.id,
        eventName: events.name,
        eventType: events.type,
        eventAt: events.eventAt,
        eventStatus: events.status,
        restaurantName: restaurants.name,
        price: events.price,
        collected: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number),
        paymentCount: sql<number>`count(${payments.id})`.mapWith(Number),
      })
      .from(events)
      .innerJoin(restaurants, eq(events.restaurantId, restaurants.id))
      .leftJoin(payments, eq(payments.eventId, events.id))
      .where(eventConditions.length > 0 ? and(...eventConditions) : undefined)
      .groupBy(events.id, restaurants.name)
      .orderBy(asc(events.eventAt)),
    db
      .select({
        id: purchases.id,
        type: purchases.type,
        name: purchases.name,
        amount: purchases.amount,
        quantity: purchases.quantity,
        purchaseDate: purchases.purchaseDate,
        notes: purchases.notes,
      })
      .from(purchases)
      .where(purchaseConditions.length > 0 ? and(...purchaseConditions) : undefined)
      .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt)),
  ]);

  const eventRows = eventRowsRaw.map((row) => {
    const collected = Number(row.collected);
    const outstanding = row.price - collected;
    return {
      eventId: row.eventId,
      eventName: row.eventName,
      eventType: row.eventType,
      eventAt: row.eventAt.toISOString(),
      eventStatus: row.eventStatus,
      restaurantName: row.restaurantName,
      price: row.price,
      collected,
      outstanding,
      paymentCount: Number(row.paymentCount),
      paymentStatus: computePaymentStatus(row.price, collected),
    };
  });

  const nonCancelledEvents = eventRows.filter((e) => e.eventStatus !== 'cancelled');
  const totalRevenue = nonCancelledEvents.reduce((sum, e) => sum + e.price, 0);
  const totalCollected = eventRows.reduce((sum, e) => sum + e.collected, 0);
  const totalOutstanding = nonCancelledEvents.reduce((sum, e) => sum + e.outstanding, 0);

  const assetPurchasesTotal = purchaseRows
    .filter((p) => p.type === 'asset')
    .reduce((sum, p) => sum + p.amount, 0);
  const nonAssetPurchasesTotal = purchaseRows
    .filter((p) => p.type === 'non_asset')
    .reduce((sum, p) => sum + p.amount, 0);
  const totalPurchases = assetPurchasesTotal + nonAssetPurchasesTotal;
  const netCashflow = totalCollected - totalPurchases;

  const summary = {
    eventCount: eventRows.length,
    totalRevenue,
    totalCollected,
    totalOutstanding,
    assetPurchasesTotal,
    nonAssetPurchasesTotal,
    totalPurchases,
    netCashflow,
  };

  if (wantsCsv(req)) {
    const csvRows = [
      ...eventRows.map((e) => [
        'Event Revenue',
        formatWIB(e.eventAt),
        e.eventName,
        e.eventType,
        e.restaurantName,
        e.price,
        e.collected,
        e.outstanding,
        0,
        e.paymentStatus,
      ]),
      ...purchaseRows.map((p) => [
        'Purchase',
        formatWIB(p.purchaseDate),
        p.name,
        p.type,
        p.notes ?? '',
        0,
        0,
        0,
        p.amount,
        `Qty ${p.quantity}`,
      ]),
      [
        'Summary Total',
        from || to ? `${from ?? 'Start'} to ${to ?? 'Now'}` : 'All Time',
        `Net Cashflow: ${netCashflow}`,
        '',
        '',
        totalRevenue,
        totalCollected,
        totalOutstanding,
        totalPurchases,
        '',
      ],
    ];

    sendCsv(
      res,
      `financial-report-${from ?? 'all'}-${to ?? 'all'}.csv`,
      [
        'Record Type',
        'Date (WIB)',
        'Name',
        'Category',
        'Venue / Notes',
        'Contract Price (IDR)',
        'Collected (IDR)',
        'Outstanding (IDR)',
        'Purchase Cost (IDR)',
        'Status',
      ],
      csvRows
    );
    return;
  }

  res.json({
    filters: { from, to, eventId: eventIdFilter ?? null, includeCancelled },
    summary,
    events: eventRows,
    purchases: purchaseRows.map((p) => ({
      ...p,
      purchaseDate: p.purchaseDate.toISOString(),
    })),
  });
});

// 3. Assets Report
reportsRouter.get('/assets', async (req, res) => {
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const searchParam = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const conditions = [];
  if (statusParam && (ASSET_STATUSES as readonly string[]).includes(statusParam)) {
    conditions.push(eq(assets.status, statusParam as AssetStatus));
  }
  if (searchParam) {
    conditions.push(
      or(
        ilike(assets.name, `%${searchParam}%`),
        ilike(assets.notes, `%${searchParam}%`),
        ilike(purchases.name, `%${searchParam}%`)
      )
    );
  }

  const rows = await db
    .select({
      id: assets.id,
      name: assets.name,
      quantity: assets.quantity,
      status: assets.status,
      notes: assets.notes,
      updatedAt: assets.updatedAt,
      purchaseId: assets.purchaseId,
      purchaseName: purchases.name,
      purchaseAmount: purchases.amount,
      purchaseDate: purchases.purchaseDate,
    })
    .from(assets)
    .leftJoin(purchases, eq(assets.purchaseId, purchases.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(assets.status), asc(assets.name));

  const statusBuckets: Record<
    AssetStatus,
    { items: number; units: number; purchaseCost: number; seenPurchases: Set<string> }
  > = {
    available: { items: 0, units: 0, purchaseCost: 0, seenPurchases: new Set() },
    in_use: { items: 0, units: 0, purchaseCost: 0, seenPurchases: new Set() },
    broken: { items: 0, units: 0, purchaseCost: 0, seenPurchases: new Set() },
  };

  const globalSeenPurchases = new Set<string>();
  let totalPurchaseCost = 0;

  for (const row of rows) {
    const bucket = statusBuckets[row.status];
    bucket.items += 1;
    bucket.units += row.quantity;
    if (row.purchaseId && row.purchaseAmount !== null) {
      if (!bucket.seenPurchases.has(row.purchaseId)) {
        bucket.seenPurchases.add(row.purchaseId);
        bucket.purchaseCost += row.purchaseAmount;
      }
      if (!globalSeenPurchases.has(row.purchaseId)) {
        globalSeenPurchases.add(row.purchaseId);
        totalPurchaseCost += row.purchaseAmount;
      }
    }
  }

  const summary = {
    totalItems: rows.length,
    totalUnits: rows.reduce((sum, r) => sum + r.quantity, 0),
    totalPurchaseCost,
    byStatus: {
      available: {
        items: statusBuckets.available.items,
        units: statusBuckets.available.units,
        purchaseCost: statusBuckets.available.purchaseCost,
      },
      in_use: {
        items: statusBuckets.in_use.items,
        units: statusBuckets.in_use.units,
        purchaseCost: statusBuckets.in_use.purchaseCost,
      },
      broken: {
        items: statusBuckets.broken.items,
        units: statusBuckets.broken.units,
        purchaseCost: statusBuckets.broken.purchaseCost,
      },
    },
  };

  if (wantsCsv(req)) {
    const csvRows = rows.map((r) => [
      r.name,
      r.status,
      r.quantity,
      r.purchaseName ?? '',
      r.purchaseAmount ?? '',
      r.purchaseDate ? formatWIB(r.purchaseDate) : '',
      r.notes ?? '',
      formatWIB(r.updatedAt),
    ]);

    sendCsv(
      res,
      `assets-report-${statusParam || 'all'}.csv`,
      [
        'Asset Name',
        'Status',
        'Quantity',
        'Linked Purchase',
        'Purchase Cost (IDR)',
        'Purchase Date (WIB)',
        'Notes',
        'Last Updated (WIB)',
      ],
      csvRows
    );
    return;
  }

  res.json({
    summary,
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      quantity: r.quantity,
      status: r.status,
      notes: r.notes,
      updatedAt: r.updatedAt.toISOString(),
      purchaseId: r.purchaseId,
      purchaseName: r.purchaseName,
      purchaseAmount: r.purchaseAmount,
      purchaseDate: r.purchaseDate ? r.purchaseDate.toISOString() : null,
    })),
  });
});

// 4. Bridesmaid Performance Report (strictly from attendance, cancelled jobs, and seated_by)
reportsRouter.get('/performance', async (req, res) => {
  const { from, to, startUtc, endUtcExclusive } = parseWibDateFilters(req);
  const roleParam = typeof req.query.role === 'string' ? req.query.role.trim().toLowerCase() : 'team';

  let roleFilter;
  if (roleParam === 'bridesmaid') {
    roleFilter = eq(users.role, 'bridesmaid');
  } else if (roleParam === 'leader') {
    roleFilter = eq(users.role, 'leader');
  } else if (roleParam === 'all') {
    roleFilter = undefined;
  } else {
    roleFilter = inArray(users.role, ['bridesmaid', 'leader']);
  }

  const assignmentConditions = [];
  if (startUtc) assignmentConditions.push(gte(events.eventAt, startUtc));
  if (endUtcExclusive) assignmentConditions.push(lt(events.eventAt, endUtcExclusive));

  const seatedConditions = [isNotNull(guests.seatedBy)];
  if (startUtc) seatedConditions.push(gte(events.eventAt, startUtc));
  if (endUtcExclusive) seatedConditions.push(lt(events.eventAt, endUtcExclusive));

  const [staffUsers, assignmentRows, seatedRows] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        isActive: users.isActive,
        photoUrl: users.photoUrl,
      })
      .from(users)
      .where(roleFilter)
      .orderBy(asc(users.name)),
    db
      .select({
        userId: eventAssignments.userId,
        status: eventAssignments.status,
        attendanceStatus: eventAssignments.attendanceStatus,
      })
      .from(eventAssignments)
      .innerJoin(events, eq(eventAssignments.eventId, events.id))
      .where(assignmentConditions.length > 0 ? and(...assignmentConditions) : undefined),
    db
      .select({
        seatedBy: guests.seatedBy,
        totalPax: guests.totalPax,
      })
      .from(guests)
      .innerJoin(events, eq(guests.eventId, events.id))
      .where(and(...seatedConditions)),
  ]);

  const metricsMap = new Map<
    string,
    {
      assignedEventsCount: number;
      presentCount: number;
      lateCount: number;
      absentCount: number;
      unmarkedAttendanceCount: number;
      cancelledJobsCount: number;
      guestsSeatedCount: number;
      paxSeatedTotal: number;
    }
  >();

  for (const staff of staffUsers) {
    metricsMap.set(staff.id, {
      assignedEventsCount: 0,
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      unmarkedAttendanceCount: 0,
      cancelledJobsCount: 0,
      guestsSeatedCount: 0,
      paxSeatedTotal: 0,
    });
  }

  for (const a of assignmentRows) {
    const m = metricsMap.get(a.userId);
    if (!m) continue;
    if (a.status === 'cancelled') {
      m.cancelledJobsCount += 1;
    } else if (a.status === 'assigned') {
      m.assignedEventsCount += 1;
      if (a.attendanceStatus === 'present') m.presentCount += 1;
      else if (a.attendanceStatus === 'late') m.lateCount += 1;
      else if (a.attendanceStatus === 'absent') m.absentCount += 1;
      else m.unmarkedAttendanceCount += 1;
    }
  }

  for (const g of seatedRows) {
    if (!g.seatedBy) continue;
    const m = metricsMap.get(g.seatedBy);
    if (!m) continue;
    m.guestsSeatedCount += 1;
    m.paxSeatedTotal += g.totalPax;
  }

  const rows = staffUsers
    .map((staff) => {
      const m = metricsMap.get(staff.id)!;
      const markedTotal = m.presentCount + m.lateCount + m.absentCount;
      const attendanceRate =
        markedTotal > 0 ? Math.round(((m.presentCount + m.lateCount) / markedTotal) * 100) : null;

      return {
        userId: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        isActive: staff.isActive,
        photoUrl: staff.photoUrl,
        ...m,
        attendanceRate,
      };
    })
    .sort((a, b) => {
      if (b.assignedEventsCount !== a.assignedEventsCount) {
        return b.assignedEventsCount - a.assignedEventsCount;
      }
      if (b.guestsSeatedCount !== a.guestsSeatedCount) {
        return b.guestsSeatedCount - a.guestsSeatedCount;
      }
      return a.name.localeCompare(b.name);
    });

  const summary = {
    staffCount: rows.length,
    totalAssignedEvents: rows.reduce((sum, r) => sum + r.assignedEventsCount, 0),
    totalPresent: rows.reduce((sum, r) => sum + r.presentCount, 0),
    totalLate: rows.reduce((sum, r) => sum + r.lateCount, 0),
    totalAbsent: rows.reduce((sum, r) => sum + r.absentCount, 0),
    totalCancelledJobs: rows.reduce((sum, r) => sum + r.cancelledJobsCount, 0),
    totalGuestsSeated: rows.reduce((sum, r) => sum + r.guestsSeatedCount, 0),
  };

  if (wantsCsv(req)) {
    const csvRows = rows.map((r) => [
      r.name,
      r.username,
      r.role,
      r.isActive,
      r.assignedEventsCount,
      r.presentCount,
      r.lateCount,
      r.absentCount,
      r.unmarkedAttendanceCount,
      r.cancelledJobsCount,
      r.guestsSeatedCount,
      r.paxSeatedTotal,
      r.attendanceRate !== null ? r.attendanceRate : '',
    ]);

    sendCsv(
      res,
      `bridesmaid-performance-${from ?? 'all'}-${to ?? 'all'}.csv`,
      [
        'Staff Name',
        'Username',
        'Role',
        'Active',
        'Assigned Events',
        'Present',
        'Late',
        'Absent',
        'Unmarked',
        'Cancelled Jobs',
        'Guests Seated',
        'Total Pax Seated',
        'Attendance Rate (%)',
      ],
      csvRows
    );
    return;
  }

  res.json({
    filters: { from, to, role: roleParam },
    summary,
    rows,
  });
});
