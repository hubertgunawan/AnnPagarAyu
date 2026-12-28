import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { eq, inArray } from 'drizzle-orm';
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

async function verifyPhase3() {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdRestaurantIds: string[] = [];
  const createdEventIds: string[] = [];

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const admin = await loginAs(base, 'admin', 'admin123');

    // Create test leader + 2 bridesmaids
    const leaderRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        name: 'Leader Test',
        username: `leader_p3_${suffix}`,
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
        name: 'Bridesmaid One',
        username: `bm1_p3_${suffix}`,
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
        name: 'Bridesmaid Two',
        username: `bm2_p3_${suffix}`,
        password: 'password123',
        role: 'bridesmaid',
      }),
    });
    assert.equal(bm2Res.status, 201);
    const { user: bm2User } = (await bm2Res.json()) as { user: { id: string } };
    createdUserIds.push(bm2User.id);

    const leader = await loginAs(base, `leader_p3_${suffix}`, 'password123');
    const bm1 = await loginAs(base, `bm1_p3_${suffix}`, 'password123');
    const bm2 = await loginAs(base, `bm2_p3_${suffix}`, 'password123');

    // Create restaurant + 2 events (one open, one draft)
    const restRes = await fetch(`${base}/api/restaurants`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: `Grand Hall P3 ${suffix}` }),
    });
    assert.equal(restRes.status, 201);
    const { restaurant } = (await restRes.json()) as { restaurant: { id: string } };
    createdRestaurantIds.push(restaurant.id);

    const futureIso1 = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

    const ev1Res = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'wedding',
        name: `Event One P3 ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: futureIso1,
        price: 15000000,
        bridesmaidTotal: 1,
        status: 'open',
      }),
    });
    assert.equal(ev1Res.status, 201);
    const { event: ev1 } = (await ev1Res.json()) as { event: { id: string } };
    createdEventIds.push(ev1.id);

    const ev2Res = await fetch(`${base}/api/events`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({
        type: 'engagement',
        name: `Event Two P3 ${suffix}`,
        restaurantId: restaurant.id,
        eventAt: futureIso2,
        price: 8000000,
        bridesmaidTotal: 2,
        status: 'draft',
      }),
    });
    assert.equal(ev2Res.status, 201);
    const { event: ev2 } = (await ev2Res.json()) as { event: { id: string } };
    createdEventIds.push(ev2.id);

    // 1. Open events & Book Event request queue
    const openBefore = await fetch(`${base}/api/events/open`, { headers: bm1.headers });
    assert.equal(openBefore.status, 200);
    const openBeforeBody = (await openBefore.json()) as {
      events: Array<{ id: string; bookingState: string }>;
    };
    assert.equal(openBeforeBody.events.find((e) => e.id === ev1.id)?.bookingState, 'available');
    assert.equal(openBeforeBody.events.find((e) => e.id === ev2.id), undefined);

    const draftBookRes = await fetch(`${base}/api/events/${ev2.id}/book`, {
      method: 'POST',
      headers: bm1.headers,
    });
    assert.equal(draftBookRes.status, 409);

    const bookRes = await fetch(`${base}/api/events/${ev1.id}/book`, {
      method: 'POST',
      headers: bm1.headers,
    });
    assert.equal(bookRes.status, 201);
    const { assignment: bookedAssignment } = (await bookRes.json()) as {
      assignment: { id: string; status: string };
    };
    assert.equal(bookedAssignment.status, 'booked');

    const dupBookRes = await fetch(`${base}/api/events/${ev1.id}/book`, {
      method: 'POST',
      headers: bm1.headers,
    });
    assert.equal(dupBookRes.status, 409);

    const openAfter = await fetch(`${base}/api/events/open`, { headers: bm1.headers });
    const openAfterBody = (await openAfter.json()) as {
      events: Array<{ id: string; bookingState: string }>;
    };
    assert.equal(openAfterBody.events.find((e) => e.id === ev1.id)?.bookingState, 'booked');
    console.log('PASS: open events & booking request queue');

    // 2. Role guards, booked-first sorting, understaffed/overstaffed warnings, attendance, soft cancel
    const bmListRes = await fetch(`${base}/api/events/${ev1.id}/assignments`, {
      headers: bm1.headers,
    });
    assert.equal(bmListRes.status, 403);

    const list1Res = await fetch(`${base}/api/events/${ev1.id}/assignments`, {
      headers: admin.headers,
    });
    assert.equal(list1Res.status, 200);
    const list1 = (await list1Res.json()) as {
      staffing: { state: string; assignedCount: number; bookedCount: number; target: number };
      assignments: Array<{ id: string; status: string; userId: string }>;
    };
    assert.equal(list1.staffing.state, 'understaffed');
    assert.equal(list1.staffing.bookedCount, 1);
    assert.equal(list1.assignments[0]?.status, 'booked');

    // Leader blocked from changing status
    const leaderApproveRes = await fetch(`${base}/api/assignments/${bookedAssignment.id}`, {
      method: 'PATCH',
      headers: leader.headers,
      body: JSON.stringify({ status: 'assigned' }),
    });
    assert.equal(leaderApproveRes.status, 403);

    // Admin approves bm1 (meets target 1/1)
    const approveRes = await fetch(`${base}/api/assignments/${bookedAssignment.id}`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ status: 'assigned' }),
    });
    assert.equal(approveRes.status, 200);
    const approveBody = (await approveRes.json()) as {
      staffing: { state: string; assignedCount: number };
    };
    assert.equal(approveBody.staffing.state, 'exact');

    // Admin directly assigns bm2 (exceeds target 2/1 -> non-blocking overstaffed warning)
    const directAssignRes = await fetch(`${base}/api/events/${ev1.id}/assignments`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ userId: bm2User.id }),
    });
    assert.equal(directAssignRes.status, 201);
    const directBody = (await directAssignRes.json()) as {
      assignment: { id: string };
      staffing: { state: string; assignedCount: number; target: number };
    };
    assert.equal(directBody.staffing.state, 'overstaffed');
    assert.equal(directBody.staffing.assignedCount, 2);

    // Leader marks bm1 attendance = present
    const attendRes = await fetch(`${base}/api/assignments/${bookedAssignment.id}`, {
      method: 'PATCH',
      headers: leader.headers,
      body: JSON.stringify({ attendanceStatus: 'present' }),
    });
    assert.equal(attendRes.status, 200);
    const attendBody = (await attendRes.json()) as {
      assignment: { attendanceStatus: string };
    };
    assert.equal(attendBody.assignment.attendanceStatus, 'present');

    // Booked-first sorting: let leader submit a booking request so booked appears before assigned
    const leaderBookRes = await fetch(`${base}/api/events/${ev1.id}/book`, {
      method: 'POST',
      headers: leader.headers,
    });
    assert.equal(leaderBookRes.status, 201);
    const sortedListRes = await fetch(`${base}/api/events/${ev1.id}/assignments`, {
      headers: admin.headers,
    });
    const sortedList = (await sortedListRes.json()) as {
      assignments: Array<{ userId: string; status: string }>;
    };
    assert.equal(sortedList.assignments[0]?.userId, leaderUser.id);
    assert.equal(sortedList.assignments[0]?.status, 'booked');

    // Admin soft-cancels bm2 -> retained in DB, cannot be reactivated
    const cancelRes = await fetch(`${base}/api/assignments/${directBody.assignment.id}`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ status: 'cancelled', cancelReason: 'Schedule conflict' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelBody = (await cancelRes.json()) as {
      assignment: { status: string; cancelledAt: string | null; cancelReason: string | null };
      staffing: { cancelledCount: number; state: string };
    };
    assert.equal(cancelBody.assignment.status, 'cancelled');
    assert.ok(cancelBody.assignment.cancelledAt);
    assert.equal(cancelBody.assignment.cancelReason, 'Schedule conflict');
    assert.equal(cancelBody.staffing.cancelledCount, 1);
    assert.equal(cancelBody.staffing.state, 'exact');

    const reactivateRes = await fetch(`${base}/api/assignments/${directBody.assignment.id}`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ status: 'assigned' }),
    });
    assert.equal(reactivateRes.status, 409);

    const [persistedCancel] = await db
      .select()
      .from(eventAssignments)
      .where(eq(eventAssignments.id, directBody.assignment.id));
    assert.ok(persistedCancel, 'Cancelled assignment row must remain in DB');
    console.log('PASS: assignments, booked-first sorting, staffing warnings, attendance & soft cancel');

    // 3. Freeform 2000x2000 Layout Editor + Guest Pre-Assignment + Restaurant Preload
    const emptyLayoutRes = await fetch(`${base}/api/events/${ev1.id}/layout`, {
      headers: bm1.headers,
    });
    assert.equal(emptyLayoutRes.status, 200);
    const emptyLayout = (await emptyLayoutRes.json()) as {
      layout: null;
      preloadCandidate: null;
    };
    assert.equal(emptyLayout.layout, null);
    assert.equal(emptyLayout.preloadCandidate, null);

    // Leader initializes blank layout
    const initRes = await fetch(`${base}/api/events/${ev1.id}/layout/init`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ preload: false }),
    });
    assert.equal(initRes.status, 201);
    const initBody = (await initRes.json()) as { layout: { id: string } };
    assert.ok(initBody.layout.id);

    // Duplicate table label rejected with 400
    const t1Id = crypto.randomUUID();
    const t2Id = crypto.randomUUID();
    const dupTableRes = await fetch(`${base}/api/events/${ev1.id}/layout`, {
      method: 'PUT',
      headers: leader.headers,
      body: JSON.stringify({
        elements: [
          {
            id: t1Id,
            parentTableId: null,
            type: 'table',
            label: 'VIP A1',
            shape: 'round',
            x: 300,
            y: 400,
            width: 160,
            height: 160,
          },
          {
            id: t2Id,
            parentTableId: null,
            type: 'table',
            label: 'vip a1',
            shape: 'round',
            x: 700,
            y: 400,
            width: 160,
            height: 160,
          },
        ],
      }),
    });
    assert.equal(dupTableRes.status, 400);

    // Save valid layout with stage, path, table, and 4 chairs
    const stageId = crypto.randomUUID();
    const pathId = crypto.randomUUID();
    const chairIds = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    const saveElements = [
      {
        id: stageId,
        parentTableId: null,
        type: 'stage',
        label: 'STAGE',
        shape: null,
        chairNumber: null,
        x: 740,
        y: 80,
        width: 520,
        height: 140,
        rotation: 0,
        meta: { subtitle: 'Main Stage' },
      },
      {
        id: pathId,
        parentTableId: null,
        type: 'path',
        label: 'AISLE',
        shape: null,
        chairNumber: null,
        x: 910,
        y: 260,
        width: 180,
        height: 600,
        rotation: 0,
        meta: null,
      },
      {
        id: t1Id,
        parentTableId: null,
        type: 'table',
        label: 'VIP A1',
        shape: 'round',
        chairNumber: null,
        x: 300,
        y: 400,
        width: 160,
        height: 160,
        rotation: 0,
        meta: null,
      },
      ...chairIds.map((cid, idx) => ({
        id: cid,
        parentTableId: t1Id,
        type: 'chair',
        label: null,
        shape: null,
        chairNumber: idx + 1,
        x: 240 + idx * 50,
        y: 340,
        width: 44,
        height: 44,
        rotation: 0,
        meta: null,
      })),
    ];

    const saveRes = await fetch(`${base}/api/events/${ev1.id}/layout`, {
      method: 'PUT',
      headers: leader.headers,
      body: JSON.stringify({ elements: saveElements }),
    });
    assert.equal(saveRes.status, 200);
    const saved = (await saveRes.json()) as { elements: Array<{ id: string }> };
    assert.equal(saved.elements.length, 7);

    // Add 2 guests (3 pax and 2 pax)
    const g1Res = await fetch(`${base}/api/events/${ev1.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: 'Hendra Family', totalPax: 3, tag: 'VIP' }),
    });
    assert.equal(g1Res.status, 201);
    const { guest: g1 } = (await g1Res.json()) as { guest: { id: string } };

    const g2Res = await fetch(`${base}/api/events/${ev1.id}/guests`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: 'Sinta & Partner', totalPax: 2, tag: 'Family' }),
    });
    assert.equal(g2Res.status, 201);
    const { guest: g2 } = (await g2Res.json()) as { guest: { id: string } };

    // Capacity warning: 2 chairs < 3 pax -> 409
    const underCapRes = await fetch(`${base}/api/events/${ev1.id}/layout/pre-assign`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ guestId: g1.id, chairElementIds: chairIds.slice(0, 2) }),
    });
    assert.equal(underCapRes.status, 409);

    // Valid pre-assign: 3 chairs for g1
    const assignG1Res = await fetch(`${base}/api/events/${ev1.id}/layout/pre-assign`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ guestId: g1.id, chairElementIds: chairIds.slice(0, 3) }),
    });
    assert.equal(assignG1Res.status, 200);

    // Chair conflict: g2 tries to take chairs 3 & 4 (chair 3 occupied by g1) -> 409
    const conflictRes = await fetch(`${base}/api/events/${ev1.id}/layout/pre-assign`, {
      method: 'POST',
      headers: leader.headers,
      body: JSON.stringify({ guestId: g2.id, chairElementIds: chairIds.slice(2, 4) }),
    });
    assert.equal(conflictRes.status, 409);

    // Moving table & saving preserves seat_assignments
    const movedElements = saveElements.map((el) =>
      el.id === t1Id ? { ...el, x: el.x + 80, y: el.y + 40 } : el
    );
    const resaveRes = await fetch(`${base}/api/events/${ev1.id}/layout`, {
      method: 'PUT',
      headers: leader.headers,
      body: JSON.stringify({ elements: movedElements }),
    });
    assert.equal(resaveRes.status, 200);
    const resaved = (await resaveRes.json()) as { seatAssignments: Array<{ guestId: string }> };
    assert.equal(resaved.seatAssignments.length, 3);

    // Preload on ev2 at same restaurant -> deep copy, new UUIDs, remapped parentTableId, 0 seat_assignments
    const ev2BeforeRes = await fetch(`${base}/api/events/${ev2.id}/layout`, {
      headers: admin.headers,
    });
    const ev2Before = (await ev2BeforeRes.json()) as {
      preloadCandidate: { layoutId: string; elementCount: number } | null;
    };
    assert.equal(ev2Before.preloadCandidate?.layoutId, initBody.layout.id);
    assert.equal(ev2Before.preloadCandidate?.elementCount, 7);

    const preloadRes = await fetch(`${base}/api/events/${ev2.id}/layout/init`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ preload: true }),
    });
    assert.equal(preloadRes.status, 201);
    const preloadBody = (await preloadRes.json()) as {
      preloaded: boolean;
      layout: { id: string; sourceLayoutId: string | null };
      elements: Array<{ id: string; type: string; parentTableId: string | null; label: string | null }>;
      seatAssignments: unknown[];
    };
    assert.equal(preloadBody.preloaded, true);
    assert.equal(preloadBody.layout.sourceLayoutId, initBody.layout.id);
    assert.equal(preloadBody.elements.length, 7);
    assert.equal(preloadBody.seatAssignments.length, 0);

    const ev1Ids = new Set(saveElements.map((e) => e.id));
    for (const el of preloadBody.elements) {
      assert.ok(!ev1Ids.has(el.id), 'Preloaded elements must have new UUIDs');
    }
    const ev2Table = preloadBody.elements.find((e) => e.type === 'table');
    assert.ok(ev2Table);
    const ev2Chairs = preloadBody.elements.filter((e) => e.type === 'chair');
    assert.equal(ev2Chairs.length, 4);
    assert.ok(ev2Chairs.every((c) => c.parentTableId === ev2Table.id));

    // Mutate ev2 table label -> verify ev1 is untouched
    const renamedEv2 = preloadBody.elements.map((e) =>
      e.id === ev2Table.id ? { ...e, label: 'VIP B1' } : e
    );
    const saveEv2Res = await fetch(`${base}/api/events/${ev2.id}/layout`, {
      method: 'PUT',
      headers: admin.headers,
      body: JSON.stringify({
        elements: renamedEv2.map((el) => ({
          ...el,
          shape: el.type === 'table' ? 'round' : null,
          chairNumber: el.type === 'chair' ? ev2Chairs.indexOf(el) + 1 : null,
          x: 300,
          y: 300,
          width: el.type === 'chair' ? 44 : 160,
          height: el.type === 'chair' ? 44 : 160,
          rotation: 0,
          meta: null,
        })),
      }),
    });
    assert.equal(saveEv2Res.status, 200);

    const [ev1TableCheck] = await db
      .select({ label: layoutElements.label })
      .from(layoutElements)
      .where(eq(layoutElements.id, t1Id));
    assert.equal(ev1TableCheck?.label, 'VIP A1', 'Source layout must never be mutated');

    console.log('PASS: layout editor CRUD, pre-assign locks/warnings, and isolated restaurant preload');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdEventIds.length > 0) {
      await db.delete(seatAssignments).where(inArray(seatAssignments.eventId, createdEventIds));
      await db.delete(guests).where(inArray(guests.eventId, createdEventIds));
      await db.delete(eventAssignments).where(inArray(eventAssignments.eventId, createdEventIds));
      await db.delete(layouts).where(inArray(layouts.eventId, createdEventIds));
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

verifyPhase3().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
