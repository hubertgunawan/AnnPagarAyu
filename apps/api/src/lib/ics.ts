import type { EventType } from '@ann/shared';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatUtcIcs(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function formatWibLocalIcs(date: Date): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

const EVENT_TYPE_LABEL: Record<EventType, string> = {
  wedding: 'Wedding',
  engagement: 'Engagement',
  birthday: 'Birthday',
};

export function buildEventIcs(input: {
  id: string;
  name: string;
  type: EventType;
  eventAt: Date;
  restaurantName: string;
  restaurantAddress: string | null;
  durationHours?: number;
}): string {
  const durationMs = (input.durationHours ?? 3) * 60 * 60 * 1000;
  const endAt = new Date(input.eventAt.getTime() + durationMs);
  const locationParts = [input.restaurantName];
  if (input.restaurantAddress?.trim()) {
    locationParts.push(input.restaurantAddress.trim());
  }
  const location = locationParts.join(', ');
  const description = `Ann Pagar Ayu ${EVENT_TYPE_LABEL[input.type]} assignment at ${location}.`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ann Pagar Ayu//Bridesmaid Management//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Jakarta',
    'X-LIC-LOCATION:Asia/Jakarta',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0700',
    'TZOFFSETTO:+0700',
    'TZNAME:WIB',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${input.id}@ann-pagar-ayu`,
    `DTSTAMP:${formatUtcIcs(new Date())}`,
    `DTSTART;TZID=Asia/Jakarta:${formatWibLocalIcs(input.eventAt)}`,
    `DTEND;TZID=Asia/Jakarta:${formatWibLocalIcs(endAt)}`,
    `SUMMARY:${escapeIcsText(input.name)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ];

  return lines.join('\r\n');
}
