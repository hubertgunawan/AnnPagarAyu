import type { PaymentStatus } from './constants.js';

const WIB_TIMEZONE = 'Asia/Jakarta';
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const idrFormatter = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

const wibDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: WIB_TIMEZONE,
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const wibDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: WIB_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const wibTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: WIB_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const wibDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: WIB_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatIDR(amount: number): string {
  const truncated = Math.trunc(amount);
  if (truncated < 0) {
    return `-Rp ${idrFormatter.format(Math.abs(truncated))}`;
  }
  return `Rp ${idrFormatter.format(truncated)}`;
}

export function formatWIB(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  return `${wibDateTimeFormatter.format(date)} WIB`;
}

export function formatWIBDate(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  return wibDateFormatter.format(date);
}

export function formatWIBTime(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  return `${wibTimeFormatter.format(date)} WIB`;
}

export function toWIBInputParts(input: Date | string): { date: string; time: string } {
  const date = typeof input === 'string' ? new Date(input) : input;
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hour = String(shifted.getUTCHours()).padStart(2, '0');
  const minute = String(shifted.getUTCMinutes()).padStart(2, '0');
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

export function wibDateTimeToUtcIso(dateWIB: string, timeWIB: string): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateWIB.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeWIB.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error('Invalid date or time format. Expected YYYY-MM-DD and HH:mm.');
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new Error('Date or time values are out of range.');
  }

  // Reject overflowed calendar dates such as 2026-02-31.
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error('Calendar date does not exist.');
  }

  return new Date(check.getTime() - WIB_OFFSET_MS).toISOString();
}

export function computePaymentStatus(price: number, paidAmount: number): PaymentStatus {
  if (paidAmount > price) return 'overpaid';
  if (paidAmount === price) return 'paid';
  if (paidAmount <= 0) return 'unpaid';
  return 'partial';
}

// Asia/Jakarta has a fixed UTC+7 offset with no DST.
export function getTodayWIBRangeUtc(now: Date = new Date()): {
  startUtc: Date;
  endUtc: Date;
  dateWIB: string;
} {
  const dateWIB = wibDateKeyFormatter.format(now);
  const [year, month, day] = dateWIB.split('-').map(Number);
  const startUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - WIB_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc, dateWIB };
}

export function wibDateRangeToUtc(
  fromWIB?: string,
  toWIB?: string
): { startUtc?: Date; endUtcExclusive?: Date } {
  const from = fromWIB?.trim();
  const to = toWIB?.trim();

  const startUtc = from ? new Date(wibDateTimeToUtcIso(from, '00:00')) : undefined;
  const endUtcExclusive = to
    ? new Date(new Date(wibDateTimeToUtcIso(to, '00:00')).getTime() + 24 * 60 * 60 * 1000)
    : undefined;

  if (startUtc && endUtcExclusive && startUtc.getTime() >= endUtcExclusive.getTime()) {
    throw new Error('The start date must be on or before the end date.');
  }

  return { startUtc, endUtcExclusive };
}
