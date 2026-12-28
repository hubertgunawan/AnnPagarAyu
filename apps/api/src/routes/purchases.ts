import {
  createPurchaseSchema,
  PURCHASE_TYPES,
  type PurchaseType,
  updatePurchaseSchema,
} from '@ann/shared';
import { and, desc, eq, ilike } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { assets, purchases } from '../db/schema.js';
import { HttpError, parseUuidParam } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const purchasesRouter = Router();

purchasesRouter.use(requireAuth, requireRole('admin'));

purchasesRouter.get('/', async (req, res) => {
  const typeParam = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const allPurchases = await db
    .select({
      id: purchases.id,
      type: purchases.type,
      name: purchases.name,
      amount: purchases.amount,
      quantity: purchases.quantity,
      purchaseDate: purchases.purchaseDate,
      notes: purchases.notes,
      createdBy: purchases.createdBy,
      createdAt: purchases.createdAt,
      linkedAssetId: assets.id,
      linkedAssetStatus: assets.status,
    })
    .from(purchases)
    .leftJoin(assets, eq(assets.purchaseId, purchases.id))
    .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt));

  const totals = {
    allAmount: allPurchases.reduce((sum, p) => sum + p.amount, 0),
    assetAmount: allPurchases.filter((p) => p.type === 'asset').reduce((sum, p) => sum + p.amount, 0),
    nonAssetAmount: allPurchases
      .filter((p) => p.type === 'non_asset')
      .reduce((sum, p) => sum + p.amount, 0),
    count: allPurchases.length,
  };

  const conditions = [];
  if (typeParam && (PURCHASE_TYPES as readonly string[]).includes(typeParam)) {
    conditions.push(eq(purchases.type, typeParam as PurchaseType));
  }
  if (search) {
    conditions.push(ilike(purchases.name, `%${search}%`));
  }

  const rows =
    conditions.length > 0
      ? await db
          .select({
            id: purchases.id,
            type: purchases.type,
            name: purchases.name,
            amount: purchases.amount,
            quantity: purchases.quantity,
            purchaseDate: purchases.purchaseDate,
            notes: purchases.notes,
            createdBy: purchases.createdBy,
            createdAt: purchases.createdAt,
            linkedAssetId: assets.id,
            linkedAssetStatus: assets.status,
          })
          .from(purchases)
          .leftJoin(assets, eq(assets.purchaseId, purchases.id))
          .where(and(...conditions))
          .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt))
      : allPurchases;

  res.json({ totals, purchases: rows });
});

purchasesRouter.post('/', async (req, res) => {
  const input = createPurchaseSchema.parse(req.body);

  const result = await db.transaction(async (tx) => {
    const [purchase] = await tx
      .insert(purchases)
      .values({
        type: input.type,
        name: input.name,
        amount: input.amount,
        quantity: input.quantity,
        purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : new Date(),
        notes: input.notes ?? null,
        createdBy: req.user!.sub,
      })
      .returning();

    let asset = null;
    if (input.type === 'asset' && input.createAsset) {
      const [createdAsset] = await tx
        .insert(assets)
        .values({
          purchaseId: purchase.id,
          name: input.name,
          quantity: input.quantity,
          status: 'available',
          notes: input.notes ?? null,
        })
        .returning();
      asset = createdAsset;
    }

    return { purchase, asset };
  });

  res.status(201).json(result);
});

purchasesRouter.patch('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'purchase ID');
  const input = updatePurchaseSchema.parse(req.body);

  const patch: Partial<typeof purchases.$inferInsert> = {};
  if (input.type !== undefined) patch.type = input.type;
  if (input.name !== undefined) patch.name = input.name;
  if (input.amount !== undefined) patch.amount = input.amount;
  if (input.quantity !== undefined) patch.quantity = input.quantity;
  if (input.purchaseDate !== undefined) patch.purchaseDate = new Date(input.purchaseDate);
  if (input.notes !== undefined) patch.notes = input.notes;

  const [updated] = await db
    .update(purchases)
    .set(patch)
    .where(eq(purchases.id, id))
    .returning();

  if (!updated) {
    throw new HttpError(404, 'Purchase not found');
  }

  res.json({ purchase: updated });
});

purchasesRouter.delete('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'purchase ID');
  const [deleted] = await db
    .delete(purchases)
    .where(eq(purchases.id, id))
    .returning({ id: purchases.id });

  if (!deleted) {
    throw new HttpError(404, 'Purchase not found');
  }

  res.json({ ok: true });
});
