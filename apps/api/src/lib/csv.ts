import { GUEST_TAGS, type GuestTag } from '@ann/shared';
import type { Response } from 'express';

export type CsvCellValue = string | number | boolean | null | undefined;

function escapeCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) return '';
  let str = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);

  // Neutralize spreadsheet formula injection without corrupting negative numbers.
  if (str.length > 0) {
    const first = str[0];
    const isNegativeNumber = first === '-' && /^-\d+(\.\d+)?$/.test(str);
    if ((first === '=' || first === '+' || first === '@' || first === '-') && !isNegativeNumber) {
      str = `'${str}`;
    }
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: CsvCellValue[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function sendCsv(
  res: Response,
  filename: string,
  headers: string[],
  rows: CsvCellValue[][]
): void {
  const safeName = filename
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'report.csv';
  const finalName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${finalName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(toCsv(headers, rows));
}

export interface ParsedGuestRow {
  row: number;
  name: string;
  totalPax: number;
  phoneNumber: string | null;
  tag: GuestTag;
}

function parseCsvLines(raw: string): string[][] {
  const content = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    const next = content[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[\s_-]+/g, '');
}

const TAG_LOOKUP = new Map<string, GuestTag>(GUEST_TAGS.map((tag) => [tag.toLowerCase(), tag]));

export function parseGuestsCsv(csv: string): {
  rows: ParsedGuestRow[];
  errors: Array<{ row: number; message: string }>;
} {
  const table = parseCsvLines(csv);
  if (table.length < 2) {
    return {
      rows: [],
      errors: [{ row: 1, message: 'CSV must include a header row and at least one guest row' }],
    };
  }

  const headers = table[0].map(normalizeHeader);
  const nameIdx = headers.findIndex((h) => h === 'name' || h === 'guestname');
  const paxIdx = headers.findIndex((h) => h === 'totalpax' || h === 'pax');
  const phoneIdx = headers.findIndex((h) => h === 'phonenumber' || h === 'phone');
  const tagIdx = headers.findIndex((h) => h === 'tag');

  const errors: Array<{ row: number; message: string }> = [];
  if (nameIdx === -1) {
    errors.push({ row: 1, message: 'Missing required "name" column in CSV header' });
  }
  if (paxIdx === -1) {
    errors.push({ row: 1, message: 'Missing required "total_pax" (or "pax") column in CSV header' });
  }
  if (errors.length > 0) return { rows: [], errors };

  const rows: ParsedGuestRow[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const lineNum = i + 1;
    const cols = table[i];
    const name = (cols[nameIdx] ?? '').trim();
    const rawPax = (cols[paxIdx] ?? '').trim();
    const phoneRaw = phoneIdx >= 0 ? (cols[phoneIdx] ?? '').trim() : '';
    const tagRaw = tagIdx >= 0 ? (cols[tagIdx] ?? '').trim() : '';

    if (!name) {
      errors.push({ row: lineNum, message: 'Guest name is required' });
      continue;
    }

    const totalPax = Number(rawPax);
    if (!Number.isInteger(totalPax) || totalPax < 1 || totalPax > 100) {
      errors.push({ row: lineNum, message: `Invalid total_pax "${rawPax}" (expected integer 1 to 100)` });
      continue;
    }

    let tag: GuestTag = 'Regular';
    if (tagRaw) {
      const matched = TAG_LOOKUP.get(tagRaw.toLowerCase());
      if (!matched) {
        errors.push({
          row: lineNum,
          message: `Invalid tag "${tagRaw}" (allowed: ${GUEST_TAGS.join(', ')})`,
        });
        continue;
      }
      tag = matched;
    }

    rows.push({
      row: lineNum,
      name,
      totalPax,
      phoneNumber: phoneRaw || null,
      tag,
    });
  }

  return { rows, errors };
}
