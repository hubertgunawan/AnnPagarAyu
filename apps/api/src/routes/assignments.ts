import {
  type AssignmentStatus,
  createAssignmentSchema,
  getTodayWIBRangeUtc,
  updateAssignmentSchema,
} from '@ann/shared';
import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { eventAssignments, events, restaurants, users } from '../db/schema.js';
import { getPgErrorCode, HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const eventAssignmentsRouter = Router({ mergeParams: true });
export const eventBookRouter = Router({ mergeParams: true });
export const assignmentsRouter = Router();

eventAssignmentsRouter.use(requireAuth);
eventBookRouter.use(requireAuth);
assignmentsRouter.use(requireAuth);

const STATUS_PRIORITY: Record<AssignmentStatus, number> = {
  booked: 0,
  assigned: 1,
  closed: 2,
  cancelled: 3,
};

export interface StaffingSummary {
  target: number;
  assignedCount: number;
  bookedCount: number;
  cancelledCount: number;
  state: 'understaffed' | 'exact' | 'overstaffed';
  difference: number;
}

async function computeStaffing(eventId: string, bridesmaidTotal: number): Promise<StaffingSummary> {
  const [counts] = await db
    .select({
      assignedCount:
        sql<number>`count(*) filter (where ${eventAssignments.status} = 'assigned')`.mapWith(
          Number
        ),
      bookedCount:
        sql<number>`count(*) filter (where ${eventAssignments.status} = 'booked')`.mapWith(Number),
      cancelledCount:
        sql<number>`count(*) filter (where ${eventAssignments.status} = 'cancelled')`.mapWith(
          Number
        ),
    })
    .from(eventAssignments)
    .where(eq(eventAssignments.eventId, eventId));

  const assignedCount = Number(counts?.assignedCount ?? 0);
  const bookedCount = Number(counts?.bookedCount ?? 0);
  const cancelledCount = Number(counts?.cancelledCount ?? 0);
  const difference = assignedCount - bridesmaidTotal;

  let state: StaffingSummary['state'] = 'exact';
  if (difference < 0) state = 'understaffed';
  else if (difference > 0) state = 'overstaffed';

  return {
    target: bridesmaidTotal,
    assignedCount,
    bookedCount,
    cancelledCount,
    state,
    difference,
  };
}

async function getEventInfo(eventId: string) {
  const [event] = await db
    .select({
      id: events.id,
      type: events.type,
      name: events.name,
      restaurantId: events.restaurantId,
      restaurantName: restaurants.name,
      eventAt: events.eventAt,
      bridesmaidTotal: events.bridesmaidTotal,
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

async function getEnrichedAssignment(id: string) {
  const [row] = await db
    .select({
      id: eventAssignments.id,
      eventId: eventAssignments.eventId,
      userId: eventAssignments.userId,
      userName: users.name,
      username: users.username,
      userRole: users.role,
      userPhotoUrl: users.photoUrl,
      userIsActive: users.isActive,
      status: eventAssignments.status,
      attendanceStatus: eventAssignments.attendanceStatus,
      requestedAt: eventAssignments.requestedAt,
      assignedAt: eventAssignments.assignedAt,
      cancelledAt: eventAssignments.cancelledAt,
      cancelReason: eventAssignments.cancelReason,
      updatedAt: eventAssignments.updatedAt,
    })
    .from(eventAssignments)
    .innerJoin(users, eq(eventAssignments.userId, users.id))
    .where(eq(eventAssignments.id, id))
    .limit(1);

  return row ?? null;
}

// POST /api/events/:eventId/book — Bridesmaid/leader/admin booking request queue entry
eventBookRouter.post('/', async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const userId = req.user!.sub;

  const event = await getEventInfo(eventId);
  const { startUtc } = getTodayWIBRangeUtc();

  if (event.eventAt < startUtc || event.status !== 'open') {
    throw new HttpError(409, 'This event is closed for booking requests');
  }

  const [existing] = await db
    .select({ id: eventAssignments.id, status: eventAssignments.status })
    .from(eventAssignments)
    .where(and(eq(eventAssignments.eventId, eventId), eq(eventAssignments.userId, userId)))
    .limit(1);

  if (existing) {
    const messages: Record<AssignmentStatus, string> = {
      booked: 'You have already requested a slot for this event',
      assigned: 'You are already assigned to this event',
      closed: 'Your booking request for this event was closed',
      cancelled: 'Your previous assignment for this event was cancelled',
    };
    throw new HttpError(409, messages[existing.status]);
  }

  const now = new Date();
  let created;
  try {
    const [row] = await db
      .insert(eventAssignments)
      .values({
        eventId,
        userId,
        status: 'booked',
        requestedAt: now,
        updatedAt: now,
      })
      .returning();
    created = row;
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new HttpError(409, 'You have already submitted a request for this event');
    }
    throw err;
  }

  res.status(201).json({ assignment: created });
});

// GET /api/events/:eventId/assignments — Booked-first list + staffing warnings
eventAssignmentsRouter.get('/', requireRole('admin', 'leader'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const event = await getEventInfo(eventId);

  const [rows, staffing] = await Promise.all([
    db
      .select({
        id: eventAssignments.id,
        eventId: eventAssignments.eventId,
        userId: eventAssignments.userId,
        userName: users.name,
        username: users.username,
        userRole: users.role,
        userPhotoUrl: users.photoUrl,
        userIsActive: users.isActive,
        status: eventAssignments.status,
        attendanceStatus: eventAssignments.attendanceStatus,
        requestedAt: eventAssignments.requestedAt,
        assignedAt: eventAssignments.assignedAt,
        cancelledAt: eventAssignments.cancelledAt,
        cancelReason: eventAssignments.cancelReason,
        updatedAt: eventAssignments.updatedAt,
      })
      .from(eventAssignments)
      .innerJoin(users, eq(eventAssignments.userId, users.id))
      .where(eq(eventAssignments.eventId, eventId)),
    computeStaffing(eventId, event.bridesmaidTotal),
  ]);

  rows.sort((a, b) => {
    const prioDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (prioDiff !== 0) return prioDiff;

    if (a.status === 'booked') {
      return (a.requestedAt?.getTime() ?? 0) - (b.requestedAt?.getTime() ?? 0);
    }
    if (a.status === 'assigned') {
      return (a.assignedAt?.getTime() ?? 0) - (b.assignedAt?.getTime() ?? 0);
    }
    return b.updatedAt.getTime() - a.updatedAt.getTime();
  });

  let availableStaff: Array<{
    id: string;
    name: string;
    username: string;
    role: string;
    photoUrl: string | null;
  }> = [];

  if (req.user!.role === 'admin') {
    const existingUserIds = rows.map((row) => row.userId);
    const staffConditions = [
      eq(users.isActive, true),
      inArray(users.role, ['bridesmaid', 'leader']),
    ];
    if (existingUserIds.length > 0) {
      staffConditions.push(notInArray(users.id, existingUserIds));
    }

    availableStaff = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        photoUrl: users.photoUrl,
      })
      .from(users)
      .where(and(...staffConditions))
      .orderBy(asc(users.name));
  }

  res.json({ event, staffing, assignments: rows, availableStaff });
});

// POST /api/events/:eventId/assignments — Direct admin assignment (non-blocking on target count)
eventAssignmentsRouter.post('/', requireRole('admin'), async (req, res) => {
  const eventId = parseUuidParam((req.params as { eventId: string }).eventId, 'event ID');
  const input = createAssignmentSchema.parse(req.body);
  const event = await getEventInfo(eventId);

  if (event.status === 'cancelled') {
    throw new HttpError(409, 'Cannot assign staff to a cancelled event');
  }

  const [staff] = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);

  if (!staff) {
    throw new HttpError(404, 'Staff user not found');
  }
  if (!staff.isActive) {
    throw new HttpError(400, 'Inactive users cannot be assigned to events');
  }
  if (staff.role !== 'bridesmaid' && staff.role !== 'leader') {
    throw new HttpError(400, 'Only bridesmaid or leader accounts can be assigned');
  }

  const [existing] = await db
    .select({ id: eventAssignments.id, status: eventAssignments.status })
    .from(eventAssignments)
    .where(and(eq(eventAssignments.eventId, eventId), eq(eventAssignments.userId, input.userId)))
    .limit(1);

  const now = new Date();
  let assignmentId: string;
  let httpStatus = 201;

  if (existing) {
    if (existing.status === 'assigned') {
      throw new HttpError(409, 'Staff member is already assigned to this event');
    }
    if (existing.status === 'cancelled') {
      throw new HttpError(409, 'Cannot overwrite a cancelled assignment record');
    }

    await db
      .update(eventAssignments)
      .set({
        status: 'assigned',
        assignedAt: now,
        updatedAt: now,
      })
      .where(eq(eventAssignments.id, existing.id));

    assignmentId = existing.id;
    httpStatus = 200;
  } else {
    const [created] = await db
      .insert(eventAssignments)
      .values({
        eventId,
        userId: input.userId,
        status: 'assigned',
        assignedAt: now,
        updatedAt: now,
      })
      .returning({ id: eventAssignments.id });
    assignmentId = created.id;
  }

  const [assignment, staffing] = await Promise.all([
    getEnrichedAssignment(assignmentId),
    computeStaffing(eventId, event.bridesmaidTotal),
  ]);

  res.status(httpStatus).json({ assignment, staffing });
});

// PATCH /api/assignments/:id — Admin status/cancel transitions + Admin/Leader attendance marking
assignmentsRouter.patch('/:id', requireRole('admin', 'leader'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'assignment ID');
  const input = updateAssignmentSchema.parse(req.body);

  if (req.user!.role === 'leader' && (input.status !== undefined || input.cancelReason !== undefined)) {
    throw new HttpError(403, 'Only administrators can change assignment status');
  }

  const [existing] = await db
    .select({
      assignment: eventAssignments,
      bridesmaidTotal: events.bridesmaidTotal,
    })
    .from(eventAssignments)
    .innerJoin(events, eq(eventAssignments.eventId, events.id))
    .where(eq(eventAssignments.id, id))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Assignment not found');
  }

  const current = existing.assignment;

  // Preserve cancelled rows for bridesmaid performance history.
  if (current.status === 'cancelled' && input.status !== undefined && input.status !== 'cancelled') {
    throw new HttpError(
      409,
      'Cancelled assignments are preserved for performance reporting and cannot be reactivated'
    );
  }

  const effectiveStatus = input.status ?? current.status;
  if (input.attendanceStatus !== undefined && effectiveStatus !== 'assigned') {
    throw new HttpError(400, 'Attendance can only be marked for assigned staff');
  }

  const now = new Date();
  const patch: Partial<typeof eventAssignments.$inferInsert> = { updatedAt: now };

  if (input.status !== undefined) {
    patch.status = input.status;
    if (input.status === 'assigned') {
      patch.assignedAt = current.assignedAt ?? now;
    } else if (input.status === 'cancelled') {
      patch.cancelledAt = current.cancelledAt ?? now;
      patch.cancelReason = input.cancelReason ?? current.cancelReason ?? null;
    }
  } else if (input.cancelReason !== undefined && current.status === 'cancelled') {
    patch.cancelReason = input.cancelReason;
  }

  if (input.attendanceStatus !== undefined) {
    patch.attendanceStatus = input.attendanceStatus;
  }

  await db.update(eventAssignments).set(patch).where(eq(eventAssignments.id, id));

  const [assignment, staffing] = await Promise.all([
    getEnrichedAssignment(id),
    computeStaffing(current.eventId, existing.bridesmaidTotal),
  ]);

  res.json({ assignment, staffing });
});
