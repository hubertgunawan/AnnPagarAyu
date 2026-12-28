import {
  ASSET_STATUSES,
  type AssetStatus,
  createAssetSchema,
  updateAssetSchema,
} from '@ann/shared';
import { and, desc, eq, ilike } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { assets, purchases } from '../db/schema.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const assetsRouter = Router();

assetsRouter.use(requireAuth, requireRole('admin'));

assetsRouter.get('/', async (req, res) => {
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const allAssets = await db
    .select({
      id: assets.id,
      purchaseId: assets.purchaseId,
      name: assets.name,
      quantity: assets.quantity,
      status: assets.status,
      notes: assets.notes,
      updatedAt: assets.updatedAt,
      purchaseName: purchases.name,
      purchaseAmount: purchases.amount,
      purchaseDate: purchases.purchaseDate,
    })
    .from(assets)
    .leftJoin(purchases, eq(assets.purchaseId, purchases.id))
    .orderBy(desc(assets.updatedAt));

  const summary = {
    available: allAssets.filter((a) => a.status === 'available').reduce((s, a) => s + a.quantity, 0),
    inUse: allAssets.filter((a) => a.status === 'in_use').reduce((s, a) => s + a.quantity, 0),
    broken: allAssets.filter((a) => a.status === 'broken').reduce((s, a) => s + a.quantity, 0),
    totalUnits: allAssets.reduce((s, a) => s + a.quantity, 0),
    totalItems: allAssets.length,
  };

  const conditions = [];
  if (statusParam && (ASSET_STATUSES as readonly string[]).includes(statusParam)) {
    conditions.push(eq(assets.status, statusParam as AssetStatus));
  }
  if (search) {
    conditions.push(ilike(assets.name, `%${search}%`));
  }

  const rows =
    conditions.length > 0
      ? await db
          .select({
            id: assets.id,
            purchaseId: assets.purchaseId,
            name: assets.name,
            quantity: assets.quantity,
            status: assets.status,
            notes: assets.notes,
            updatedAt: assets.updatedAt,
            purchaseName: purchases.name,
            purchaseAmount: purchases.amount,
            purchaseDate: purchases.purchaseDate,
          })
          .from(assets)
          .leftJoin(purchases, eq(assets.purchaseId, purchases.id))
          .where(and(...conditions))
          .orderBy(desc(assets.updatedAt))
      : allAssets;

  res.json({ summary, assets: rows });
});

assetsRouter.post('/', async (req, res) => {
  const input = createAssetSchema.parse(req.body);

  if (input.purchaseId) {
    const [purchase] = await db
      .select({ id: purchases.id })
      .from(purchases)
      .where(eq(purchases.id, input.purchaseId))
      .limit(1);
    if (!purchase) {
      throw new HttpError(404, 'Linked purchase was not found');
    }
  }

  const [created] = await db
    .insert(assets)
    .values({
      purchaseId: input.purchaseId ?? null,
      name: input.name,
      quantity: input.quantity,
      status: input.status,
      notes: input.notes ?? null,
    })
    .returning();

  res.status(201).json({ asset: created });
});

assetsRouter.patch('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'asset ID');
  const input = updateAssetSchema.parse(req.body);

  if (input.purchaseId) {
    const [purchase] = await db
      .select({ id: purchases.id })
      .from(purchases)
      .where(eq(purchases.id, input.purchaseId))
      .limit(1);
    if (!purchase) {
      throw new HttpError(404, 'Linked purchase was not found');
    }
  }

  const patch: Partial<typeof assets.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.quantity !== undefined) patch.quantity = input.quantity;
  if (input.status !== undefined) patch.status = input.status;
  if (input.purchaseId !== undefined) patch.purchaseId = input.purchaseId;
  if (input.notes !== undefined) patch.notes = input.notes;

  const [updated] = await db
    .update(assets)
    .set(patch)
    .where(eq(assets.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'Asset not found');
  }

  res.json({ asset: updated });
});

assetsRouter.delete('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'asset ID');
  const [deleted] = await db
    .delete(assets)
    .where(eq(assets.id, id))
    .returning({ id: assets.id });

  if (!deleted) {
    throw new HttpError(404, 'Asset not found');
  }

  res.json({ ok: true });
});
