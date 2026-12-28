import { LAYOUT_CANVAS_SIZE, type TableShape } from '@ann/shared';
import type { LayoutElementRecord } from '../../lib/adminTypes';

export const CHAIR_SIZE = 44;

export function clampCoord(value: number, maxSize = LAYOUT_CANVAS_SIZE): number {
  return Math.max(0, Math.min(maxSize, Math.round(value)));
}

export function clampPosition(x: number, y: number, width: number, height: number) {
  return {
    x: clampCoord(x, LAYOUT_CANVAS_SIZE - width),
    y: clampCoord(y, LAYOUT_CANVAS_SIZE - height),
  };
}

export function normalizeDeg(deg: number): number {
  const n = Math.round(deg) % 360;
  return n < 0 ? n + 360 : n;
}

export function rotatePoint(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

export function createStageElement(centerX: number, centerY: number): LayoutElementRecord {
  const width = 520;
  const height = 140;
  const pos = clampPosition(centerX - width / 2, centerY - height / 2, width, height);
  return {
    id: crypto.randomUUID(),
    parentTableId: null,
    type: 'stage',
    label: 'STAGE',
    shape: null,
    chairNumber: null,
    x: pos.x,
    y: pos.y,
    width,
    height,
    rotation: 0,
    meta: { subtitle: 'Main Stage' },
  };
}

export function createPathElement(centerX: number, centerY: number): LayoutElementRecord {
  const width = 180;
  const height = 620;
  const pos = clampPosition(centerX - width / 2, centerY - height / 2, width, height);
  return {
    id: crypto.randomUUID(),
    parentTableId: null,
    type: 'path',
    label: 'AISLE / PATH',
    shape: null,
    chairNumber: null,
    x: pos.x,
    y: pos.y,
    width,
    height,
    rotation: 0,
    meta: null,
  };
}

export function createStandaloneChair(centerX: number, centerY: number): LayoutElementRecord {
  const pos = clampPosition(centerX - CHAIR_SIZE / 2, centerY - CHAIR_SIZE / 2, CHAIR_SIZE, CHAIR_SIZE);
  return {
    id: crypto.randomUUID(),
    parentTableId: null,
    type: 'chair',
    label: null,
    shape: null,
    chairNumber: null,
    x: pos.x,
    y: pos.y,
    width: CHAIR_SIZE,
    height: CHAIR_SIZE,
    rotation: 0,
    meta: null,
  };
}

export function getNextTableName(elements: LayoutElementRecord[], shape: TableShape): string {
  const existing = new Set(
    elements
      .filter((el) => el.type === 'table')
      .map((el) => (el.label ?? '').trim().toLowerCase())
  );
  const prefix = shape === 'round' ? 'Table A' : 'Table R';
  let idx = 1;
  while (existing.has(`${prefix}${idx}`.toLowerCase())) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

export function createTableWithChairs(
  shape: TableShape,
  label: string,
  centerX: number,
  centerY: number,
  chairCount = shape === 'round' ? 8 : 6
): LayoutElementRecord[] {
  const width = shape === 'round' ? 160 : 280;
  const height = shape === 'round' ? 160 : 120;
  const pos = clampPosition(centerX - width / 2, centerY - height / 2, width, height);

  const table: LayoutElementRecord = {
    id: crypto.randomUUID(),
    parentTableId: null,
    type: 'table',
    label,
    shape,
    chairNumber: null,
    x: pos.x,
    y: pos.y,
    width,
    height,
    rotation: 0,
    meta: null,
  };

  const chairs = arrangeChairsAroundTable(table, [], chairCount);
  return [table, ...chairs];
}

export function arrangeChairsAroundTable(
  table: LayoutElementRecord,
  existingChairs: LayoutElementRecord[],
  targetCount: number
): LayoutElementRecord[] {
  const count = Math.max(1, Math.min(24, Math.round(targetCount)));
  const sorted = [...existingChairs].sort((a, b) => (a.chairNumber ?? 0) - (b.chairNumber ?? 0));
  const cx = table.x + table.width / 2;
  const cy = table.y + table.height / 2;
  const shape: TableShape = table.shape === 'rect' ? 'rect' : 'round';
  const rotation = normalizeDeg(table.rotation);

  const result: LayoutElementRecord[] = [];
  for (let i = 0; i < count; i += 1) {
    let localX = cx;
    let localY = cy;

    if (shape === 'round') {
      const rx = table.width / 2 + CHAIR_SIZE / 2 + 18;
      const ry = table.height / 2 + CHAIR_SIZE / 2 + 18;
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
      localX = cx + Math.cos(angle) * rx;
      localY = cy + Math.sin(angle) * ry;
    } else {
      const topCount = Math.ceil(count / 2);
      const bottomCount = count - topCount;
      const isTop = i < topCount;
      const sideIndex = isTop ? i : i - topCount;
      const sideTotal = isTop ? topCount : bottomCount;
      const span = Math.max(table.width - 28, CHAIR_SIZE);
      const step = sideTotal > 1 ? span / (sideTotal - 1) : 0;
      const offsetX = sideTotal > 1 ? -span / 2 + sideIndex * step : 0;
      const offsetY = isTop
        ? -(table.height / 2 + CHAIR_SIZE / 2 + 16)
        : table.height / 2 + CHAIR_SIZE / 2 + 16;
      localX = cx + offsetX;
      localY = cy + offsetY;
    }

    const rotated = rotation !== 0 ? rotatePoint(localX, localY, cx, cy, rotation) : { x: localX, y: localY };
    const pos = clampPosition(
      rotated.x - CHAIR_SIZE / 2,
      rotated.y - CHAIR_SIZE / 2,
      CHAIR_SIZE,
      CHAIR_SIZE
    );

    const existing = sorted[i];
    result.push({
      id: existing ? existing.id : crypto.randomUUID(),
      parentTableId: table.id,
      type: 'chair',
      label: null,
      shape: null,
      chairNumber: i + 1,
      x: pos.x,
      y: pos.y,
      width: CHAIR_SIZE,
      height: CHAIR_SIZE,
      rotation: 0,
      meta: null,
    });
  }

  return result;
}

export function moveElementGroup(
  elements: LayoutElementRecord[],
  elementId: string,
  dx: number,
  dy: number
): LayoutElementRecord[] {
  const target = elements.find((el) => el.id === elementId);
  if (!target) return elements;

  if (target.type !== 'table') {
    const pos = clampPosition(target.x + dx, target.y + dy, target.width, target.height);
    return elements.map((el) => (el.id === elementId ? { ...el, x: pos.x, y: pos.y } : el));
  }

  const groupIds = new Set<string>([target.id]);
  let minX = target.x;
  let minY = target.y;
  let maxX = target.x + target.width;
  let maxY = target.y + target.height;

  for (const el of elements) {
    if (el.parentTableId === target.id) {
      groupIds.add(el.id);
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }
  }

  const clampedDx = Math.round(Math.max(-minX, Math.min(LAYOUT_CANVAS_SIZE - maxX, dx)));
  const clampedDy = Math.round(Math.max(-minY, Math.min(LAYOUT_CANVAS_SIZE - maxY, dy)));

  if (clampedDx === 0 && clampedDy === 0) return elements;

  return elements.map((el) =>
    groupIds.has(el.id)
      ? {
          ...el,
          x: Math.round(el.x + clampedDx),
          y: Math.round(el.y + clampedDy),
        }
      : el
  );
}

export function rotateTableGroup(
  elements: LayoutElementRecord[],
  tableId: string,
  newRotationDeg: number
): LayoutElementRecord[] {
  const table = elements.find((el) => el.id === tableId && el.type === 'table');
  if (!table) return elements;

  const targetDeg = normalizeDeg(newRotationDeg);
  const deltaDeg = targetDeg - table.rotation;
  const cx = table.x + table.width / 2;
  const cy = table.y + table.height / 2;

  return elements.map((el) => {
    if (el.id === tableId) {
      return { ...el, rotation: targetDeg };
    }
    if (el.parentTableId === tableId) {
      const chairCx = el.x + el.width / 2;
      const chairCy = el.y + el.height / 2;
      const rotated = rotatePoint(chairCx, chairCy, cx, cy, deltaDeg);
      const pos = clampPosition(
        rotated.x - el.width / 2,
        rotated.y - el.height / 2,
        el.width,
        el.height
      );
      return { ...el, x: pos.x, y: pos.y };
    }
    return el;
  });
}

export function formatChairRanges(numbers: number[]): string {
  const sorted = Array.from(new Set(numbers)).sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  const parts: string[] = [];
  let start = sorted[0];
  let end = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  parts.push(start === end ? `${start}` : `${start}-${end}`);
  return parts.join(', ');
}
