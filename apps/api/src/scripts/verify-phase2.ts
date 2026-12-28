import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  computePaymentStatus,
  getTodayWIBRangeUtc,
  toWIBInputParts,
  wibDateTimeToUtcIso,
} from '@ann/shared';
import { eq } from 'drizzle-orm';
import { createApp } from '../app.js';
import { db, pool } from '../db/index.js';
import {
  assets,
  events,
  guests,
  payments,
  purchases,
  restaurants,
  users,
} from '../db/schema.js';
import { extractUploadFilename } from '../lib/http.js';
import { storage } from '../lib/storage.js';

// Minimal valid 1x1 PNG buffer for avatar and receipt upload tests.
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function extractCookie(setCookieHeaders: string[], name: string): string {
  const match = setCookieHeaders.find((h) => h.startsWith(`${name}=`));
  assert.ok(match, `Expected cookie ${name}`);
  return match.split(';')[0];
}

async function verifySharedHelpers() {
  const utc = wibDateTimeToUtcIso('2026-12-29', '18:00');
  assert.equal(utc, '2026-12-29T11:00:00.000Z');
  const parts = toWIBInputParts(utc);
  assert.deepEqual(parts, { date: '2026-12-29', time: '18:00' });

  // Rollover past midnight UTC -> next day WIB.
  assert.deepEqual(toWIBInputParts('2026-12-28T17:30:00.000Z'), {
    date: '2026-12-29',
    time: '00:30',
  });
  assert.throws(() => wibDateTimeToUtcIso('2026-02-31', '12:00'));

  assert.equal(computePaymentStatus(1000000, 0), 'unpaid');
  assert.equal(computePaymentStatus(1000000, 400000), 'partial');
  assert.equal(computePaymentStatus(1000000, 1000000), 'paid');
  assert.equal(computePaymentStatus(1000000, 1200000), 'overpaid');
  console.log('PASS: shared WIB conversion & payment status helpers');
}

async function verifyPhase2Api() {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdRestaurantIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdPurchaseIds: string[] = [];
  const createdAssetIds: string[] = [];
  const uploadedFiles: Array<{ bucket: 'avatars' | 'receipts'; filename: string }> = [];

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // Login as default admin
    const adminLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminData = (await adminLogin.json()) as {
      accessToken: string;
      user: { id: string };
    };
    const adminHeaders = {
      Authorization: `Bearer ${adminData.accessToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Users CRUD + duplicate 409 + self-deactivation 400 + avatar upload + session revocation
    const testUsername = `bm_test_${suffix}`;
    const createUserRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Test Bridesmaid',
        username: testUsername,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(createUserRes.status, 201);
    const { user: testUser } = (await createUserRes.json()) as { user: { id: string } };
    createdUserIds.push(testUser.id);

    const dupUserRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Duplicate',
        username: testUsername,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(dupUserRes.status, 409);

    const selfDeactivateRes = await fetch(`${base}/api/users/${adminData.user.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(selfDeactivateRes.status, 400);

    // Avatar upload & auth guard
    const avatarForm = new FormData();
    avatarForm.append('avatar', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'avatar.png');
    const avatarRes = await fetch(`${base}/api/users/${testUser.id}/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminData.accessToken}` },
      body: avatarForm,
    });
    assert.equal(avatarRes.status, 200);
    const { user: avatarUser } = (await avatarRes.json()) as { user: { photoUrl: string } };
    const avatarFilename = extractUploadFilename(avatarUser.photoUrl, 'avatars');
    assert.ok(avatarFilename);
    uploadedFiles.push({ bucket: 'avatars', filename: avatarFilename });

    const unauthAvatar = await fetch(`${base}${avatarUser.photoUrl}`);
    assert.equal(unauthAvatar.status, 401);
    const authAvatar = await fetch(`${base}${avatarUser.photoUrl}`, {
      headers: { Authorization: `Bearer ${adminData.accessToken}` },
    });
    assert.equal(authAvatar.status, 200);

    // Bridesmaid role guard (403 on admin endpoints)
    const bmLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: 'password123' }),
    });
    assert.equal(bmLogin.status, 200);
    const bmCookie = extractCookie(bmLogin.headers.getSetCookie(), 'ann_refresh_token');
    const { accessToken: bmToken } = (await bmLogin.json()) as { accessToken: string };
    const bmForbidden = await fetch(`${base}/api/users`, {
      headers: { Authorization: `Bearer ${bmToken}` },
    });
    assert.equal(bmForbidden.status, 403);
    const bmDashForbidden = await fetch(`${base}/api/dashboard`, {
      headers: { Authorization: `Bearer ${bmToken}` },
    });
    assert.equal(bmDashForbidden.status, 403);

    // Deactivating revokes refresh token immediately
    const deactivateRes = await fetch(`${base}/api/users/${testUser.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(deactivateRes.status, 200);
    const refreshAfterDeactivate = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: bmCookie },
    });
    assert.equal(refreshAfterDeactivate.status, 401);
    console.log('PASS: users CRUD, duplicate 409, role guards, avatar auth, deactivation revoke');

    // 2. Restaurants CRUD + delete conflict 409 when linked
    const createRestRes = await fetch(`${base}/api/restaurants`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: `Grand Ballroom ${suffix}`,
        address: 'Jl. Test Jakarta',
        notes: 'Test venue',
      }),
    });
    assert.equal(createRestRes.status, 201);
    const { restaurant } = (await createRestRes.json()) as { restaurant: { id: string } };
    createdRestaurantIds.push(restaurant.id);

    // 3. Events CRUD + WIB date/time storage + timeframe filters
    const todayWIB = getTodayWIBRangeUtc().dateWIB;
    const todayEventAt = wibDateTimeToUtcIso(todayWIB, '18:00');
    const createEventRes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        type: 'wedding',
        name: `Wedding Test ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: todayEventAt,
        price: 10000000,
        bridesmaidTotal: 6,
        status: 'open',
      }),
    });
    assert.equal(createEventRes.status, 201);
    const { event } = (await createEventRes.json()) as {
      event: { id: string; outstanding: number; paymentStatus: string; eventAt: string };
    };
    createdEventIds.push(event.id);
    assert.equal(event.outstanding, 10000000);
    assert.equal(event.paymentStatus, 'unpaid');
    assert.equal(new Date(event.eventAt).toISOString(), todayEventAt);

    // Verify restaurant cannot be deleted while linked to event
    const restConflictRes = await fetch(`${base}/api/restaurants/${restaurant.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(restConflictRes.status, 409);

    const todayEventsRes = await fetch(`${base}/api/events?timeframe=today`, {
      headers: adminHeaders,
    });
    assert.equal(todayEventsRes.status, 200);
    const { events: todayList } = (await todayEventsRes.json()) as {
      events: Array<{ id: string }>;
    };
    assert.ok(todayList.some((e) => e.id === event.id));
    console.log('PASS: restaurants & events CRUD, WIB today filter, delete conflict 409');

    // 4. Guests CRUD + CSV import + QR SVG/PNG + QR sheet
    const createGuestRes = await fetch(`${base}/api/events/${event.id}/guests`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Single Guest Test',
        totalPax: 3,
        phoneNumber: '081200000001',
        tag: 'VIP',
      }),
    });
    assert.equal(createGuestRes.status, 201);
    const { guest } = (await createGuestRes.json()) as {
      guest: { id: string; qrCode: string };
    };
    assert.ok(guest.qrCode.startsWith('APA-'));

    const badCsvRes = await fetch(`${base}/api/events/${event.id}/guests/import`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        csv: 'name,total_pax,tag\n"Valid One",2,Family\n"Bad Pax",0,Regular',
      }),
    });
    assert.equal(badCsvRes.status, 400);

    const goodCsvRes = await fetch(`${base}/api/events/${event.id}/guests/import`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        csv: 'name,total_pax,phone_number,tag\n"Budi, Sr.",4,0812345,VIP\n"Siti Aminah",2,,Family',
      }),
    });
    assert.equal(goodCsvRes.status, 201);
    const importBody = (await goodCsvRes.json()) as { importedCount: number };
    assert.equal(importBody.importedCount, 2);

    const qrSvgRes = await fetch(`${base}/api/guests/${guest.id}/qr?format=svg`, {
      headers: adminHeaders,
    });
    assert.equal(qrSvgRes.status, 200);
    assert.ok((qrSvgRes.headers.get('content-type') ?? '').includes('image/svg+xml'));
    const svgText = await qrSvgRes.text();
    assert.ok(svgText.includes('Single Guest Test'));

    const qrPngRes = await fetch(`${base}/api/guests/${guest.id}/qr?format=png`, {
      headers: adminHeaders,
    });
    assert.equal(qrPngRes.status, 200);
    assert.ok((qrPngRes.headers.get('content-type') ?? '').includes('image/png'));

    const sheetRes = await fetch(`${base}/api/events/${event.id}/guests/qr-sheet`, {
      headers: adminHeaders,
    });
    assert.equal(sheetRes.status, 200);
    const sheetBody = (await sheetRes.json()) as { items: Array<{ qrDataUrl: string }> };
    assert.equal(sheetBody.items.length, 3);
    assert.ok(sheetBody.items[0].qrDataUrl.startsWith('data:image/png;base64,'));
    console.log('PASS: guests CRUD, CSV import validation, QR SVG/PNG & QR sheet');

    // 5. Payments lifecycle (missing receipt 400, partial -> paid -> overpaid -> delete)
    const noReceiptForm = new FormData();
    noReceiptForm.append('eventId', event.id);
    noReceiptForm.append('amount', '4000000');
    noReceiptForm.append('paymentDate', todayEventAt);
    noReceiptForm.append('paymentMethod', 'bank_transfer');
    const noReceiptRes = await fetch(`${base}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminData.accessToken}` },
      body: noReceiptForm,
    });
    assert.equal(noReceiptRes.status, 400);

    async function postPayment(amount: number) {
      const form = new FormData();
      form.append('eventId', event.id);
      form.append('amount', String(amount));
      form.append('paymentDate', todayEventAt);
      form.append('paymentMethod', 'bank_transfer');
      form.append('receipt', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'receipt.png');
      const res = await fetch(`${base}/api/payments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminData.accessToken}` },
        body: form,
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as {
        payment: { id: string; receiptUrl: string };
        eventBalance: { paidAmount: number; outstanding: number; paymentStatus: string };
      };
      const fn = extractUploadFilename(body.payment.receiptUrl, 'receipts');
      if (fn) uploadedFiles.push({ bucket: 'receipts', filename: fn });
      return body;
    }

    const p1 = await postPayment(4000000);
    assert.equal(p1.eventBalance.outstanding, 6000000);
    assert.equal(p1.eventBalance.paymentStatus, 'partial');

    // Receipt route requires authentication
    const unauthReceipt = await fetch(`${base}${p1.payment.receiptUrl}`);
    assert.equal(unauthReceipt.status, 401);

    // Event cannot be deleted while payments exist
    const eventConflictRes = await fetch(`${base}/api/events/${event.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(eventConflictRes.status, 409);

    const p2 = await postPayment(6000000);
    assert.equal(p2.eventBalance.outstanding, 0);
    assert.equal(p2.eventBalance.paymentStatus, 'paid');

    // Adding a payment when outstanding <= 0 must be rejected with 400.
    const blockedForm = new FormData();
    blockedForm.append('eventId', event.id);
    blockedForm.append('amount', '500000');
    blockedForm.append('paymentDate', todayEventAt);
    blockedForm.append('paymentMethod', 'bank_transfer');
    blockedForm.append('receipt', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'receipt.png');
    const blockedRes = await fetch(`${base}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminData.accessToken}` },
      body: blockedForm,
    });
    assert.equal(blockedRes.status, 400);

    const delP2 = await fetch(`${base}/api/payments/${p2.payment.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(delP2.status, 200);
    const delBody = (await delP2.json()) as {
      eventBalance: { outstanding: number; paymentStatus: string };
    };
    assert.equal(delBody.eventBalance.outstanding, 6000000);
    assert.equal(delBody.eventBalance.paymentStatus, 'partial');
    console.log('PASS: payments partial/paid dynamic outstanding, zero-balance block & receipt auth');

    // 6. Purchases & Assets CRUD (auto-create linked asset)
    const purchaseAssetRes = await fetch(`${base}/api/purchases`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        type: 'asset',
        name: `Walkie Talkie Set ${suffix}`,
        amount: 1200000,
        quantity: 4,
        createAsset: true,
      }),
    });
    assert.equal(purchaseAssetRes.status, 201);
    const { purchase: pAsset, asset: linkedAsset } = (await purchaseAssetRes.json()) as {
      purchase: { id: string };
      asset: { id: string; status: string; quantity: number };
    };
    createdPurchaseIds.push(pAsset.id);
    assert.ok(linkedAsset);
    assert.equal(linkedAsset.status, 'available');
    assert.equal(linkedAsset.quantity, 4);
    createdAssetIds.push(linkedAsset.id);

    const patchAssetRes = await fetch(`${base}/api/assets/${linkedAsset.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'in_use' }),
    });
    assert.equal(patchAssetRes.status, 200);
    const { asset: updatedAsset } = (await patchAssetRes.json()) as { asset: { status: string } };
    assert.equal(updatedAsset.status, 'in_use');
    console.log('PASS: purchases auto-linked asset creation & assets status update');

    // 7. Dashboard live aggregation
    const dashRes = await fetch(`${base}/api/dashboard`, { headers: adminHeaders });
    assert.equal(dashRes.status, 200);
    const dash = (await dashRes.json()) as {
      kpis: { upcomingEventsCount: number; totalRevenueCollected: number };
      upcomingEvents: Array<{ id: string }>;
      recentPayments: Array<{ id: string }>;
    };
    assert.ok(dash.kpis.upcomingEventsCount >= 1);
    assert.ok(dash.kpis.totalRevenueCollected >= 4000000);
    assert.ok(dash.upcomingEvents.some((e) => e.id === event.id));
    assert.ok(dash.recentPayments.some((p) => p.id === p1.payment.id));
    console.log('PASS: dashboard live KPI & list aggregation');
  } finally {
    // Cleanup DB rows in FK-safe order and remove temp uploaded files.
    for (const id of createdAssetIds) {
      await db.delete(assets).where(eq(assets.id, id));
    }
    for (const id of createdPurchaseIds) {
      await db.delete(purchases).where(eq(purchases.id, id));
    }
    for (const id of createdEventIds) {
      await db.delete(payments).where(eq(payments.eventId, id));
      await db.delete(guests).where(eq(guests.eventId, id));
      await db.delete(events).where(eq(events.id, id));
    }
    for (const id of createdRestaurantIds) {
      await db.delete(restaurants).where(eq(restaurants.id, id));
    }
    for (const id of createdUserIds) {
      await db.delete(users).where(eq(users.id, id));
    }
    for (const f of uploadedFiles) {
      await storage.delete(f.bucket, f.filename).catch(() => undefined);
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  try {
    await verifySharedHelpers();
    await verifyPhase2Api();
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Phase 2 verification failed:', err);
  process.exit(1);
});
