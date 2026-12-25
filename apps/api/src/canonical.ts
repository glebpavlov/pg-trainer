import type { FieldDef } from 'pg';
import Decimal from 'decimal.js';

Decimal.set({ precision: 120, toExpNeg: -100000, toExpPos: 100000 });

export type CanonicalCell = null | [string, string];
export type CanonicalRow = CanonicalCell[];

const NUMERIC_OIDS = new Set([20, 21, 23, 700, 701, 1700]);
const TEXT_OIDS = new Set([18, 19, 25, 1042, 1043, 2950]);
const JSON_OIDS = new Set([114, 3802]);

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(',')}}`;
}

export function canonicalizeCell(oid: number, value: unknown): CanonicalCell {
  if (value === null || value === undefined) return null;

  if (NUMERIC_OIDS.has(oid)) {
    const text = String(value);
    if (/^(nan|[+-]?infinity)$/i.test(text)) return ['num', text.toLowerCase()];
    try {
      return ['num', new Decimal(text).toFixed()];
    } catch {
      return ['num', text];
    }
  }

  if (oid === 16) return ['bool', value ? 'true' : 'false'];
  if (oid === 1082) return ['date', String(value)];
  if (oid === 1114) return ['timestamp', String(value)];
  if (oid === 1184) return ['timestamptz', String(value)];

  if (TEXT_OIDS.has(oid)) return ['text', String(value)];

  if (JSON_OIDS.has(oid)) {
    try {
      const parsed = typeof value === 'string' ? JSON.parse(value) : value;
      return ['json', stableJson(parsed)];
    } catch {
      return ['json', String(value)];
    }
  }

  if (oid === 17 && Buffer.isBuffer(value)) return ['bytea', value.toString('base64')];
  if (Array.isArray(value)) return ['array', JSON.stringify(value)];

  if (value instanceof Date) return ['timestamp', value.toISOString()];
  if (typeof value === 'object') return ['json', stableJson(value)];
  return ['text', String(value)];
}

export function canonicalizeRows(fields: FieldDef[], rows: unknown[][]): CanonicalRow[] {
  return rows.map((row) => row.map((value, index) => canonicalizeCell(fields[index]!.dataTypeID, value)));
}

export function rowKey(row: CanonicalRow): string {
  return JSON.stringify(row);
}

export function sortCanonicalRows(rows: CanonicalRow[]): CanonicalRow[] {
  return [...rows].sort((a, b) => rowKey(a).localeCompare(rowKey(b)));
}

export function rowsEqual(expected: CanonicalRow[], actual: CanonicalRow[], ordered: boolean): boolean {
  if (expected.length !== actual.length) return false;
  if (ordered) {
    return expected.every((row, index) => rowKey(row) === rowKey(actual[index]!));
  }
  const left = expected.map(rowKey).sort();
  const right = actual.map(rowKey).sort();
  return left.every((value, index) => value === right[index]);
}

/** Human-readable value for the visible dataset after a failed attempt. */
export function displayCell(cell: CanonicalCell): string | null {
  if (cell === null) return null;
  return cell[1];
}

export function displayRows(rows: CanonicalRow[]): (string | null)[][] {
  return rows.map((row) => row.map(displayCell));
}
