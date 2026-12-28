import { createRestaurantSchema, updateRestaurantSchema } from '@ann/shared';
import { asc, eq, ilike, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { events, layouts, restaurants } from '../db/schema.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const restaurantsRouter = Router();

restaurantsRouter.use(requireAuth);

restaurantsRouter.get('/', requireRole('admin', 'leader'), async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const rows = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      address: restaurants.address,
      notes: restaurants.notes,
      createdAt: restaurants.createdAt,
      updatedAt: restaurants.updatedAt,
      eventCount: sql<number>`count(distinct ${events.id})`.mapWith(Number),
      layoutCount: sql<number>`count(distinct ${layouts.id})`.mapWith(Number),
    })
    .from(restaurants)
    .leftJoin(events, eq(events.restaurantId, restaurants.id))
    .leftJoin(layouts, eq(layouts.eventId, events.id))
    .where(search ? ilike(restaurants.name, `%${search}%`) : undefined)
    .groupBy(restaurants.id)
    .orderBy(asc(restaurants.name));

  res.json({
    restaurants: rows.map(({ layoutCount, ...rest }) => ({
      ...rest,
      eventCount: Number(rest.eventCount),
      hasPreviousLayout: Number(layoutCount) > 0,
    })),
  });
});

restaurantsRouter.post('/', requireRole('admin'), async (req, res) => {
  const input = createRestaurantSchema.parse(req.body);

  const [created] = await db
    .insert(restaurants)
    .values({
      name: input.name,
      address: input.address ?? null,
      notes: input.notes ?? null,
    })
    .returning();

  res.status(201).json({
    restaurant: { ...created, eventCount: 0, hasPreviousLayout: false },
  });
});

restaurantsRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'restaurant ID');
  const input = updateRestaurantSchema.parse(req.body);

  const patch: Partial<typeof restaurants.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.address !== undefined) patch.address = input.address;
  if (input.notes !== undefined) patch.notes = input.notes;

  const [updated] = await db
    .update(restaurants)
    .set(patch)
    .where(eq(restaurants.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'Restaurant not found');
  }

  res.json({ restaurant: updated });
});

restaurantsRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'restaurant ID');

  const [existing] = await db
    .select({ id: restaurants.id })
    .from(restaurants)
    .where(eq(restaurants.id, id))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'Restaurant not found');
  }

  const [linked] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(events)
    .where(eq(events.restaurantId, id));

  if (Number(linked?.count ?? 0) > 0) {
    throw new HttpError(
      409,
      'Cannot delete restaurant because it is linked to existing events'
    );
  }

  await db.delete(restaurants).where(eq(restaurants.id, id));
  res.json({ ok: true });
});
