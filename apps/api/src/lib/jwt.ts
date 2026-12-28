import crypto from 'node:crypto';
import type { AuthUser, Role } from '@ann/shared';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const REFRESH_COOKIE_NAME = 'ann_refresh_token';
export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  username: string;
  name: string;
}

export function signAccessToken(user: Pick<AuthUser, 'id' | 'role' | 'username' | 'name'>): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    role: user.role,
    username: user.username,
    name: user.name,
  };
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET);
  if (typeof decoded === 'string' || !decoded.sub || !decoded.role) {
    throw new Error('Invalid access token payload');
  }
  return decoded as AccessTokenPayload;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

export function hashRefreshToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', config.JWT_REFRESH_SECRET)
    .update(rawToken)
    .digest('hex');
}

function getRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

export function setRefreshCookie(res: Response, rawToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, getRefreshCookieOptions());
}

export function clearRefreshCookie(res: Response): void {
  const { maxAge: _maxAge, ...rest } = getRefreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, rest);
}
