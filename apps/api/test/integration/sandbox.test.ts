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
import { buildApp } from '../../src/app.js';
import type { CodeSpec } from '../../src/code/types.js';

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

const codeFixture: CodeSpec = {
  language: 'js',
  entry: 'sumEvenSquares',
  starterCode:
    'export function sumEvenSquares(values) {\n  // TODO: sum squares of even numbers\n  return 0;\n}',
  tests: [
    {
      name: 'visible even values',
      visibility: 'visible',
      code: "console.log('VISIBLE_LOG'); assert.strictEqual(sumEvenSquares([1, 2, 3, 4]), 20);",
    },
    {
      name: 'hidden empty input',
      visibility: 'hidden',
      code: "console.log('HIDDEN_LOG_SECRET'); assert.strictEqual(sumEvenSquares([]), 0);",
    },
    {
      name: 'hidden negative even numbers',
      visibility: 'hidden',
      code: 'assert.strictEqual(sumEvenSquares([-2, 2, 5]), 8);',
    },
    {
      name: 'hidden only odd numbers',
      visibility: 'hidden',
      code: 'assert.strictEqual(sumEvenSquares([1, 3, 5]), 0);',
    },
  ],
};

const codeReference = `export function sumEvenSquares(values) {
  return values
    .filter((value) => value % 2 === 0)
    .reduce((sum, value) => sum + value * value, 0);
}`;

async function createReadyCodeTask(language: 'ru' | 'en' = 'en'): Promise<string> {
  const id = randomUUID();
  await appPool.query(
    `INSERT INTO tasks (
       id, status, track, topic, difficulty, language, title, prompt, code_spec,
       reference_code, hints, explanation, success_feedback, ready_at
     ) VALUES ($1, 'ready', 'js', 'js-basics', 'easy', $2, $3, $4, $5, $6, $7, $8, $9, now())`,
    [
      id,
      language,
      'Sum squares of even numbers',
      'Implement an exported function sumEvenSquares(values) that returns the sum of squares of all even numbers in the array. Do not mutate the input.',
      JSON.stringify(codeFixture),
      codeReference,
      JSON.stringify(['Filter the array.', 'Check value % 2 === 0.', 'Reduce squares.']),
      '## What to do\n\nFilter even numbers, square them and add them up.',
      "Yes, that's right! Filtering and reducing handles the edge cases.",
    ],
  );
  return id;
}

test('JS track API exposes tracks, validates topics and preserves the SQL default', async () => {
  await runMigrations();
  const app = await buildApp();
  const createdIds: string[] = [];
  try {
    const health = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'accept-language': 'en' },
    });
    assert.equal(health.statusCode, 200);
    const healthBody = health.json();
    assert.deepEqual(
      healthBody.tracks.map((track: { id: string }) => track.id),
      ['sql', 'js'],
    );
    assert.equal(
      healthBody.topics.some(
        (topic: { id: string; track: string; label: string }) =>
          topic.id === 'rxjs-core' &&
          topic.track === 'js' &&
          topic.label === 'RxJS: operators and streams',
      ),
      true,
    );

    const mismatch = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { 'accept-language': 'en' },
      payload: { track: 'js', topic: 'joins', difficulty: 'easy' },
    });
    assert.equal(mismatch.statusCode, 400);
    assert.equal(mismatch.json().error, 'The topic does not belong to the selected track');

    const badTrack = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { 'accept-language': 'ru' },
      payload: { track: 'python', topic: 'js-basics', difficulty: 'easy' },
    });
    assert.equal(badTrack.statusCode, 400);
    assert.equal(badTrack.json().error, 'Неизвестное направление');

    const created = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { 'accept-language': 'ru' },
      payload: { track: 'js', topic: 'js-basics', difficulty: 'easy', language: 'en' },
    });
    assert.equal(created.statusCode, 202);
    const task = created.json().task;
    createdIds.push(task.id);
    assert.equal(task.track, 'js');
    assert.equal(task.topic, 'js-basics');
    assert.equal(task.language, 'en');
    assert.equal(task.status, 'queued');
    const row = await appPool.query<{
      track: string;
      code_spec: unknown;
      reference_code: unknown;
    }>('SELECT track, code_spec, reference_code FROM tasks WHERE id = $1', [task.id]);
    assert.equal(row.rows[0]!.track, 'js');
    assert.equal(row.rows[0]!.code_spec, null);
    assert.equal(row.rows[0]!.reference_code, null);

    const listJs = await app.inject({
      method: 'GET',
      url: '/api/tasks?track=js',
      headers: { 'accept-language': 'en' },
    });
    assert.equal(listJs.statusCode, 200);
    assert.equal(
      listJs.json().tasks.every((item: { track: string }) => item.track === 'js'),
      true,
    );
    assert.equal(
      listJs.json().tasks.some((item: { id: string }) => item.id === task.id),
      true,
    );

    const listSql = await app.inject({
      method: 'GET',
      url: '/api/tasks?track=sql',
      headers: { 'accept-language': 'en' },
    });
    assert.equal(
      listSql.json().tasks.some((item: { id: string }) => item.id === task.id),
      false,
    );

    const badList = await app.inject({
      method: 'GET',
      url: '/api/tasks?track=python',
      headers: { 'accept-language': 'en' },
    });
    assert.equal(badList.statusCode, 400);
    assert.equal(badList.json().error, 'Unknown track');

    const defaultTrack = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { 'accept-language': 'en' },
      payload: { topic: 'any', difficulty: 'easy', language: 'ru' },
    });
    assert.equal(defaultTrack.statusCode, 202);
    assert.equal(defaultTrack.json().task.track, 'sql');
    createdIds.push(defaultTrack.json().task.id);
  } finally {
    if (createdIds.length > 0) {
      await appPool.query('DELETE FROM tasks WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await app.close();
  }
});

test('code task API hides hidden tests, stores code attempts and debugs only visible tests', async () => {
  await runMigrations();
  const id = await createReadyCodeTask();
  const app = await buildApp();
  try {
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/tasks/${id}`,
      headers: { 'accept-language': 'en' },
    });
    assert.equal(detailRes.statusCode, 200);
    const detail = detailRes.json().task;
    assert.equal(detail.track, 'js');
    assert.equal(detail.code.language, 'js');
    assert.equal(detail.code.entry, 'sumEvenSquares');
    assert.equal(detail.code.starterCode, codeFixture.starterCode);
    assert.deepEqual(detail.code.tests, [
      {
        name: 'visible even values',
        code: "console.log('VISIBLE_LOG'); assert.strictEqual(sumEvenSquares([1, 2, 3, 4]), 20);",
      },
    ]);
    assert.equal('referenceCode' in detail, false);
    assert.equal('code_spec' in detail, false);
    assert.doesNotMatch(detailRes.body, /hidden empty input/);
    assert.doesNotMatch(detailRes.body, /hidden negative even numbers/);
    assert.doesNotMatch(detailRes.body, /hidden only odd numbers/);
    assert.doesNotMatch(detailRes.body, /values\s*\n?\s*\.filter/);

    const missingCode = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/attempts`,
      headers: { 'accept-language': 'en' },
      payload: { sql: 'SELECT 1' },
    });
    assert.equal(missingCode.statusCode, 400);
    assert.equal(missingCode.json().error, 'Enter code');

    const failingCode = `export function sumEvenSquares(values) {
  console.log('attempt', values.length);
  return values.reduce((sum, value) => sum + value, 0);
}`;
    const failRes = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/attempts`,
      headers: { 'accept-language': 'en' },
      payload: { code: failingCode },
    });
    assert.equal(failRes.statusCode, 200);
    const fail = failRes.json();
    assert.equal(fail.passed, false);
    assert.equal(fail.checks.length, 4);
    const visibleCheck = fail.checks.find(
      (check: { visibility: string }) => check.visibility === 'visible',
    );
    assert.equal(visibleCheck.name, 'visible even values');
    assert.equal(visibleCheck.passed, false);
    assert.match(visibleCheck.message, /Test failed: Expected 20 but got 10/);
    assert.match(visibleCheck.logs.join('\n'), /VISIBLE_LOG/);
    assert.match(visibleCheck.logs.join('\n'), /'attempt' 4/);
    const hiddenChecks = fail.checks.filter(
      (check: { visibility: string }) => check.visibility === 'hidden',
    );
    assert.equal(hiddenChecks.length, 3);
    assert.deepEqual(
      hiddenChecks.map((check: { name: string }) => check.name),
      ['Hidden test 1', 'Hidden test 2', 'Hidden test 3'],
    );
    for (const check of hiddenChecks) {
      assert.equal('logs' in check, false);
      assert.ok(
        check.message === 'Check passed' || check.message === 'Hidden test failed',
        check.message,
      );
    }
    assert.doesNotMatch(failRes.body, /HIDDEN_LOG_SECRET/);
    assert.doesNotMatch(failRes.body, /hidden empty input/);
    assert.doesNotMatch(failRes.body, /sumEvenSquares\(\[\]\)/);
    assert.doesNotMatch(failRes.body, /sumEvenSquares\(\[-2, 2, 5\]\)/);

    const storedFail = await appPool.query<{ sql: string | null; code: string | null }>(
      'SELECT sql, code FROM attempts WHERE id = $1',
      [fail.attemptId],
    );
    assert.equal(storedFail.rows[0]!.sql, null);
    assert.equal(storedFail.rows[0]!.code, failingCode);

    const debugRes = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/debug`,
      headers: { 'accept-language': 'en' },
      payload: { code: failingCode },
    });
    assert.equal(debugRes.statusCode, 200);
    const debug = debugRes.json();
    assert.equal(debug.rows, null);
    assert.equal(debug.tables, null);
    assert.equal(debug.code.tests.length, 1);
    assert.equal(debug.code.tests[0].name, 'visible even values');
    assert.equal(debug.code.tests[0].passed, false);
    assert.match(debug.code.tests[0].message, /Expected 20 but got 10/);
    assert.match(debug.code.tests[0].logs.join('\n'), /VISIBLE_LOG/);
    assert.doesNotMatch(debugRes.body, /HIDDEN_LOG_SECRET|hidden empty input/);

    const debugCompileError = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/debug`,
      headers: { 'accept-language': 'ru' },
      payload: { code: 'export function sumEvenSquares( {' },
    });
    assert.equal(debugCompileError.statusCode, 422);
    assert.match(debugCompileError.json().error, /Ошибка компиляции/);

    const goodCode = `export function sumEvenSquares(values) {
  console.log('good', values.length);
  return values
    .filter((value) => value % 2 === 0)
    .reduce((sum, value) => sum + value * value, 0);
}`;
    const goodRes = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/attempts`,
      headers: { 'accept-language': 'en' },
      payload: { code: goodCode },
    });
    assert.equal(goodRes.statusCode, 200);
    const good = goodRes.json();
    assert.equal(good.passed, true);
    assert.equal(good.checks.length, 4);
    assert.equal(
      good.checks.every((check: { passed: boolean }) => check.passed),
      true,
    );
    const goodVisible = good.checks.find(
      (check: { visibility: string }) => check.visibility === 'visible',
    );
    assert.match(goodVisible.logs.join('\n'), /'good' 4/);
    assert.equal(
      good.checks
        .filter((check: { visibility: string }) => check.visibility === 'hidden')
        .every((check: { name: string }) => /^Hidden test \d+$/.test(check.name)),
      true,
    );

    const compileErrRes = await app.inject({
      method: 'POST',
      url: `/api/tasks/${id}/attempts`,
      headers: { 'accept-language': 'en' },
      payload: { code: 'export function sumEvenSquares( {' },
    });
    assert.equal(compileErrRes.statusCode, 200);
    const compileErr = compileErrRes.json();
    assert.equal(compileErr.passed, false);
    assert.equal(compileErr.checks.length, 1);
    assert.equal(compileErr.checks[0].name, 'Code execution');
    assert.equal(compileErr.checks[0].visibility, 'visible');
    assert.match(compileErr.checks[0].message, /Compilation error:/);

    const after = await app.inject({
      method: 'GET',
      url: `/api/tasks/${id}`,
      headers: { 'accept-language': 'en' },
    });
    const attempts = after.json().task.attempts;
    assert.equal(attempts.length, 3);
    assert.equal(attempts.every((item: { sql: string | null }) => item.sql === null), true);
    assert.equal(
      attempts.some((item: { code: string | null }) => item.code === failingCode),
      true,
    );
    assert.equal(
      attempts.some((item: { code: string | null }) => item.code === goodCode),
      true,
    );
    assert.equal(after.json().task.code.tests.length, 1);
    const attemptCount = await appPool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM attempts WHERE task_id = $1',
      [id],
    );
    assert.equal(attemptCount.rows[0]!.count, 3);
  } finally {
    await appPool.query('DELETE FROM tasks WHERE id = $1', [id]);
    await app.close();
  }
});

test.after(async () => {
  await Promise.allSettled([appPool.end(), closeSandboxPools()]);
});

// Keep the UUID import meaningful for generated task ids in future tests without changing the DB.
void randomUUID;
void dropOrphanSandboxes;
