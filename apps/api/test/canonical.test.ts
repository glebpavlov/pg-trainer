import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeCell,
  canonicalizeRows,
  displayRows,
  rowsEqual,
  type CanonicalRow,
} from '../src/canonical.js';

test('numeric values are canonicalized across integer, bigint and numeric OIDs', () => {
  assert.deepEqual(canonicalizeCell(23, '42'), ['num', '42']);
  assert.deepEqual(canonicalizeCell(20, '42'), ['num', '42']);
  assert.deepEqual(canonicalizeCell(1700, '42.000'), ['num', '42']);
  assert.deepEqual(canonicalizeCell(1700, '1499.50'), ['num', '1499.5']);
  assert.notDeepEqual(canonicalizeCell(1700, '1499.5'), canonicalizeCell(25, '1499.5'));
});

test('NULL is distinct from every value and canonicalizes to null', () => {
  assert.equal(canonicalizeCell(25, null), null);
  assert.equal(canonicalizeCell(25, undefined), null);
  assert.notEqual(canonicalizeCell(25, null), canonicalizeCell(25, ''));
});

test('unordered comparison ignores row order but keeps duplicates', () => {
  const a: CanonicalRow[] = [
    [['text', 'x'], ['num', '1']],
    [['text', 'x'], ['num', '1']],
    [['text', 'y'], ['num', '2']],
  ];
  const b: CanonicalRow[] = [a[2]!, a[0]!, a[1]!];
  const missingDuplicate: CanonicalRow[] = [a[0]!, a[2]!];

  assert.equal(rowsEqual(a, b, false), true);
  assert.equal(rowsEqual(a, b, true), false);
  assert.equal(rowsEqual(a, missingDuplicate, false), false);
});

test('row canonicalization uses PostgreSQL field OIDs and display values are readable', () => {
  const fields = [
    { dataTypeID: 25 },
    { dataTypeID: 1700 },
    { dataTypeID: 1184 },
  ] as never;
  const rows = canonicalizeRows(fields, [['Анна', '10.00', '2024-03-18 14:30:00+00']]);
  assert.deepEqual(rows, [[['text', 'Анна'], ['num', '10'], ['timestamptz', '2024-03-18 14:30:00+00']]]);
  assert.deepEqual(displayRows(rows), [['Анна', '10', '2024-03-18 14:30:00+00']]);
});
