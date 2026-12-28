import {
  createUserSchema,
  ROLES,
  type Role,
  updateUserSchema,
} from '@ann/shared';
import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { refreshTokens, users } from '../db/schema.js';
import { extractUploadFilename, getPgErrorCode, HttpError, parseUuidParam } from '../lib/http.js';
import { hashPassword } from '../lib/password.js';
import { storage } from '../lib/storage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { saveUploadedImage, singleImageUpload } from '../middleware/upload.js';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRole('admin'));

const publicUserColumns = {
  id: users.id,
  name: users.name,
  username: users.username,
  role: users.role,
  photoUrl: users.photoUrl,
  isActive: users.isActive,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

usersRouter.get('/', async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const roleParam = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const activeParam = typeof req.query.active === 'string' ? req.query.active.trim() : '';

  const conditions = [];
  if (search) {
    conditions.push(or(ilike(users.name, `%${search}%`), ilike(users.username, `%${search}%`)));
  }
  if (roleParam && (ROLES as readonly string[]).includes(roleParam)) {
    conditions.push(eq(users.role, roleParam as Role));
  }
  if (activeParam === 'true') {
    conditions.push(eq(users.isActive, true));
  } else if (activeParam === 'false') {
    conditions.push(eq(users.isActive, false));
  }

  const rows = await db
    .select(publicUserColumns)
    .from(users)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(users.createdAt));

  res.json({ users: rows });
});

usersRouter.post('/', async (req, res) => {
  const input = createUserSchema.parse(req.body);
  const passwordHash = await hashPassword(input.password);

  let created;
  try {
    const [row] = await db
      .insert(users)
      .values({
        name: input.name,
        username: input.username,
        passwordHash,
        role: input.role,
        isActive: input.isActive ?? true,
      })
      .returning(publicUserColumns);
    created = row;
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new HttpError(409, 'Username is already taken');
    }
    throw err;
  }

  res.status(201).json({ user: created });
});

usersRouter.patch('/:id', async (req, res) => {
  const id = parseUuidParam(req.params.id, 'user ID');
  const input = updateUserSchema.parse(req.body);

  if (id === req.user!.sub) {
    if (input.isActive === false) {
      throw new HttpError(400, 'You cannot deactivate your own admin account');
    }
    if (input.role && input.role !== 'admin') {
      throw new HttpError(400, 'You cannot change your own admin role');
    }
  }

  let updated;
  try {
    updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);

      if (!existing) {
        throw new HttpError(404, 'User not found');
      }

      const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.username !== undefined) patch.username = input.username;
      if (input.role !== undefined) patch.role = input.role;
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      if (input.password !== undefined) {
        patch.passwordHash = await hashPassword(input.password);
      }

      const [row] = await tx
        .update(users)
        .set(patch)
        .where(eq(users.id, id))
        .returning(publicUserColumns);

      // Revoke active sessions immediately when deactivating an account or resetting password.
      if (input.isActive === false || input.password !== undefined) {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.userId, id), isNull(refreshTokens.revokedAt)));
      }

      return row;
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new HttpError(409, 'Username is already taken');
    }
    throw err;
  }

  res.json({ user: updated });
});

usersRouter.post('/:id/avatar', singleImageUpload('avatar'), async (req, res) => {
  const id = parseUuidParam(req.params.id, 'user ID');
  if (!req.file) {
    throw new HttpError(400, 'Avatar image file is required');
  }

  const [existing] = await db
    .select({ id: users.id, photoUrl: users.photoUrl })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  if (!existing) {
    throw new HttpError(404, 'User not found');
  }

  const saved = await saveUploadedImage('avatars', req.file);
  let updated;
  try {
    const [row] = await db
      .update(users)
      .set({ photoUrl: saved.url, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning(publicUserColumns);
    updated = row;
  } catch (err) {
    await storage.delete('avatars', saved.filename).catch(() => undefined);
    throw err;
  }

  const oldFilename = extractUploadFilename(existing.photoUrl, 'avatars');
  if (oldFilename) {
    await storage.delete('avatars', oldFilename).catch(() => undefined);
  }

  res.json({ user: updated });
});
