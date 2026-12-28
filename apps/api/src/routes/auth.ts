import { type AuthUser, loginSchema } from '@ann/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db/index.js';
import { refreshTokens, users } from '../db/schema.js';
import {
  clearRefreshCookie,
  generateRefreshToken,
  hashRefreshToken,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
  setRefreshCookie,
  signAccessToken,
} from '../lib/jwt.js';
import { verifyPassword } from '../lib/password.js';
import { requireAuth } from '../middleware/auth.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait and try again.' },
});

function toAuthUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    photoUrl: row.photoUrl,
  };
}

authRouter.post('/login', loginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);

  if (!user || !user.isActive) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  const rawRefresh = generateRefreshToken();
  const tokenHash = hashRefreshToken(rawRefresh);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash,
    expiresAt,
  });

  const authUser = toAuthUser(user);
  const accessToken = signAccessToken(authUser);

  setRefreshCookie(res, rawRefresh);
  res.json({ accessToken, user: authUser });
});

authRouter.post('/refresh', async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof rawToken !== 'string' || !rawToken) {
    res.status(401).json({ error: 'Missing refresh token' });
    return;
  }

  const currentHash = hashRefreshToken(rawToken);
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, currentHash),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, now)
        )
      )
      .limit(1);

    if (!existing) return null;

    const [user] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, existing.userId), eq(users.isActive, true)))
      .limit(1);

    // Revoke the consumed token even if user was deactivated.
    await tx
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(eq(refreshTokens.id, existing.id));

    if (!user) return null;

    const nextRawRefresh = generateRefreshToken();
    const nextHash = hashRefreshToken(nextRawRefresh);
    const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await tx.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: nextHash,
      expiresAt: nextExpiresAt,
    });

    return { user: toAuthUser(user), nextRawRefresh };
  });

  if (!result) {
    clearRefreshCookie(res);
    res.status(401).json({ error: 'Invalid or expired refresh token' });
    return;
  }

  setRefreshCookie(res, result.nextRawRefresh);
  res.json({
    accessToken: signAccessToken(result.user),
    user: result.user,
  });
});

authRouter.post('/logout', async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof rawToken === 'string' && rawToken) {
    const tokenHash = hashRefreshToken(rawToken);
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));
  }

  clearRefreshCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, req.user!.sub), eq(users.isActive, true)))
    .limit(1);

  if (!user) {
    res.status(401).json({ error: 'Account not found or inactive' });
    return;
  }

  res.json({ user: toAuthUser(user) });
});
