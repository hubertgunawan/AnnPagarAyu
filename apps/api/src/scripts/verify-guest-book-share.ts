import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS } from '@ann/shared';
import { inArray } from 'drizzle-orm';
import { createApp } from '../app.js';
import { db, pool } from '../db/index.js';
import { events, guestBookShares, guests, restaurants, users } from '../db/schema.js';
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

async function verifyGuestBookShare() {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdRestaurantIds: string[] = [];
  const createdEventIds: string[] = [];
  const uploadedFiles: Array<{ bucket: 'attendance'; filename: string }> = [];

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const admin = await loginAs(base, 'admin', 'admin123');

    // Create leader & bridesmaid for RBAC checks
    const leaderRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Leader Share ${suffix}`,
        username: `leader_sh_${suffix}`,
        password: 'password123',
        role: 'leader',
      }),
    });
    assert.equal(leaderRes.status, 201);
    const { user: leaderUser } = (await leaderRes.json()) as { user: { id: string } };
    createdUserIds.push(leaderUser.id);
    const leader = await loginAs(base, `leader_sh_${suffix}`, 'password123');

    const bmRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Bridesmaid Share ${suffix}`,
        username: `bm_sh_${suffix}`,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(bmRes.status, 201);
    const { user: bmUser } = (await bmRes.json()) as { user: { id: string } };
    createdUserIds.push(bmUser.id);
    const bm = await loginAs(base, `bm_sh_${suffix}`, 'password123');

    // Create restaurant and two events (eventA + eventB for cross-event isolation)
    const restRes = await fetch(`${base}/api/restaurants`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: `Venue Share ${suffix}` }),
    });
    assert.equal(restRes.status, 201);
    const { restaurant } = (await restRes.json()) as { restaurant: { id: string } };
    createdRestaurantIds.push(restaurant.id);

    const eventAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const eventARes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'wedding',
        name: `Wedding Share ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: eventAt.toISOString(),
        price: 17500000,
        bridesmaidTotal: 4,
        status: 'assigned',
      }),
    });
    assert.equal(eventARes.status, 201);
    const { event: eventA } = (await eventARes.json()) as {
      event: { id: string; eventAt: string; price: number };
    };
    createdEventIds.push(eventA.id);

    const eventBRes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'engagement',
        name: `Other Event ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: eventAt.toISOString(),
        price: 9000000,
        bridesmaidTotal: 2,
        status: 'assigned',
      }),
    });
    assert.equal(eventBRes.status, 201);
    const { event: eventB } = (await eventBRes.json()) as { event: { id: string } };
    createdEventIds.push(eventB.id);

    // Add guest in eventA with phone, check-in, and uploaded photo
    const guestPhone = `08123456${suffix.slice(0, 4)}`;
    const guestARes = await fetch(`${base}/api/events/${eventA.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Budi & Sari ${suffix}`,
        totalPax: 4,
        phoneNumber: guestPhone,
        tag: 'VIP',
      }),
    });
    assert.equal(guestARes.status, 201);
    const { guest: guestA } = (await guestARes.json()) as {
      guest: { id: string; qrCode: string };
    };

    const guestBRes = await fetch(`${base}/api/events/${eventB.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Other Guest ${suffix}`,
        totalPax: 2,
        tag: 'Regular',
      }),
    });
    assert.equal(guestBRes.status, 201);
    const { guest: guestB } = (await guestBRes.json()) as { guest: { id: string } };

    // Check in guestA (partial arrival) + upload attendance photo
    const checkInRes = await fetch(`${base}/api/events/${eventA.id}/attendance/check-in`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        guestId: guestA.id,
        arrivedPax: 2,
        angpaoType: 'angpao',
        photoPending: true,
      }),
    });
    assert.equal(checkInRes.status, 200);

    const formData = new FormData();
    formData.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'guest.png');
    const photoUploadRes = await fetch(`${base}/api/guests/${guestA.id}/photo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}` },
      body: formData,
    });
    assert.equal(photoUploadRes.status, 200);
    const uploadedPayload = (await photoUploadRes.json()) as {
      guest: { photoUrl: string | null };
    };
    assert.ok(uploadedPayload.guest.photoUrl);
    const attFilename = extractUploadFilename(uploadedPayload.guest.photoUrl, 'attendance');
    assert.ok(attFilename);
    uploadedFiles.push({ bucket: 'attendance', filename: attFilename });

    // Also upload photo for guestB to test cross-event isolation
    const checkInBRes = await fetch(`${base}/api/events/${eventB.id}/attendance/check-in`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        guestId: guestB.id,
        arrivedPax: 2,
        angpaoType: 'cingciu',
      }),
    });
    assert.equal(checkInBRes.status, 200);
    const formDataB = new FormData();
    formDataB.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'other.png');
    const photoUploadBRes = await fetch(`${base}/api/guests/${guestB.id}/photo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}` },
      body: formDataB,
    });
    assert.equal(photoUploadBRes.status, 200);
    const uploadedB = (await photoUploadBRes.json()) as { guest: { photoUrl: string | null } };
    const attFilenameB = extractUploadFilename(uploadedB.guest.photoUrl, 'attendance');
    assert.ok(attFilenameB);
    uploadedFiles.push({ bucket: 'attendance', filename: attFilenameB });

    // 1. RBAC: leader and bridesmaid get 403 on all admin share endpoints
    for (const actor of [leader, bm]) {
      assert.equal(
        (await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, { headers: actor.headers })).status,
        403
      );
      assert.equal(
        (
          await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
            method: 'POST',
            headers: actor.headers,
            body: JSON.stringify({}),
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
            method: 'PATCH',
            headers: actor.headers,
            body: JSON.stringify({ isActive: false }),
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(`${base}/api/events/${eventA.id}/guest-book-share/regenerate`, {
            method: 'POST',
            headers: actor.headers,
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
            method: 'DELETE',
            headers: actor.headers,
          })
        ).status,
        403
      );
    }

    // 2. Initial GET returns null share, POST creates 32-byte token with default +30d expiry & options
    const getEmptyRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      headers: admin.headers,
    });
    assert.equal(getEmptyRes.status, 200);
    const getEmptyData = (await getEmptyRes.json()) as {
      share: unknown;
      defaultExpiresAt: string;
    };
    assert.equal(getEmptyData.share, null);

    const createRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({}),
    });
    assert.equal(createRes.status, 201);
    const { share: createdShare } = (await createRes.json()) as {
      share: {
        token: string;
        expiresAt: string;
        status: string;
        options: { showPhotos: boolean; showAngpao: boolean; showPhone: boolean };
      };
    };
    assert.ok(createdShare.token.length >= 40, 'Expected 32-byte base64url token');
    assert.equal(createdShare.status, 'active');
    assert.deepEqual(createdShare.options, {
      showPhotos: true,
      showAngpao: true,
      showPhone: false,
    });

    const expectedExpiryMs =
      new Date(eventA.eventAt).getTime() +
      GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
    assert.equal(new Date(createdShare.expiresAt).getTime(), expectedExpiryMs);

    // Duplicate POST must return 409 (one secret link per event)
    const dupRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({}),
    });
    assert.equal(dupRes.status, 409);

    // 3. Public JSON & CSV unauthenticated + strict privacy leak checks
    const pubJsonRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}`);
    assert.equal(pubJsonRes.status, 200);
    assert.equal(pubJsonRes.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(pubJsonRes.headers.get('cache-control'), 'no-store');
    const pubRaw = await pubJsonRes.text();
    const pubData = JSON.parse(pubRaw) as {
      summary: {
        totalGuests: number;
        totalPax: number;
        arrivedPax: number;
        arrivalPercent: number;
        partialCount: number;
        angpaoCount: number | null;
        photoCount: number;
      };
      rows: Array<{
        id: string;
        angpaoType: string | null;
        phoneNumber: string | null;
        hasPhoto: boolean;
        photoUrl: string | null;
        photoDownloadUrl: string | null;
        arrivalStatus: string;
      }>;
    };

    assert.equal(pubData.summary.totalGuests, 1);
    assert.equal(pubData.summary.totalPax, 4);
    assert.equal(pubData.summary.arrivedPax, 2);
    assert.equal(pubData.summary.arrivalPercent, 50);
    assert.equal(pubData.summary.partialCount, 1);
    assert.equal(pubData.summary.angpaoCount, 1);
    assert.equal(pubData.summary.photoCount, 1);
    assert.equal(pubData.rows[0].arrivalStatus, 'partial');
    assert.equal(pubData.rows[0].angpaoType, 'angpao');
    assert.equal(pubData.rows[0].phoneNumber, null);
    assert.equal(pubData.rows[0].hasPhoto, true);

    for (const forbidden of [
      'seatedBy',
      'seatedByName',
      'checkedInBy',
      'checkedInByName',
      'photoStatus',
      'qrCode',
      guestA.qrCode,
      '/api/uploads/attendance/',
      guestPhone,
      '"price"',
      String(eventA.price),
    ]) {
      assert.ok(!pubRaw.includes(forbidden), `Privacy leak detected in public JSON: ${forbidden}`);
    }

    const pubCsvRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}?format=csv`);
    assert.equal(pubCsvRes.status, 200);
    const pubCsv = await pubCsvRes.text();
    assert.ok(pubCsv.includes('Guest Name'));
    assert.ok(pubCsv.includes('Angpao Type'));
    assert.ok(!pubCsv.includes('Phone'));
    assert.ok(!pubCsv.includes(guestPhone));
    assert.ok(!pubCsv.includes('Checked In By'));
    assert.ok(!pubCsv.includes('Seated By'));
    assert.ok(!pubCsv.includes('Photo Status'));

    // 4. Photo proxy endpoint + download header + raw upload stays private + cross-event isolation
    const proxyRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}/photo/${guestA.id}`);
    assert.equal(proxyRes.status, 200);
    assert.equal(Buffer.from(await proxyRes.arrayBuffer()).equals(TINY_PNG), true);

    const dlRes = await fetch(
      `${base}/api/public/guest-book/${createdShare.token}/photo/${guestA.id}?download=1`
    );
    assert.equal(dlRes.status, 200);
    const disposition = dlRes.headers.get('content-disposition') ?? '';
    assert.ok(disposition.startsWith('attachment; filename="'), `Unexpected disposition: ${disposition}`);

    // Raw uploads/attendance must remain authenticated (401)
    const rawUploadRes = await fetch(`${base}${uploadedPayload.guest.photoUrl}`);
    assert.equal(rawUploadRes.status, 401);

    // Cross-event isolation: guestB photo requested with eventA's token must return 404
    const crossEventRes = await fetch(
      `${base}/api/public/guest-book/${createdShare.token}/photo/${guestB.id}`
    );
    assert.equal(crossEventRes.status, 404);

    // 5. Visibility toggles via PATCH
    const hideAngpaoShowPhoneRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({
        options: { showAngpao: false, showPhone: true, showPhotos: false },
      }),
    });
    assert.equal(hideAngpaoShowPhoneRes.status, 200);

    const toggledJsonRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}`);
    assert.equal(toggledJsonRes.status, 200);
    const toggledData = (await toggledJsonRes.json()) as {
      summary: { angpaoCount: number | null; photoCount: number };
      rows: Array<{ angpaoType: string | null; phoneNumber: string | null; photoUrl: string | null }>;
    };
    assert.equal(toggledData.summary.angpaoCount, null);
    assert.equal(toggledData.summary.photoCount, 0);
    assert.equal(toggledData.rows[0].angpaoType, null);
    assert.equal(toggledData.rows[0].phoneNumber, guestPhone);
    assert.equal(toggledData.rows[0].photoUrl, null);

    const toggledCsv = await (
      await fetch(`${base}/api/public/guest-book/${createdShare.token}?format=csv`)
    ).text();
    assert.ok(!toggledCsv.includes('Angpao Type'));
    assert.ok(toggledCsv.includes('Phone'));
    assert.ok(toggledCsv.includes(guestPhone));

    const hiddenPhotoRes = await fetch(
      `${base}/api/public/guest-book/${createdShare.token}/photo/${guestA.id}`
    );
    assert.equal(hiddenPhotoRes.status, 403);

    // Re-enable showPhotos for expiry/revocation photo checks
    await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ options: { showPhotos: true } }),
    });

    // 6. Expiration (410 EXPIRED) & extension
    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const expireRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ expiresAt: pastIso }),
    });
    assert.equal(expireRes.status, 200);

    const expiredPubRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}`);
    assert.equal(expiredPubRes.status, 410);
    const expiredBody = (await expiredPubRes.json()) as { details?: { code?: string } };
    assert.equal(expiredBody.details?.code, 'EXPIRED');

    const expiredPhotoRes = await fetch(
      `${base}/api/public/guest-book/${createdShare.token}/photo/${guestA.id}`
    );
    assert.equal(expiredPhotoRes.status, 410);

    const futureIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ expiresAt: futureIso }),
    });
    assert.equal((await fetch(`${base}/api/public/guest-book/${createdShare.token}`)).status, 200);

    // 7. Revocation (DELETE -> 410 REVOKED) & regeneration (new token active, old 404 NOT_FOUND)
    const revokeRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share`, {
      method: 'DELETE',
      headers: admin.headers,
    });
    assert.equal(revokeRes.status, 200);

    const revokedPubRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}`);
    assert.equal(revokedPubRes.status, 410);
    const revokedBody = (await revokedPubRes.json()) as { details?: { code?: string } };
    assert.equal(revokedBody.details?.code, 'REVOKED');

    const regenRes = await fetch(`${base}/api/events/${eventA.id}/guest-book-share/regenerate`, {
      method: 'POST',
      headers: admin.headers,
    });
    assert.equal(regenRes.status, 200);
    const { share: regenShare } = (await regenRes.json()) as {
      share: { token: string; status: string };
    };
    assert.notEqual(regenShare.token, createdShare.token);
    assert.equal(regenShare.status, 'active');

    const oldTokenRes = await fetch(`${base}/api/public/guest-book/${createdShare.token}`);
    assert.equal(oldTokenRes.status, 404);
    const oldTokenBody = (await oldTokenRes.json()) as { details?: { code?: string } };
    assert.equal(oldTokenBody.details?.code, 'NOT_FOUND');

    assert.equal((await fetch(`${base}/api/public/guest-book/${regenShare.token}`)).status, 200);

    console.log('Bride Guest Book share link verification passed.');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdEventIds.length > 0) {
      await db.delete(guestBookShares).where(inArray(guestBookShares.eventId, createdEventIds));
      await db.delete(guests).where(inArray(guests.eventId, createdEventIds));
      await db.delete(events).where(inArray(events.id, createdEventIds));
    }
    if (createdRestaurantIds.length > 0) {
      await db.delete(restaurants).where(inArray(restaurants.id, createdRestaurantIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    for (const file of uploadedFiles) {
      await storage.delete(file.bucket, file.filename);
    }
    await pool.end();
  }
}

verifyGuestBookShare().catch((err) => {
  console.error('Guest book share verification failed:', err);
  process.exit(1);
});
