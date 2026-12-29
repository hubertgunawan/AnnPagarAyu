import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { getTodayWIBRangeUtc } from '@ann/shared';
import { inArray } from 'drizzle-orm';
import { createApp } from '../app.js';
import { db, pool } from '../db/index.js';
import {
  eventAssignments,
  events,
  guests,
  layoutElements,
  layouts,
  restaurants,
  seatAssignments,
  users,
} from '../db/schema.js';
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

async function verifyPhase4() {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdRestaurantIds: string[] = [];
  const createdEventIds: string[] = [];
  const uploadedAttendanceFiles: string[] = [];

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const admin = await loginAs(base, 'admin', 'admin123');

    // Create test leader + bridesmaid
    const leaderRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: 'Leader P4',
        username: `leader_p4_${suffix}`,
        password: 'password123',
        role: 'leader',
      }),
    });
    assert.equal(leaderRes.status, 201);
    const { user: leaderUser } = (await leaderRes.json()) as { user: { id: string } };
    createdUserIds.push(leaderUser.id);

    const bmRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: 'Bridesmaid P4',
        username: `bm_p4_${suffix}`,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(bmRes.status, 201);
    const { user: bmUser } = (await bmRes.json()) as { user: { id: string } };
    createdUserIds.push(bmUser.id);

    const leader = await loginAs(base, `leader_p4_${suffix}`, 'password123');
    const bm = await loginAs(base, `bm_p4_${suffix}`, 'password123');

    // Create restaurant
    const restRes = await fetch(`${base}/api/restaurants`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: `Grand Ballroom P4 ${suffix}`,
        address: 'Jl. Sudirman No. 10, Jakarta',
      }),
    });
    assert.equal(restRes.status, 201);
    const { restaurant } = (await restRes.json()) as { restaurant: { id: string } };
    createdRestaurantIds.push(restaurant.id);

    const { startUtc } = getTodayWIBRangeUtc();
    const todayEventAt = new Date(startUtc.getTime() + 14 * 60 * 60 * 1000).toISOString();
    const tomorrowEventAt = new Date(startUtc.getTime() + 38 * 60 * 60 * 1000).toISOString();

    // Create 2 events: 1 today (assigned to leader & bm), 1 tomorrow (unassigned to bm)
    const todayEvRes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'wedding',
        name: `Today Wedding P4 ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: todayEventAt,
        price: 15000000,
        bridesmaidTotal: 2,
        status: 'assigned',
      }),
    });
    assert.equal(todayEvRes.status, 201);
    const { event: todayEv } = (await todayEvRes.json()) as { event: { id: string } };
    createdEventIds.push(todayEv.id);

    const tomorrowEvRes = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'engagement',
        name: `Tomorrow Engagement P4 ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: tomorrowEventAt,
        price: 8000000,
        bridesmaidTotal: 2,
        status: 'open',
      }),
    });
    assert.equal(tomorrowEvRes.status, 201);
    const { event: tomorrowEv } = (await tomorrowEvRes.json()) as { event: { id: string } };
    createdEventIds.push(tomorrowEv.id);

    // Assign leader & bm to today event
    for (const uid of [leaderUser.id, bmUser.id]) {
      const assignRes = await fetch(`${base}/api/events/${todayEv.id}/assignments`, {
        method: 'POST',
        headers: admin.headers,
        body: JSON.stringify({ userId: uid }),
      });
      assert.equal(assignRes.status, 201);
    }

    // 1. Today / Upcoming / ICS checks
    const bmTodayRes = await fetch(`${base}/api/events/today`, { headers: bm.headers });
    assert.equal(bmTodayRes.status, 200);
    const bmToday = (await bmTodayRes.json()) as { events: Array<{ id: string }> };
    assert.equal(bmToday.events.length, 1);
    assert.equal(bmToday.events[0].id, todayEv.id);

    const adminTodayRes = await fetch(`${base}/api/events/today`, { headers: admin.headers });
    assert.equal(adminTodayRes.status, 200);
    const adminToday = (await adminTodayRes.json()) as { events: Array<{ id: string }> };
    assert.ok(adminToday.events.some((ev) => ev.id === todayEv.id));

    const bmUpcomingRes = await fetch(`${base}/api/events/upcoming`, { headers: bm.headers });
    assert.equal(bmUpcomingRes.status, 200);
    const bmUpcoming = (await bmUpcomingRes.json()) as {
      events: Array<{ id: string; isTodayWIB: boolean }>;
    };
    assert.equal(bmUpcoming.events.length, 1);
    assert.equal(bmUpcoming.events[0].isTodayWIB, true);

    const icsOk = await fetch(`${base}/api/events/${todayEv.id}/ics`, { headers: bm.headers });
    assert.equal(icsOk.status, 200);
    assert.ok((icsOk.headers.get('content-type') ?? '').includes('text/calendar'));
    const icsBody = await icsOk.text();
    assert.ok(icsBody.includes('BEGIN:VCALENDAR'));
    assert.ok(icsBody.includes('TZID:Asia/Jakarta'));
    assert.ok(icsBody.includes('TZNAME:WIB'));

    const icsForbidden = await fetch(`${base}/api/events/${tomorrowEv.id}/ics`, {
      headers: bm.headers,
    });
    assert.equal(icsForbidden.status, 403);

    // 2. Layout setup (Table A with 4 chairs, Table B with 2 chairs, Table C with 3 chairs)
    const tableA = crypto.randomUUID();
    const tableB = crypto.randomUUID();
    const tableC = crypto.randomUUID();
    const chairsA = Array.from({ length: 4 }, () => crypto.randomUUID());
    const chairsB = Array.from({ length: 2 }, () => crypto.randomUUID());
    const chairsC = Array.from({ length: 3 }, () => crypto.randomUUID());

    const layoutElementsPayload = [
      { id: tableA, parentTableId: null, type: 'table', label: 'Table A', shape: 'round', chairNumber: null, x: 300, y: 300, width: 160, height: 160, rotation: 0 },
      { id: tableB, parentTableId: null, type: 'table', label: 'Table B', shape: 'round', chairNumber: null, x: 700, y: 300, width: 160, height: 160, rotation: 0 },
      { id: tableC, parentTableId: null, type: 'table', label: 'Table C', shape: 'round', chairNumber: null, x: 1100, y: 300, width: 160, height: 160, rotation: 0 },
      ...chairsA.map((id, i) => ({ id, parentTableId: tableA, type: 'chair', label: null, shape: null, chairNumber: i + 1, x: 250 + i * 50, y: 500, width: 44, height: 44, rotation: 0 })),
      ...chairsB.map((id, i) => ({ id, parentTableId: tableB, type: 'chair', label: null, shape: null, chairNumber: i + 1, x: 650 + i * 50, y: 500, width: 44, height: 44, rotation: 0 })),
      ...chairsC.map((id, i) => ({ id, parentTableId: tableC, type: 'chair', label: null, shape: null, chairNumber: i + 1, x: 1050 + i * 50, y: 500, width: 44, height: 44, rotation: 0 })),
    ];

    const saveLayoutRes = await fetch(`${base}/api/events/${todayEv.id}/layout`, {
      method: 'PUT',
      headers: admin.headers,
      body: JSON.stringify({ elements: layoutElementsPayload }),
    });
    assert.equal(saveLayoutRes.status, 200);

    // 3. Create 5 guests (incl. 1 walk-in by bridesmaid)
    const guestIds: string[] = [];
    for (let i = 1; i <= 4; i += 1) {
      const gRes = await fetch(`${base}/api/events/${todayEv.id}/guests`, {
        method: 'POST',
        headers: admin.headers,
        body: JSON.stringify({
          name: `Guest ${i} P4`,
          totalPax: i === 1 ? 3 : 2,
          tag: i === 1 ? 'VIP' : 'Regular',
        }),
      });
      assert.equal(gRes.status, 201);
      const { guest } = (await gRes.json()) as { guest: { id: string } };
      guestIds.push(guest.id);
    }

    const walkInRes = await fetch(`${base}/api/events/${todayEv.id}/guests/walk-in`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({ name: 'Walk-In Guest P4', totalPax: 2, tag: 'Family' }),
    });
    assert.equal(walkInRes.status, 201);
    const { guest: walkIn } = (await walkInRes.json()) as {
      guest: { id: string; isWalkIn: boolean; qrCode: string };
    };
    assert.equal(walkIn.isWalkIn, true);
    assert.ok(walkIn.qrCode.startsWith('APA-'));
    guestIds.push(walkIn.id);

    // Pre-assign Guest 1 (3 pax) to Table A chairs 1..3
    const preAssignRes = await fetch(`${base}/api/events/${todayEv.id}/layout/pre-assign`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ guestId: guestIds[0], chairElementIds: chairsA.slice(0, 3) }),
    });
    assert.equal(preAssignRes.status, 200);

    // 4. Concurrency test: 5 simultaneous check-ins -> queue numbers 1..5 with zero duplicates
    const checkInResults = await Promise.all(
      guestIds.map((guestId, idx) =>
        fetch(`${base}/api/events/${todayEv.id}/attendance/check-in`, {
          method: 'POST',
          headers: bm.headers,
          body: JSON.stringify({
            guestId,
            arrivedPax: idx === 0 ? 1 : 2, // Guest 1 partial arrival (1 / 3)
            angpaoType: idx % 2 === 0 ? 'angpao' : 'cingciu',
            photoPending: idx === 0,
          }),
        }).then(async (r) => {
          assert.equal(r.status, 200, `Check-in ${idx} failed`);
          return (await r.json()) as {
            queueNumber: number;
            guest: { photoStatus: string };
          };
        })
      )
    );

    const queueNumbers = checkInResults.map((r) => r.queueNumber).sort((a, b) => a - b);
    assert.deepEqual(queueNumbers, [1, 2, 3, 4, 5], 'Queue numbers must be atomic and unique');
    assert.equal(checkInResults[0].guest.photoStatus, 'pending');

    // 5. Photo failure -> Admin Dashboard count -> Retry upload -> Auth-protected serving
    const failRes = await fetch(`${base}/api/guests/${guestIds[0]}/photo-status`, {
      method: 'PATCH',
      headers: bm.headers,
      body: JSON.stringify({ photoStatus: 'failed' }),
    });
    assert.equal(failRes.status, 200);

    const dashRes = await fetch(`${base}/api/dashboard`, { headers: admin.headers });
    assert.equal(dashRes.status, 200);
    const dash = (await dashRes.json()) as {
      kpis: { failedPhotoUploadsCount: number };
      failedPhotos: Array<{ id: string }>;
    };
    assert.ok(dash.kpis.failedPhotoUploadsCount >= 1);
    assert.ok(dash.failedPhotos.some((f) => f.id === guestIds[0]));

    // Upload photo retry
    const form = new FormData();
    form.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'guest1.png');
    const photoRes = await fetch(`${base}/api/guests/${guestIds[0]}/photo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bm.token}` },
      body: form,
    });
    assert.equal(photoRes.status, 200);
    const { guest: withPhoto } = (await photoRes.json()) as {
      guest: { photoStatus: string; photoUrl: string };
    };
    assert.equal(withPhoto.photoStatus, 'uploaded');
    assert.ok(withPhoto.photoUrl.startsWith('/api/uploads/attendance/'));
    const uploadedName = extractUploadFilename(withPhoto.photoUrl, 'attendance');
    if (uploadedName) uploadedAttendanceFiles.push(uploadedName);

    // Attendance upload route must reject unauthenticated requests
    const unauthImg = await fetch(`${base}${withPhoto.photoUrl}`);
    assert.equal(unauthImg.status, 401);
    const authImg = await fetch(`${base}${withPhoto.photoUrl}`, { headers: bm.headers });
    assert.equal(authImg.status, 200);

    // Repeat check-in keeps original queue number and does NOT downgrade photoStatus
    const originalQueue = checkInResults[0].queueNumber;
    const exceedRes = await fetch(`${base}/api/events/${todayEv.id}/attendance/check-in`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({
        guestId: guestIds[0],
        arrivedPax: 4,
        angpaoType: 'angpao',
      }),
    });
    assert.equal(exceedRes.status, 409);

    const repeatRes = await fetch(`${base}/api/events/${todayEv.id}/attendance/check-in`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({
        guestId: guestIds[0],
        arrivedPax: 3,
        angpaoType: 'angpao',
        photoPending: true,
      }),
    });
    assert.equal(repeatRes.status, 200);
    const repeatData = (await repeatRes.json()) as {
      queueNumber: number;
      isRepeatCheckIn: boolean;
      guest: { photoStatus: string; arrivedPax: number };
    };
    assert.equal(repeatData.isRepeatCheckIn, true);
    assert.equal(repeatData.queueNumber, originalQueue);
    assert.equal(repeatData.guest.arrivedPax, 3);
    assert.equal(repeatData.guest.photoStatus, 'uploaded');

    // 6. Seat guest & RBAC checks
    const seatPreAssignedRes = await fetch(`${base}/api/guests/${guestIds[0]}/seat`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({}),
    });
    assert.equal(seatPreAssignedRes.status, 200);
    const { guest: seatedG1 } = (await seatPreAssignedRes.json()) as {
      guest: { seatedBy: string; seatedAt: string; chairElementIds: string[]; tableLabel: string };
    };
    assert.equal(seatedG1.seatedBy, bmUser.id);
    assert.ok(seatedG1.seatedAt);
    assert.equal(seatedG1.chairElementIds.length, 3);
    assert.equal(seatedG1.tableLabel, 'Table A');

    // Bridesmaid cannot change already-assigned seats via /seat
    const bmReassignDenied = await fetch(`${base}/api/guests/${guestIds[0]}/seat`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({ chairElementIds: chairsC }),
    });
    assert.equal(bmReassignDenied.status, 403);

    // Unassigned guest requires chair selection on /seat
    const seatUnassignedConflict = await fetch(`${base}/api/guests/${guestIds[1]}/seat`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({}),
    });
    assert.equal(seatUnassignedConflict.status, 409);

    const seatUnassignedOk = await fetch(`${base}/api/guests/${guestIds[1]}/seat`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({ chairElementIds: chairsB }),
    });
    assert.equal(seatUnassignedOk.status, 200);

    // 7. Atomic Move Guest (leader/admin only)
    const bmMoveDenied = await fetch(`${base}/api/guests/${guestIds[0]}/move`, {
      method: 'POST',
      headers: bm.headers,
      body: JSON.stringify({ chairElementIds: chairsC }),
    });
    assert.equal(bmMoveDenied.status, 403);

    // Too few chairs -> 409 (original seats untouched)
    const moveTooSmall = await fetch(`${base}/api/guests/${guestIds[0]}/move`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ chairElementIds: chairsC.slice(0, 2) }),
    });
    assert.equal(moveTooSmall.status, 409);

    // Occupied chairs -> 409
    const moveOccupied = await fetch(`${base}/api/guests/${guestIds[0]}/move`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ chairElementIds: [chairsB[0], chairsB[1], chairsC[0]] }),
    });
    assert.equal(moveOccupied.status, 409);

    // Valid move to Table C (3 chairs)
    const moveOk = await fetch(`${base}/api/guests/${guestIds[0]}/move`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ chairElementIds: chairsC }),
    });
    assert.equal(moveOk.status, 200);
    const { guest: movedG1 } = (await moveOk.json()) as {
      guest: { tableLabel: string; chairElementIds: string[]; seatedBy: string };
    };
    assert.equal(movedG1.tableLabel, 'Table C');
    assert.equal(movedG1.chairElementIds.length, 3);
    assert.equal(movedG1.seatedBy, leaderUser.id);

    // Verify old chairs on Table A are now empty in DB
    const remainingOnA = await db
      .select()
      .from(seatAssignments)
      .where(inArray(seatAssignments.chairElementId, chairsA));
    assert.equal(remainingOnA.length, 0);

    // 8. Separate Seats (split across multiple tables in one transaction)
    const splitMoveRes = await fetch(`${base}/api/guests/${guestIds[0]}/move`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ chairElementIds: [chairsA[0], chairsA[1], chairsC[0]] }),
    });
    assert.equal(splitMoveRes.status, 200);
    const { guest: splitG1 } = (await splitMoveRes.json()) as {
      guest: {
        isSplitSeating: boolean;
        tableLabel: string;
        seatGroups: Array<{ tableLabel: string; chairNumbers: number[] }>;
      };
    };
    assert.equal(splitG1.isSplitSeating, true);
    assert.equal(splitG1.seatGroups.length, 2);
    assert.equal(splitG1.tableLabel, 'Table A, Table C');
    assert.equal(splitG1.seatGroups[0].tableLabel, 'Table A');
    assert.deepEqual(splitG1.seatGroups[0].chairNumbers, [1, 2]);
    assert.equal(splitG1.seatGroups[1].tableLabel, 'Table C');
    assert.deepEqual(splitG1.seatGroups[1].chairNumbers, [1]);

    // Searching by the second table label returns the split-seated guest
    const searchTableCRes = await fetch(
      `${base}/api/events/${todayEv.id}/guests?search=${encodeURIComponent('Table C')}`,
      { headers: bm.headers }
    );
    assert.equal(searchTableCRes.status, 200);
    const searchTableC = (await searchTableCRes.json()) as { guests: Array<{ id: string }> };
    assert.ok(searchTableC.guests.some((g) => g.id === guestIds[0]));

    console.log('PHASE 4 VERIFICATION PASSED');
  } finally {
    server.close();
    for (const filename of uploadedAttendanceFiles) {
      await storage.delete('attendance', filename).catch(() => {});
    }
    if (createdEventIds.length > 0) {
      await db.delete(seatAssignments).where(inArray(seatAssignments.eventId, createdEventIds));
      const layoutRows = await db
        .select({ id: layouts.id })
        .from(layouts)
        .where(inArray(layouts.eventId, createdEventIds));
      if (layoutRows.length > 0) {
        await db
          .delete(layoutElements)
          .where(inArray(layoutElements.layoutId, layoutRows.map((l) => l.id)));
      }
      await db.delete(layouts).where(inArray(layouts.eventId, createdEventIds));
      await db.delete(guests).where(inArray(guests.eventId, createdEventIds));
      await db.delete(eventAssignments).where(inArray(eventAssignments.eventId, createdEventIds));
      await db.delete(events).where(inArray(events.id, createdEventIds));
    }
    if (createdRestaurantIds.length > 0) {
      await db.delete(restaurants).where(inArray(restaurants.id, createdRestaurantIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await pool.end();
  }
}

verifyPhase4().catch((err) => {
  console.error('PHASE 4 VERIFICATION FAILED:', err);
  process.exit(1);
});
