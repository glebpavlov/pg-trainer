import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appPool } from '../../src/db.js';
import { runMigrations } from '../../src/migrate.js';
import {
  closeSandboxPools,
  compareExecution,
  debugInSandbox,
  dropOrphanSandboxes,
  executeInSandbox,
  SandboxExecutionError,
  withSandbox,
} from '../../src/sandbox.js';
import { displayRows } from '../../src/canonical.js';
import type { Dataset, TaskDraft } from '../../src/models.js';
import { getTopic } from '../../src/models.js';
import { validateDraft } from '../../src/generator/validate.js';

const visibleRows = [
  { table: 'customers', values: ['1', 'Анна', 'RU'] },
  { table: 'customers', values: ['2', 'Борис', 'KZ'] },
  { table: 'customers', values: ['3', 'Вера', 'RU'] },
  { table: 'orders', values: ['10', '1', '120.00'] },
  { table: 'orders', values: ['11', '1', '80.00'] },
  { table: 'orders', values: ['12', '2', '50.00'] },
];

function draft(referenceSql: string, updateSql?: string, kind: 'select' | 'dml' = 'select'): TaskDraft {
  return {
    title: 'Сумма заказов по клиентам',
    prompt: 'Верните имя клиента и сумму его заказов. Клиенты без заказов не нужны. Колонки: name, total. Порядок не важен. Для DML обновите суммы.',
    statementKind: kind,
    schema: {
      tables: [
        {
          name: 'customers',
          description: 'Клиенты',
          columns: [
            { name: 'id', type: 'integer', nullable: false, primaryKey: true, unique: false, references: null },
            { name: 'name', type: 'text', nullable: false, primaryKey: false, unique: false, references: null },
            { name: 'country', type: 'text', nullable: true, primaryKey: false, unique: false, references: null },
          ],
        },
        {
          name: 'orders',
          description: 'Заказы',
          columns: [
            { name: 'id', type: 'integer', nullable: false, primaryKey: true, unique: false, references: null },
            { name: 'customer_id', type: 'integer', nullable: false, primaryKey: false, unique: false, references: { table: 'customers', column: 'id' } },
            { name: 'amount', type: 'numeric', nullable: false, primaryKey: false, unique: false, references: null },
          ],
        },
      ],
    },
    datasets: [
      { name: 'visible', visibility: 'visible', description: 'Базовый пример', rows: visibleRows },
      {
        name: 'hidden_no_orders',
        visibility: 'hidden',
        description: 'Клиент без заказов',
        rows: [
          { table: 'customers', values: ['1', 'Анна', 'RU'] },
          { table: 'customers', values: ['2', 'Борис', null] },
          { table: 'orders', values: ['10', '1', '120.00'] },
        ],
      },
      {
        name: 'hidden_ties',
        visibility: 'hidden',
        description: 'Одинаковые суммы',
        rows: [
          { table: 'customers', values: ['1', 'Анна', 'RU'] },
          { table: 'customers', values: ['2', 'Борис', 'KZ'] },
          { table: 'orders', values: ['10', '1', '75.00'] },
          { table: 'orders', values: ['11', '2', '75.00'] },
        ],
      },
    ],
    result: kind === 'select' ? { ordered: false, columns: ['name', 'total'] } : { ordered: false, columns: [] },
    referenceSql: updateSql ?? referenceSql,
    hints: ['Подумайте о соединении таблиц.', 'Используйте LEFT JOIN и GROUP BY.', 'Сумма считается через SUM(orders.amount).'],
    explanation: '## Что нужно сделать\n\nВерните имя клиента и сумму его заказов.\n\n## Эталонное решение\n\n```sql\nSELECT 1\n```',
    successFeedback: 'Да, всё верно! Это классический JOIN с агрегацией.',
  };
}

test('generated-style task validates and accepts alternative correct queries', async () => {
  await runMigrations();
  const goodRef = `SELECT c.name, SUM(o.amount) AS total
                    FROM customers c JOIN orders o ON o.customer_id = c.id
                    GROUP BY c.id, c.name`;
  const validated = await validateDraft(draft(goodRef), getTopic('joins'));
  assert.equal(validated.length, 3);
  const schema = draft(goodRef).schema;
  const visible = validated.find((dataset) => dataset.visibility === 'visible')!;

  const alternative = `SELECT c.name, SUM(o.amount) AS total
                       FROM orders o INNER JOIN customers c ON c.id = o.customer_id
                       GROUP BY c.id`;
  const actual = await withSandbox(schema, visible.rows, (schemaName) =>
    executeInSandbox(schemaName, schema, alternative, 'select'),
  );
  const comparison = compareExecution(visible.expected, actual, false);
  assert.equal(comparison.passed, true);

  const wrong = `SELECT c.name, SUM(o.amount) AS total
                 FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
                 GROUP BY c.id, c.name`;
  const wrongActual = await withSandbox(schema, visible.rows, (schemaName) =>
    executeInSandbox(schemaName, schema, wrong, 'select'),
  );
  assert.equal(compareExecution(visible.expected, wrongActual, false).passed, false);
});

test('hidden dataset catches a query hardcoded to visible values', async () => {
  const goodRef = `SELECT c.name, SUM(o.amount) AS total
                    FROM customers c JOIN orders o ON o.customer_id = c.id
                    GROUP BY c.id, c.name`;
  const validated = await validateDraft(draft(goodRef), getTopic('joins'));
  const visible = validated.find((d) => d.visibility === 'visible')!;
  const hiddenDatasets = validated.filter((d) => d.visibility === 'hidden');
  const hardcoded = `SELECT c.name, SUM(o.amount) AS total
                     FROM customers c JOIN orders o ON o.customer_id = c.id
                     WHERE c.id IN (1, 2) AND o.amount <> 75
                     GROUP BY c.id, c.name`;

  const visibleActual = await withSandbox(draft(goodRef).schema, visible.rows, (s) =>
    executeInSandbox(s, draft(goodRef).schema, hardcoded, 'select'),
  );
  assert.equal(compareExecution(visible.expected, visibleActual, false).passed, true);

  let failedOnHidden = false;
  for (const hidden of hiddenDatasets) {
    const hiddenActual = await withSandbox(draft(goodRef).schema, hidden.rows, (s) =>
      executeInSandbox(s, draft(goodRef).schema, hardcoded, 'select'),
    );
    if (!compareExecution(hidden.expected, hiddenActual, false).passed) failedOnHidden = true;
  }
  assert.equal(failedOnHidden, true);
});

test('DML reference is validated and final state is compared instead of SQL text', async () => {
  const ref = `UPDATE orders SET amount = amount + 10 WHERE customer_id = 1`;
  const validated = await validateDraft(draft('', ref, 'dml'), getTopic('dml'));
  const visible = validated.find((d) => d.visibility === 'visible')!;
  const schema = draft('', ref, 'dml').schema;

  const alternative = `UPDATE orders o SET amount = o.amount + 10 FROM customers c
                       WHERE c.id = o.customer_id AND c.name = 'Анна'`;
  const actual = await withSandbox(schema, visible.rows, (s) =>
    executeInSandbox(s, schema, alternative, 'dml'),
  );
  assert.equal(compareExecution(visible.expected, actual, false).passed, true);

  const noop = `DELETE FROM orders WHERE id = 999`;
  const noopActual = await withSandbox(schema, visible.rows, (s) =>
    executeInSandbox(s, schema, noop, 'dml'),
  );
  assert.equal(compareExecution(visible.expected, noopActual, false).passed, false);
});

test('sandbox blocks multiple statements, DDL and data changes in SELECT tasks', async () => {
  const schema = draft('SELECT 1').schema;
  const dataset: Dataset = {
    name: 'visible',
    visibility: 'visible',
    description: 'x',
    rows: visibleRows,
    expected: { kind: 'select', columns: ['x'], rows: [[['num', '1']]] },
  };

  await assert.rejects(
    withSandbox(schema, dataset.rows, (s) =>
      executeInSandbox(s, schema, 'SELECT 1; DROP TABLE customers', 'select'),
    ),
    (error: unknown) =>
      error instanceof SandboxExecutionError && /ровно один SQL-оператор/.test(error.message),
  );

  await assert.rejects(
    withSandbox(schema, dataset.rows, (s) =>
      executeInSandbox(s, schema, 'DELETE FROM orders', 'select'),
    ),
    (error: unknown) =>
      error instanceof SandboxExecutionError && /нельзя изменять данные/.test(error.message),
  );

  await assert.rejects(
    withSandbox(schema, dataset.rows, (s) =>
      executeInSandbox(s, schema, 'CREATE TABLE hacked (id integer)', 'dml'),
    ),
    SandboxExecutionError,
  );

  await assert.rejects(
    withSandbox(schema, dataset.rows, (s) =>
      executeInSandbox(s, schema, 'SELECT 1; DROP TABLE orders', 'dml'),
    ),
    SandboxExecutionError,
  );
});

test('debug shows raw query result on one dataset and blocks writes in SELECT tasks', async () => {
  const schema = draft('SELECT 1').schema;
  const result = await withSandbox(schema, visibleRows, (s) =>
    debugInSandbox(
      s,
      schema,
      "SELECT name, country FROM customers WHERE country = 'RU' ORDER BY id",
      'select',
    ),
  );
  assert.equal(result.tables, null);
  assert.deepEqual(result.rows?.columns, ['name', 'country']);
  assert.equal(result.rows?.truncated, false);
  assert.deepEqual(displayRows(result.rows!.rows), [
    ['Анна', 'RU'],
    ['Вера', 'RU'],
  ]);

  await assert.rejects(
    withSandbox(schema, visibleRows, (s) =>
      debugInSandbox(s, schema, 'DELETE FROM orders', 'select'),
    ),
    (error: unknown) =>
      error instanceof SandboxExecutionError && /нельзя изменять данные/.test(error.message),
  );
});

test('debug on a DML task shows returned rows, changed tables and always rolls back', async () => {
  const schema = draft('', 'UPDATE orders SET amount = amount + 10 WHERE customer_id = 1', 'dml')
    .schema;
  const returning = await withSandbox(schema, visibleRows, (s) =>
    debugInSandbox(
      s,
      schema,
      'UPDATE orders SET amount = amount + 10 WHERE customer_id = 1 RETURNING id, amount',
      'dml',
    ),
  );
  assert.deepEqual(returning.rows?.columns, ['id', 'amount']);
  assert.equal(returning.rows?.rows.length, 2);
  const orders = returning.tables?.find((table) => table.name === 'orders');
  const customers = returning.tables?.find((table) => table.name === 'customers');
  assert.ok(orders?.changed);
  assert.equal(customers?.changed, false);
  assert.deepEqual(
    displayRows(orders!.rows)
      .map((row) => Number(row[2]))
      .sort((a, b) => a - b),
    [50, 90, 130],
  );

  const selectOnDml = await withSandbox(schema, visibleRows, (s) =>
    debugInSandbox(s, schema, 'SELECT id, amount FROM orders ORDER BY id', 'dml'),
  );
  assert.equal(selectOnDml.rows?.rows.length, 3);
  assert.equal(selectOnDml.tables?.every((table) => !table.changed), true);
  assert.deepEqual(
    displayRows(selectOnDml.rows!.rows).map((row) => Number(row[1])),
    [120, 80, 50],
  );
});

test('debug truncates results larger than the preview limit', async () => {
  const schema = draft('SELECT 1').schema;
  const result = await withSandbox(schema, visibleRows, (s) =>
    debugInSandbox(
      s,
      schema,
      'SELECT gs.n, c.name FROM generate_series(1, 250) AS gs(n) CROSS JOIN customers c',
      'select',
    ),
  );
  assert.equal(result.rows?.rows.length, 200);
  assert.equal(result.rows?.truncated, true);
});

test('temporary schemas are removed after execution errors', async () => {
  const schema = draft('SELECT 1').schema;
  await assert.rejects(
    withSandbox(schema, visibleRows, (s) =>
      executeInSandbox(s, schema, 'SELECT * FROM missing_table', 'select'),
    ),
    SandboxExecutionError,
  );
  const leftovers = await appPool.query<{ count: string }>(
    "SELECT count(*) FROM information_schema.schemata WHERE schema_name LIKE 's\\_%' ESCAPE '\\'",
  );
  assert.equal(leftovers.rows[0]!.count, '0');
});

test('sandbox errors and comparisons are localized in English', async () => {
  const schema = draft('SELECT 1').schema;

  await assert.rejects(
    withSandbox(schema, visibleRows, (s) =>
      executeInSandbox(s, schema, 'DELETE FROM orders', 'select', 'en'),
    ),
    (error: unknown) =>
      error instanceof SandboxExecutionError &&
      /A SELECT task cannot modify data/.test(error.message),
  );

  await assert.rejects(
    withSandbox(schema, visibleRows, (s) =>
      debugInSandbox(s, schema, 'SELECT * FORM orders', 'select', 'en'),
    ),
    (error: unknown) =>
      error instanceof SandboxExecutionError &&
      /PostgreSQL syntax error/.test(error.message),
  );

  const actual = await withSandbox(schema, visibleRows, (s) =>
    executeInSandbox(s, schema, 'SELECT 2 AS x', 'select', 'en'),
  );
  const comparison = compareExecution(
    { kind: 'select', columns: ['x'], rows: [[['num', '1']]] },
    actual,
    false,
    'en',
  );
  assert.equal(comparison.passed, false);
  assert.equal(comparison.reason, 'The set of rows differs from the expected result.');
});

test('tasks table stores the generation language with Russian default', async () => {
  await runMigrations();
  const column = await appPool.query<{ column_default: string | null }>(
    `SELECT column_default
     FROM information_schema.columns
     WHERE table_name = 'tasks' AND column_name = 'language'`,
  );
  assert.match(column.rows[0]?.column_default ?? '', /'ru'/);
});

test.after(async () => {
  await Promise.allSettled([appPool.end(), closeSandboxPools()]);
});

// Keep the UUID import meaningful for generated task ids in future tests without changing the DB.
void randomUUID;
void dropOrphanSandboxes;
