import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  CMS_SECTION_KEYS,
  DEFAULT_CMS_CONTENT,
  toWIBInputParts,
  wibDateRangeToUtc,
} from '@ann/shared';
import { inArray } from 'drizzle-orm';
import { createApp } from '../app.js';
import { db, pool } from '../db/index.js';
import {
  assets,
  cmsSections,
  eventAssignments,
  events,
  guests,
  payments,
  purchases,
  restaurants,
  users,
} from '../db/schema.js';
import { toCsv } from '../lib/csv.js';
import { extractUploadFilename } from '../lib/http.js';
import { storage } from '../lib/storage.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function loginAs(base: string, username: string, password: string) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  const data = (await res.json()) as { accessToken: string; user: { id: string; role: string } };
  return {
    token: data.accessToken,
    user: data.user,
    headers: {
      Authorization: `Bearer ${data.accessToken}`,
      'Content-Type': 'application/json',
    },
  };
}

async function verifyPhase5() {
  // Pure helper checks
  const csvSample = toCsv(['Name', 'Note', 'Balance'], [['Alice, Jr.', '=1+1', -500000]]);
  assert.ok(csvSample.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM');
  assert.ok(csvSample.includes('"Alice, Jr."'), 'CSV should quote commas');
  assert.ok(csvSample.includes("'=1+1"), 'CSV should escape formula injection');
  assert.ok(csvSample.includes('-500000'), 'CSV should preserve negative numbers');

  const range = wibDateRangeToUtc('2026-12-01', '2026-12-31');
  assert.equal(range.startUtc?.toISOString(), '2026-11-30T17:00:00.000Z');
  assert.equal(range.endUtcExclusive?.toISOString(), '2026-12-31T17:00:00.000Z');
  assert.throws(() => wibDateRangeToUtc('2026-12-31', '2026-12-01'));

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
  const uploadedFiles: Array<{ bucket: 'cms' | 'receipts'; filename: string }> = [];

  const priorCmsRows = await db.select().from(cmsSections);

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // 1. Public landing endpoint works unauthenticated
    const publicInitialRes = await fetch(`${base}/api/public/landing`);
    assert.equal(publicInitialRes.status, 200);
    const publicInitial = (await publicInitialRes.json()) as {
      sections: Record<string, unknown>;
    };
    for (const key of CMS_SECTION_KEYS) {
      assert.ok(key in publicInitial.sections, `Missing CMS section ${key}`);
    }

    // Login as admin and create test leader + bridesmaid
    const admin = await loginAs(base, 'admin', 'admin123');

    const leaderRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Leader P5 ${suffix}`,
        username: `leader_p5_${suffix}`,
        password: 'password123',
        role: 'leader',
      }),
    });
    assert.equal(leaderRes.status, 201);
    const { user: leaderUser } = (await leaderRes.json()) as { user: { id: string } };
    createdUserIds.push(leaderUser.id);

    const bm1Res = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Bridesmaid A P5 ${suffix}`,
        username: `bma_p5_${suffix}`,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(bm1Res.status, 201);
    const { user: bm1User } = (await bm1Res.json()) as { user: { id: string } };
    createdUserIds.push(bm1User.id);

    const bm2Res = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Bridesmaid B P5 ${suffix}`,
        username: `bmb_p5_${suffix}`,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(bm2Res.status, 201);
    const { user: bm2User } = (await bm2Res.json()) as { user: { id: string } };
    createdUserIds.push(bm2User.id);

    const leader = await loginAs(base, `leader_p5_${suffix}`, 'password123');
    const bm1 = await loginAs(base, `bma_p5_${suffix}`, 'password123');

    // 2. Role guards: non-admins receive 403 on CMS and Reports
    for (const actor of [leader, bm1]) {
      assert.equal((await fetch(`${base}/api/cms`, { headers: actor.headers })).status, 403);
      assert.equal(
        (
          await fetch(`${base}/api/cms/hero`, {
            method: 'PUT',
            headers: actor.headers,
            body: JSON.stringify({ content: DEFAULT_CMS_CONTENT.hero }),
          })
        ).status,
        403
      );
      assert.equal(
        (await fetch(`${base}/api/reports/financial`, { headers: actor.headers })).status,
        403
      );
      assert.equal(
        (await fetch(`${base}/api/reports/assets`, { headers: actor.headers })).status,
        403
      );
      assert.equal(
        (await fetch(`${base}/api/reports/performance`, { headers: actor.headers })).status,
        403
      );
    }

    // 3. CMS upload (valid PNG + public GET + invalid MIME rejection)
    const badForm = new FormData();
    badForm.append('image', new Blob(['not-an-image'], { type: 'text/plain' }), 'bad.txt');
    const badUploadRes = await fetch(`${base}/api/cms/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}` },
      body: badForm,
    });
    assert.equal(badUploadRes.status, 400);

    const goodForm = new FormData();
    goodForm.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'hero.png');
    const goodUploadRes = await fetch(`${base}/api/cms/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}` },
      body: goodForm,
    });
    assert.equal(goodUploadRes.status, 201);
    const uploadedCms = (await goodUploadRes.json()) as { filename: string; url: string };
    uploadedFiles.push({ bucket: 'cms', filename: uploadedCms.filename });

    // Public access to cms uploads (no auth header)
    const publicImgRes = await fetch(`${base}${uploadedCms.url}`);
    assert.equal(publicImgRes.status, 200);

    // 4. CMS validation & persistence
    const badUrlRes = await fetch(`${base}/api/cms/hero`, {
      method: 'PUT',
      headers: admin.headers,
      body: JSON.stringify({
        content: { ...DEFAULT_CMS_CONTENT.hero, ctaUrl: 'javascript:alert(1)' },
      }),
    });
    assert.equal(badUrlRes.status, 400);

    const badPriceRes = await fetch(`${base}/api/cms/pricelist`, {
      method: 'PUT',
      headers: admin.headers,
      body: JSON.stringify({
        content: {
          ...DEFAULT_CMS_CONTENT.pricelist,
          packages: [
            {
              ...DEFAULT_CMS_CONTENT.pricelist.packages[0],
              price: 1500000.5,
            },
          ],
        },
      }),
    });
    assert.equal(badPriceRes.status, 400);

    const updatedHero = {
      ...DEFAULT_CMS_CONTENT.hero,
      headline: `Phase 5 Verified Headline ${suffix}`,
      imageUrl: uploadedCms.url,
    };
    const putHeroRes = await fetch(`${base}/api/cms/hero`, {
      method: 'PUT',
      headers: admin.headers,
      body: JSON.stringify({ content: updatedHero }),
    });
    assert.equal(putHeroRes.status, 200);

    const verifyPublicRes = await fetch(`${base}/api/public/landing`);
    assert.equal(verifyPublicRes.status, 200);
    const verifyPublic = (await verifyPublicRes.json()) as {
      sections: { hero: { headline: string; imageUrl: string | null } };
    };
    assert.equal(verifyPublic.sections.hero.headline, updatedHero.headline);
    assert.equal(verifyPublic.sections.hero.imageUrl, uploadedCms.url);

    // 5. Fixtures for all 4 reports
    const restRes = await fetch(`${base}/api/restaurants`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: `Report Venue P5 ${suffix}` }),
    });
    assert.equal(restRes.status, 201);
    const { restaurant } = (await restRes.json()) as { restaurant: { id: string } };
    createdRestaurantIds.push(restaurant.id);

    const eventDateUtc = new Date('2026-12-20T05:00:00.000Z'); // 2026-12-20 12:00 WIB
    const evDateWIB = toWIBInputParts(eventDateUtc).date;
    const evRes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'wedding',
        name: `Report Wedding P5 ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: eventDateUtc.toISOString(),
        price: 10000000,
        bridesmaidTotal: 2,
        status: 'assigned',
      }),
    });
    assert.equal(evRes.status, 201);
    const { event } = (await evRes.json()) as { event: { id: string } };
    createdEventIds.push(event.id);

    // Assign bm1 (present) and bm2 (cancelled)
    const a1Res = await fetch(`${base}/api/events/${event.id}/assignments`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ userId: bm1User.id }),
    });
    assert.equal(a1Res.status, 201);
    const { assignment: a1 } = (await a1Res.json()) as { assignment: { id: string } };

    const a1AttRes = await fetch(`${base}/api/assignments/${a1.id}`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ attendanceStatus: 'present' }),
    });
    assert.equal(a1AttRes.status, 200);

    const a2Res = await fetch(`${base}/api/events/${event.id}/assignments`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ userId: bm2User.id }),
    });
    assert.equal(a2Res.status, 201);
    const { assignment: a2 } = (await a2Res.json()) as { assignment: { id: string } };

    const a2CancelRes = await fetch(`${base}/api/assignments/${a2.id}`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ status: 'cancelled', cancelReason: 'Schedule conflict' }),
    });
    assert.equal(a2CancelRes.status, 200);

    // Create 2 guests, check-in 1, mark seated_by = bm1User.id directly for report verification
    const g1Res = await fetch(`${base}/api/events/${event.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: `Guest VIP ${suffix}`, totalPax: 4, tag: 'VIP' }),
    });
    assert.equal(g1Res.status, 201);
    const { guest: g1 } = (await g1Res.json()) as { guest: { id: string } };

    const g2Res = await fetch(`${base}/api/events/${event.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: `Guest Reg ${suffix}`, totalPax: 2, tag: 'Regular' }),
    });
    assert.equal(g2Res.status, 201);

    const checkInRes = await fetch(`${base}/api/events/${event.id}/attendance/check-in`, {
      method: 'POST',
      headers: bm1.headers,
      body: JSON.stringify({ guestId: g1.id, arrivedPax: 3, angpaoType: 'angpao' }),
    });
    assert.equal(checkInRes.status, 200);

    await db
      .update(guests)
      .set({ seatedBy: bm1User.id, seatedAt: new Date() })
      .where(inArray(guests.id, [g1.id]));

    // Partial payment: 4,000,000 -> outstanding 6,000,000
    const payForm = new FormData();
    payForm.append('eventId', event.id);
    payForm.append('amount', '4000000');
    payForm.append('paymentDate', eventDateUtc.toISOString());
    payForm.append('paymentMethod', 'bank_transfer');
    payForm.append('receipt', new Blob([TINY_PNG], { type: 'image/png' }), 'receipt.png');
    const payRes = await fetch(`${base}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}` },
      body: payForm,
    });
    assert.equal(payRes.status, 201);
    const { payment } = (await payRes.json()) as { payment: { receiptUrl: string | null } };
    const receiptFn = extractUploadFilename(payment.receiptUrl, 'receipts');
    if (receiptFn) uploadedFiles.push({ bucket: 'receipts', filename: receiptFn });

    // Purchases: 1 asset (1,500,000, auto-creates asset) + 1 non-asset (500,000)
    const pur1Res = await fetch(`${base}/api/purchases`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'asset',
        name: `Velvet Tray P5 ${suffix}`,
        amount: 1500000,
        quantity: 3,
        purchaseDate: eventDateUtc.toISOString(),
        createAsset: true,
      }),
    });
    assert.equal(pur1Res.status, 201);
    const pur1Body = (await pur1Res.json()) as {
      purchase: { id: string };
      asset: { id: string } | null;
    };
    createdPurchaseIds.push(pur1Body.purchase.id);
    if (pur1Body.asset) createdAssetIds.push(pur1Body.asset.id);

    const pur2Res = await fetch(`${base}/api/purchases`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'non_asset',
        name: `Ribbon Pack P5 ${suffix}`,
        amount: 500000,
        quantity: 5,
        purchaseDate: eventDateUtc.toISOString(),
      }),
    });
    assert.equal(pur2Res.status, 201);
    const pur2Body = (await pur2Res.json()) as { purchase: { id: string } };
    createdPurchaseIds.push(pur2Body.purchase.id);

    // 6. Verify Guest Book Report (JSON + CSV)
    const gbJsonRes = await fetch(`${base}/api/reports/guest-book?eventId=${event.id}`, {
      headers: admin.headers,
    });
    assert.equal(gbJsonRes.status, 200);
    const gbJson = (await gbJsonRes.json()) as {
      summary: { totalGuests: number; checkedInCount: number; angpaoCount: number; seatedCount: number };
    };
    assert.equal(gbJson.summary.totalGuests, 2);
    assert.equal(gbJson.summary.checkedInCount, 1);
    assert.equal(gbJson.summary.angpaoCount, 1);
    assert.equal(gbJson.summary.seatedCount, 1);

    const gbCsvRes = await fetch(`${base}/api/reports/guest-book?eventId=${event.id}&format=csv`, {
      headers: admin.headers,
    });
    assert.equal(gbCsvRes.status, 200);
    assert.ok(gbCsvRes.headers.get('content-type')?.includes('text/csv'));
    const gbCsv = await gbCsvRes.text();
    assert.ok(gbCsv.includes('Queue No,Guest Name'));
    assert.ok(gbCsv.includes(`Guest VIP ${suffix}`));

    // 7. Verify Financial Report (JSON + CSV + dynamic outstanding & cashflow)
    const finJsonRes = await fetch(
      `${base}/api/reports/financial?from=${evDateWIB}&to=${evDateWIB}&eventId=${event.id}`,
      { headers: admin.headers }
    );
    assert.equal(finJsonRes.status, 200);
    const finJson = (await finJsonRes.json()) as {
      summary: {
        totalRevenue: number;
        totalCollected: number;
        totalOutstanding: number;
        assetPurchasesTotal: number;
        nonAssetPurchasesTotal: number;
        netCashflow: number;
      };
    };
    assert.equal(finJson.summary.totalRevenue, 10000000);
    assert.equal(finJson.summary.totalCollected, 4000000);
    assert.equal(finJson.summary.totalOutstanding, 6000000);
    assert.ok(finJson.summary.assetPurchasesTotal >= 1500000);
    assert.ok(finJson.summary.nonAssetPurchasesTotal >= 500000);
    assert.equal(
      finJson.summary.netCashflow,
      finJson.summary.totalCollected -
        (finJson.summary.assetPurchasesTotal + finJson.summary.nonAssetPurchasesTotal)
    );

    const finCsvRes = await fetch(
      `${base}/api/reports/financial?from=${evDateWIB}&to=${evDateWIB}&eventId=${event.id}&format=csv`,
      { headers: admin.headers }
    );
    assert.equal(finCsvRes.status, 200);
    assert.ok(finCsvRes.headers.get('content-type')?.includes('text/csv'));
    const finCsv = await finCsvRes.text();
    assert.ok(finCsv.includes('Record Type,Date (WIB),Name'));
    assert.ok(finCsv.includes('Summary Total'));

    // 8. Verify Assets Report (JSON + CSV)
    const assetJsonRes = await fetch(`${base}/api/reports/assets?search=${suffix}`, {
      headers: admin.headers,
    });
    assert.equal(assetJsonRes.status, 200);
    const assetJson = (await assetJsonRes.json()) as {
      summary: { totalItems: number; totalUnits: number; totalPurchaseCost: number };
    };
    assert.equal(assetJson.summary.totalItems, 1);
    assert.equal(assetJson.summary.totalUnits, 3);
    assert.equal(assetJson.summary.totalPurchaseCost, 1500000);

    const assetCsvRes = await fetch(`${base}/api/reports/assets?search=${suffix}&format=csv`, {
      headers: admin.headers,
    });
    assert.equal(assetCsvRes.status, 200);
    assert.ok(assetCsvRes.headers.get('content-type')?.includes('text/csv'));
    const assetCsv = await assetCsvRes.text();
    assert.ok(assetCsv.includes('Asset Name,Status,Quantity'));
    assert.ok(assetCsv.includes(`Velvet Tray P5 ${suffix}`));

    // 9. Verify Performance Report (JSON + CSV)
    const perfJsonRes = await fetch(
      `${base}/api/reports/performance?from=${evDateWIB}&to=${evDateWIB}&role=bridesmaid`,
      { headers: admin.headers }
    );
    assert.equal(perfJsonRes.status, 200);
    const perfJson = (await perfJsonRes.json()) as {
      rows: Array<{
        userId: string;
        presentCount: number;
        cancelledJobsCount: number;
        guestsSeatedCount: number;
        attendanceRate: number | null;
      }>;
    };
    const row1 = perfJson.rows.find((r) => r.userId === bm1User.id);
    const row2 = perfJson.rows.find((r) => r.userId === bm2User.id);
    assert.ok(row1, 'bm1 should appear in performance report');
    assert.equal(row1.presentCount, 1);
    assert.equal(row1.guestsSeatedCount, 1);
    assert.equal(row1.attendanceRate, 100);
    assert.ok(row2, 'bm2 should appear in performance report');
    assert.equal(row2.cancelledJobsCount, 1);
    assert.equal(row2.attendanceRate, null);

    const perfCsvRes = await fetch(
      `${base}/api/reports/performance?from=${evDateWIB}&to=${evDateWIB}&role=bridesmaid&format=csv`,
      { headers: admin.headers }
    );
    assert.equal(perfCsvRes.status, 200);
    assert.ok(perfCsvRes.headers.get('content-type')?.includes('text/csv'));
    const perfCsv = await perfCsvRes.text();
    assert.ok(perfCsv.includes('Staff Name,Username,Role'));
    assert.ok(perfCsv.includes(`Bridesmaid A P5 ${suffix}`));

    console.log('Phase 5 verification PASSED!');
  } finally {
    server.close();

    // Restore prior CMS sections exactly
    await db.delete(cmsSections);
    if (priorCmsRows.length > 0) {
      await db.insert(cmsSections).values(priorCmsRows);
    }

    if (createdEventIds.length > 0) {
      await db.delete(payments).where(inArray(payments.eventId, createdEventIds));
      await db.delete(eventAssignments).where(inArray(eventAssignments.eventId, createdEventIds));
      await db.delete(guests).where(inArray(guests.eventId, createdEventIds));
      await db.delete(events).where(inArray(events.id, createdEventIds));
    }
    if (createdAssetIds.length > 0) {
      await db.delete(assets).where(inArray(assets.id, createdAssetIds));
    }
    if (createdPurchaseIds.length > 0) {
      await db.delete(purchases).where(inArray(purchases.id, createdPurchaseIds));
    }
    if (createdRestaurantIds.length > 0) {
      await db.delete(restaurants).where(inArray(restaurants.id, createdRestaurantIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    for (const f of uploadedFiles) {
      await storage.delete(f.bucket, f.filename).catch(() => undefined);
    }
    await pool.end();
  }
}

verifyPhase5().catch((err) => {
  console.error('Phase 5 verification FAILED:', err);
  process.exit(1);
});
