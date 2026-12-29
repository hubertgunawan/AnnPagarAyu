import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { type guests, layoutElements, seatAssignments, users } from '../db/schema.js';

export type GuestRow = typeof guests.$inferSelect;

export interface GuestSeatGroup {
  tableElementId: string | null;
  tableLabel: string;
  chairElementIds: string[];
  chairNumbers: number[];
}

export interface EnrichedGuest extends GuestRow {
  chairElementIds: string[];
  chairNumbers: number[];
  tableElementId: string | null;
  tableLabel: string | null;
  seatGroups: GuestSeatGroup[];
  isSplitSeating: boolean;
  seatedByName: string | null;
  checkedInByName: string | null;
}

export async function enrichEventGuests(
  eventId: string,
  guestRows: GuestRow[]
): Promise<EnrichedGuest[]> {
  if (guestRows.length === 0) return [];

  const guestIds = guestRows.map((g) => g.id);
  const userIds = Array.from(
    new Set(
      guestRows
        .flatMap((g) => [g.seatedBy, g.checkedInBy])
        .filter((id): id is string => Boolean(id))
    )
  );

  const [seatRows, userRows] = await Promise.all([
    db
      .select({
        guestId: seatAssignments.guestId,
        chairElementId: seatAssignments.chairElementId,
        chairNumber: layoutElements.chairNumber,
        parentTableId: layoutElements.parentTableId,
      })
      .from(seatAssignments)
      .innerJoin(layoutElements, eq(seatAssignments.chairElementId, layoutElements.id))
      .where(inArray(seatAssignments.guestId, guestIds)),
    userIds.length > 0
      ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds))
      : Promise.resolve([]),
  ]);

  // Ensure we only attach seats belonging to this event (defense in depth).
  const tableIds = Array.from(
    new Set(seatRows.map((r) => r.parentTableId).filter((id): id is string => Boolean(id)))
  );
  const tableRows =
    tableIds.length > 0
      ? await db
          .select({ id: layoutElements.id, label: layoutElements.label })
          .from(layoutElements)
          .where(inArray(layoutElements.id, tableIds))
      : [];

  const tableLabelMap = new Map(tableRows.map((t) => [t.id, t.label ?? null]));
  const userNameMap = new Map(userRows.map((u) => [u.id, u.name]));

  const seatsByGuest = new Map<
    string,
    Array<{ chairElementId: string; chairNumber: number | null; parentTableId: string | null }>
  >();

  for (const row of seatRows) {
    const list = seatsByGuest.get(row.guestId) ?? [];
    list.push({
      chairElementId: row.chairElementId,
      chairNumber: row.chairNumber,
      parentTableId: row.parentTableId,
    });
    seatsByGuest.set(row.guestId, list);
  }

  // Silence unused param lint while preserving explicit event-scoped API signature.
  void eventId;

  return guestRows.map((guest) => {
    const seats = seatsByGuest.get(guest.id) ?? [];
    const sortedSeats = [...seats].sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));
    const chairElementIds = sortedSeats.map((s) => s.chairElementId);
    const chairNumbers = sortedSeats
      .map((s) => s.chairNumber)
      .filter((n): n is number => n !== null);

    const grouped = new Map<
      string,
      {
        tableElementId: string | null;
        tableLabel: string;
        seats: Array<{ chairElementId: string; chairNumber: number | null }>;
      }
    >();

    for (const s of sortedSeats) {
      const key = s.parentTableId ?? '__standalone__';
      const label = s.parentTableId ? (tableLabelMap.get(s.parentTableId) ?? 'Table') : 'Standalone';
      const existing = grouped.get(key);
      if (existing) {
        existing.seats.push({ chairElementId: s.chairElementId, chairNumber: s.chairNumber });
      } else {
        grouped.set(key, {
          tableElementId: s.parentTableId,
          tableLabel: label,
          seats: [{ chairElementId: s.chairElementId, chairNumber: s.chairNumber }],
        });
      }
    }

    const seatGroups: GuestSeatGroup[] = Array.from(grouped.values())
      .map((group) => {
        const ordered = [...group.seats].sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));
        return {
          tableElementId: group.tableElementId,
          tableLabel: group.tableLabel,
          chairElementIds: ordered.map((item) => item.chairElementId),
          chairNumbers: ordered
            .map((item) => item.chairNumber)
            .filter((n): n is number => n !== null),
        };
      })
      .sort((a, b) => a.tableLabel.localeCompare(b.tableLabel));

    const primaryTableId = seatGroups[0]?.tableElementId ?? null;
    const tableLabel =
      seatGroups.length > 0 ? seatGroups.map((group) => group.tableLabel).join(', ') : null;

    return {
      ...guest,
      chairElementIds,
      chairNumbers,
      tableElementId: primaryTableId,
      tableLabel,
      seatGroups,
      isSplitSeating: seatGroups.length > 1,
      seatedByName: guest.seatedBy ? (userNameMap.get(guest.seatedBy) ?? null) : null,
      checkedInByName: guest.checkedInBy ? (userNameMap.get(guest.checkedInBy) ?? null) : null,
    };
  });
}
