import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { formatIDR, formatWIB, getTodayWIBRangeUtc } from '@ann/shared';
import { createApp } from '../app.js';
import { pool } from '../db/index.js';
import { LocalDiskStorage } from '../lib/storage.js';

async function verifyFormatters() {
  assert.equal(formatIDR(1500000), 'Rp 1.500.000');
  assert.equal(formatIDR(0), 'Rp 0');
  assert.equal(formatIDR(-500000), '-Rp 500.000');

  const sample = new Date('2026-12-28T16:59:00.000Z');
  assert.ok(formatWIB(sample).endsWith('WIB'));

  // 2026-12-28T17:30Z is already 2026-12-29 00:30 WIB.
  const range = getTodayWIBRangeUtc(new Date('2026-12-28T17:30:00.000Z'));
  assert.equal(range.dateWIB, '2026-12-29');
  assert.equal(range.startUtc.toISOString(), '2026-12-28T17:00:00.000Z');
  assert.equal(range.endUtc.toISOString(), '2026-12-29T17:00:00.000Z');
  console.log('PASS: shared IDR & WIB formatters');
}

async function verifyStorage() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ann-storage-test-'));
  try {
    const store = new LocalDiskStorage(tempRoot);
    await store.ensureBuckets();

    assert.throws(() => store.resolvePath('cms', '../secret.txt'));
    assert.throws(() => store.resolvePath('cms', '..\\secret.txt'));
    assert.throws(() => store.resolvePath('unknown', 'file.png'));

    await assert.rejects(() =>
      store.save({ bucket: 'cms', mimeType: 'application/pdf', data: Buffer.from('x') })
    );

    const saved = await store.save({
      bucket: 'cms',
      mimeType: 'image/png',
      data: Buffer.from('png-stub'),
    });
    assert.ok(saved.url.startsWith('/api/uploads/cms/'));
    await store.delete('cms', saved.filename);
    console.log('PASS: local disk storage validation & traversal guards');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

function extractCookie(setCookieHeaders: string[], name: string): string {
  const match = setCookieHeaders.find((h) => h.startsWith(`${name}=`));
  assert.ok(match, `Expected cookie ${name}`);
  return match.split(';')[0];
}

async function verifyAuthFlow() {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = (await health.json()) as { status: string; timeWIB: string };
    assert.equal(healthBody.status, 'ok');
    assert.ok(healthBody.timeWIB.endsWith('WIB'));

    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    assert.equal(loginRes.status, 200);
    const firstCookie = extractCookie(loginRes.headers.getSetCookie(), 'ann_refresh_token');
    const loginBody = (await loginRes.json()) as {
      accessToken: string;
      user: { username: string; role: string };
    };
    assert.equal(loginBody.user.username, 'admin');
    assert.equal(loginBody.user.role, 'admin');

    const meRes = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(meRes.status, 200);

    const refreshRes = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: firstCookie },
    });
    assert.equal(refreshRes.status, 200);
    const secondCookie = extractCookie(refreshRes.headers.getSetCookie(), 'ann_refresh_token');
    assert.notEqual(secondCookie, firstCookie);

    const replayRes = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: firstCookie },
    });
    assert.equal(replayRes.status, 401);

    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: secondCookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: secondCookie },
    });
    assert.equal(afterLogout.status, 401);

    console.log('PASS: live auth login, me, refresh rotation, replay rejection & logout');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  try {
    await verifyFormatters();
    await verifyStorage();
    await verifyAuthFlow();
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Phase 1 verification failed:', err);
  process.exit(1);
});
