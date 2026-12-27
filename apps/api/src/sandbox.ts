import { randomUUID } from 'node:crypto';
import Cursor from 'pg-cursor';
import type { FieldDef } from 'pg';
import { config } from './config.js';
import { DEFAULT_LANGUAGE, t, type Language } from './i18n.js';
import {
  canonicalizeRows,
  rowsEqual,
  sortCanonicalRows,
  type CanonicalRow,
} from './canonical.js';
import type {
  ExpectedDml,
  ExpectedSelect,
  ExpectedTableState,
  SchemaModel,
  SeedRow,
  StatementKind,
} from './models.js';
import { pg, rawPgTypes } from './pgTypes.js';
import {
  buildInsertStatements,
  compileSchemaSql,
  ModelError,
  quoteIdent,
  validateSchemaModel,
} from './schemaModel.js';

export const MAX_RESULT_ROWS = 200;
export const MAX_STATE_ROWS = 250;
const STATEMENT_TIMEOUT_MS = 3000;

const poolBase = {
  max: 4,
  options: '-c timezone=UTC -c datestyle=ISO,MDY',
  types: rawPgTypes,
} as const;

export const sandboxAdminPool = new pg.Pool({
  connectionString: config.sandboxAdminDbUrl,
  ...poolBase,
});

export const sandboxRunnerPool = new pg.Pool({
  connectionString: config.sandboxRunnerDbUrl,
  ...poolBase,
});

for (const [name, pool] of [
  ['sandbox-admin', sandboxAdminPool],
  ['sandbox-runner', sandboxRunnerPool],
] as const) {
  pool.on('error', (error) => console.error(`[${name}] idle client error:`, error.message));
}

export class SandboxExecutionError extends Error {
  constructor(
    message: string,
    public readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'SandboxExecutionError';
  }
}

export type ExecutionResult =
  | { kind: 'select'; columns: string[]; rows: CanonicalRow[] }
  | { kind: 'dml'; tables: Record<string, ExpectedTableState> };

function newSchemaName(): string {
  return `s_${randomUUID().replaceAll('-', '')}`;
}

function sanitizeDbMessage(
  message: string,
  schemaName: string,
  language: Language = DEFAULT_LANGUAGE,
): string {
  return message
    .replaceAll(`${schemaName}.`, '')
    .replaceAll(schemaName, t(language, 'sandbox.schemaWord'));
}

function pgErrorText(
  error: unknown,
  schemaName: string,
  language: Language = DEFAULT_LANGUAGE,
): string {
  const pgError = error as { message?: string; detail?: string; hint?: string; code?: string };
  let text = pgError.message ?? String(error);
  if (pgError.detail) text += ` ${t(language, 'sandbox.details')} ${pgError.detail}`;
  if (pgError.hint) text += ` ${t(language, 'sandbox.hint')} ${pgError.hint}`;
  return sanitizeDbMessage(text, schemaName, language);
}

function toFriendlyError(
  error: unknown,
  schemaName: string,
  language: Language = DEFAULT_LANGUAGE,
): SandboxExecutionError {
  if (error instanceof SandboxExecutionError) return error;
  if (error instanceof ModelError) return new SandboxExecutionError(error.message);

  const pgError = error as { message?: string; code?: string };
  const message = pgError.message ?? String(error);
  const code = pgError.code ?? null;

  if (/cannot insert multiple commands into a prepared statement/i.test(message)) {
    return new SandboxExecutionError(t(language, 'sandbox.multipleStatements'), code);
  }
  if (code === '25006' || /read-only transaction/i.test(message)) {
    return new SandboxExecutionError(t(language, 'sandbox.readOnly'), code);
  }
  if (code === '57014') {
    return new SandboxExecutionError(
      t(language, 'sandbox.timeout', { seconds: STATEMENT_TIMEOUT_MS / 1000 }),
      code,
    );
  }
  if (code === '42P02') {
    return new SandboxExecutionError(t(language, 'sandbox.parameters'), code);
  }
  if (code === '42601') {
    return new SandboxExecutionError(
      t(language, 'sandbox.syntax', {
        message: sanitizeDbMessage(message, schemaName, language),
      }),
      code,
    );
  }
  return new SandboxExecutionError(
    t(language, 'sandbox.postgres', {
      message: pgErrorText(error, schemaName, language),
    }),
    code,
  );
}

async function createSandbox(
  schema: SchemaModel,
  rows: SeedRow[],
  language: Language = DEFAULT_LANGUAGE,
): Promise<string> {
  validateSchemaModel(schema);
  const schemaName = newSchemaName();
  const client = await sandboxAdminPool.connect();

  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA ${quoteIdent(schemaName)}`);
    for (const statement of compileSchemaSql(schema, schemaName)) {
      await client.query(statement);
    }
    for (const insert of buildInsertStatements(schema, rows, schemaName)) {
      await client.query(insert.text, insert.values);
    }
    await client.query(`GRANT USAGE ON SCHEMA ${quoteIdent(schemaName)} TO trainer_sandbox_runner`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${quoteIdent(
        schemaName,
      )} TO trainer_sandbox_runner`,
    );
    await client.query('COMMIT');
    return schemaName;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The connection may already be broken; the schema gets removed by cleanup below.
    }
    try {
      await client.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schemaName)} CASCADE`);
    } catch {
      // A failed DROP leaves an orphan schema; startup cleanup removes it.
    }
    throw new SandboxExecutionError(
      t(language, 'sandbox.loadFailed', {
        details: pgErrorText(error, schemaName, language),
      }),
    );
  } finally {
    client.release();
  }
}

async function dropSandbox(schemaName: string): Promise<void> {
  try {
    await sandboxAdminPool.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schemaName)} CASCADE`);
  } catch (error) {
    console.error(
      `[sandbox] failed to drop ${schemaName}:`,
      error instanceof Error ? error.message : error,
    );
  }
}

export async function withSandbox<T>(
  schema: SchemaModel,
  rows: SeedRow[],
  callback: (schemaName: string) => Promise<T>,
  language: Language = DEFAULT_LANGUAGE,
): Promise<T> {
  const schemaName = await createSandbox(schema, rows, language);
  try {
    return await callback(schemaName);
  } finally {
    await dropSandbox(schemaName);
  }
}

async function closeCursor(cursor: Cursor): Promise<void> {
  try {
    await cursor.close();
  } catch {
    // Closing the portal after the transaction has been aborted is best-effort.
  }
}

async function queryRowsWithLimit(
  client: import('pg').PoolClient,
  text: string,
  maxRows: number,
  errorMessage: string,
): Promise<{ fields: FieldDef[]; rows: unknown[][] }> {
  const cursor = client.query(
    new Cursor(text, undefined, { rowMode: 'array', types: rawPgTypes as never }),
  ) as unknown as Cursor;
  let rows: unknown[][];
  try {
    rows = (await cursor.read(maxRows + 1)) as unknown[][];
  } catch (error) {
    await closeCursor(cursor);
    throw error;
  }
  const fields = (cursor as unknown as { _result?: { fields?: FieldDef[] } })._result?.fields ?? [];
  await closeCursor(cursor);
  if (rows.length > maxRows) throw new SandboxExecutionError(errorMessage);
  return { fields, rows };
}

async function snapshotTablesOnClient(
  client: import('pg').PoolClient,
  schemaName: string,
  schema: SchemaModel,
  language: Language = DEFAULT_LANGUAGE,
): Promise<Record<string, ExpectedTableState>> {
  const tables: Record<string, ExpectedTableState> = {};
  for (const table of schema.tables) {
    const query = `SELECT * FROM ${quoteIdent(schemaName)}.${quoteIdent(table.name)}`;
    const snapshot = await queryRowsWithLimit(
      client,
      query,
      MAX_STATE_ROWS,
      t(language, 'sandbox.tableTooManyRows', {
        table: table.name,
        limit: MAX_STATE_ROWS,
      }),
    );
    tables[table.name] = {
      columns: snapshot.fields.map((field) => field.name),
      rows: sortCanonicalRows(canonicalizeRows(snapshot.fields, snapshot.rows)),
    };
  }
  return tables;
}

/**
 * Runs one learner/reference statement in a disposable schema. The transaction is
 * always rolled back; SELECT tasks run in a READ ONLY transaction.
 */
export async function executeInSandbox(
  schemaName: string,
  schema: SchemaModel,
  sql: string,
  kind: StatementKind,
  language: Language = DEFAULT_LANGUAGE,
): Promise<ExecutionResult> {
  const client = await sandboxRunnerPool.connect();
  let transactionOpen = false;
  let broken = false;

  try {
    await client.query(kind === 'select' ? 'BEGIN TRANSACTION READ ONLY' : 'BEGIN');
    transactionOpen = true;
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
    await client.query("SET LOCAL lock_timeout = '1500ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '7000ms'");
    await client.query(`SET LOCAL search_path = ${quoteIdent(schemaName)}`);
    const prepareQuery = {
      text: `PREPARE pg_trainer_candidate AS ${sql}`,
      queryMode: 'extended',
    } as unknown as import('pg').QueryConfig;
    await client.query(prepareQuery);

    if (kind === 'select') {
      const cursor = client.query(
        new Cursor('EXECUTE pg_trainer_candidate', undefined, {
          rowMode: 'array',
          types: rawPgTypes as never,
        }),
      ) as unknown as Cursor;
      let rawRows: unknown[][];
      try {
        rawRows = (await cursor.read(MAX_RESULT_ROWS + 1)) as unknown[][];
      } catch (error) {
        await closeCursor(cursor);
        throw error;
      }
      const fields =
        (cursor as unknown as { _result?: { fields?: FieldDef[] } })._result?.fields ?? [];
      await closeCursor(cursor);
      if (rawRows.length > MAX_RESULT_ROWS) {
        throw new SandboxExecutionError(
          t(language, 'sandbox.selectTooManyRows', { limit: MAX_RESULT_ROWS }),
        );
      }
      const columns = fields.map((field) => field.name);
      const rows = canonicalizeRows(fields, rawRows);
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { kind: 'select', columns, rows };
    }

    // DML: execute fully, then compare the final table states with the expected ones.
    await client.query('EXECUTE pg_trainer_candidate');
    const tables = await snapshotTablesOnClient(client, schemaName, schema, language);
    await client.query('ROLLBACK');
    transactionOpen = false;
    return { kind: 'dml', tables };
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
        transactionOpen = false;
      } catch {
        broken = true;
      }
    }
    throw toFriendlyError(error, schemaName, language);
  } finally {
    if (!broken) {
      try {
        await client.query('DEALLOCATE ALL');
      } catch {
        broken = true;
      }
    }
    client.release(broken);
  }
}

export interface DebugExecutionTable {
  name: string;
  columns: string[];
  rows: CanonicalRow[];
  changed: boolean;
}

export interface DebugExecutionResult {
  rows: { columns: string[]; rows: CanonicalRow[]; truncated: boolean } | null;
  tables: DebugExecutionTable[] | null;
}

/**
 * Executes a learner's statement for debugging on a single dataset, without
 * comparing it with the reference answer. SELECT tasks stay READ ONLY; DML tasks
 * report both returned rows (if any) and the final state of every table.
 */
export async function debugInSandbox(
  schemaName: string,
  schema: SchemaModel,
  sql: string,
  kind: StatementKind,
  language: Language = DEFAULT_LANGUAGE,
): Promise<DebugExecutionResult> {
  const client = await sandboxRunnerPool.connect();
  let transactionOpen = false;
  let broken = false;

  try {
    await client.query(kind === 'select' ? 'BEGIN TRANSACTION READ ONLY' : 'BEGIN');
    transactionOpen = true;
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
    await client.query("SET LOCAL lock_timeout = '1500ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '7000ms'");
    await client.query(`SET LOCAL search_path = ${quoteIdent(schemaName)}`);
    const prepareQuery = {
      text: `PREPARE pg_trainer_candidate AS ${sql}`,
      queryMode: 'extended',
    } as unknown as import('pg').QueryConfig;
    await client.query(prepareQuery);

    const before =
      kind === 'dml' ? await snapshotTablesOnClient(client, schemaName, schema, language) : null;

    const cursor = client.query(
      new Cursor('EXECUTE pg_trainer_candidate', undefined, {
        rowMode: 'array',
        types: rawPgTypes as never,
      }),
    ) as unknown as Cursor;
    let rawRows: unknown[][];
    try {
      rawRows = (await cursor.read(MAX_RESULT_ROWS + 1)) as unknown[][];
    } catch (error) {
      await closeCursor(cursor);
      throw error;
    }
    const fields =
      (cursor as unknown as { _result?: { fields?: FieldDef[] } })._result?.fields ?? [];
    await closeCursor(cursor);

    let rows: DebugExecutionResult['rows'] = null;
    if (fields.length > 0) {
      const truncated = rawRows.length > MAX_RESULT_ROWS;
      const limited = truncated ? rawRows.slice(0, MAX_RESULT_ROWS) : rawRows;
      rows = {
        columns: fields.map((field) => field.name),
        rows: canonicalizeRows(fields, limited),
        truncated,
      };
    }

    let tables: DebugExecutionResult['tables'] = null;
    if (before) {
      const after = await snapshotTablesOnClient(client, schemaName, schema, language);
      tables = schema.tables.map((table) => {
        const previous = before[table.name]!;
        const state = after[table.name]!;
        return {
          name: table.name,
          columns: state.columns,
          rows: state.rows,
          changed: !rowsEqual(previous.rows, state.rows, false),
        };
      });
    }

    await client.query('ROLLBACK');
    transactionOpen = false;
    return { rows, tables };
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
        transactionOpen = false;
      } catch {
        broken = true;
      }
    }
    throw toFriendlyError(error, schemaName, language);
  } finally {
    if (!broken) {
      try {
        await client.query('DEALLOCATE ALL');
      } catch {
        broken = true;
      }
    }
    client.release(broken);
  }
}

export async function snapshotState(
  schemaName: string,
  schema: SchemaModel,
  language: Language = DEFAULT_LANGUAGE,
): Promise<Record<string, ExpectedTableState>> {
  const client = await sandboxRunnerPool.connect();
  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
    await client.query(`SET LOCAL search_path = ${quoteIdent(schemaName)}`);
    const tables = await snapshotTablesOnClient(client, schemaName, schema, language);
    await client.query('ROLLBACK');
    return tables;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore cleanup error
    }
    throw toFriendlyError(error, schemaName, language);
  } finally {
    client.release();
  }
}

export function dmlStateChanged(
  before: Record<string, ExpectedTableState>,
  after: Record<string, ExpectedTableState>,
): boolean {
  const tables = Object.keys(after);
  return tables.some((table) => {
    const a = before[table];
    const b = after[table];
    if (!a || !b || a.rows.length !== b.rows.length) return true;
    return JSON.stringify(a.rows) !== JSON.stringify(b.rows);
  });
}

/**
 * Compares candidate output with the expected value produced when the task was generated.
 * For the visible dataset we also build human-readable details for the UI.
 */
export interface AttemptCheck {
  name: string;
  visibility: 'visible' | 'hidden';
  passed: boolean;
  message: string;
  details?: unknown;
  logs?: string[];
}

export function compareExecution(
  expected: ExpectedSelect | ExpectedDml,
  actual: ExecutionResult,
  ordered: boolean,
  language: Language = DEFAULT_LANGUAGE,
): { passed: boolean; reason?: string; details?: unknown } {
  if (expected.kind === 'select' && actual.kind === 'select') {
    const expectedColumns = expected.columns.map((name) => name.toLowerCase());
    const actualColumns = actual.columns.map((name) => name.toLowerCase());
    if (expectedColumns.length !== actualColumns.length) {
      return {
        passed: false,
        reason: t(language, 'compare.columnCount', {
          expected: expectedColumns.length,
          actual: actualColumns.length,
        }),
        details: {
          type: 'select',
          expectedColumns: expected.columns,
          actualColumns: actual.columns,
          expectedRows: null,
          actualRows: null,
        },
      };
    }
    if (expectedColumns.some((name, index) => name !== actualColumns[index])) {
      return {
        passed: false,
        reason: t(language, 'compare.columnMismatch'),
        details: {
          type: 'select',
          expectedColumns: expected.columns,
          actualColumns: actual.columns,
          expectedRows: null,
          actualRows: null,
        },
      };
    }
    const same = rowsEqual(expected.rows, actual.rows, ordered);
    if (same) return { passed: true };
    return {
      passed: false,
      reason: t(language, ordered ? 'compare.rowOrder' : 'compare.rowSet'),
      details: {
        type: 'select',
        expectedColumns: expected.columns,
        actualColumns: actual.columns,
        expectedRows: expected.rows,
        actualRows: actual.rows,
        ordered,
      },
    };
  }

  if (expected.kind === 'dml' && actual.kind === 'dml') {
    const tableNames = Object.keys(expected.tables);
    const differences: {
      table: string;
      columns: string[];
      expectedRows: CanonicalRow[];
      actualRows: CanonicalRow[];
    }[] = [];
    for (const table of tableNames) {
      const expectedTable = expected.tables[table]!;
      const actualTable = actual.tables[table];
      if (!actualTable) {
        differences.push({
          table,
          columns: expectedTable.columns,
          expectedRows: expectedTable.rows,
          actualRows: [],
        });
        continue;
      }
      if (!rowsEqual(expectedTable.rows, actualTable.rows, false)) {
        differences.push({
          table,
          columns: expectedTable.columns,
          expectedRows: expectedTable.rows,
          actualRows: actualTable.rows,
        });
      }
    }
    if (differences.length === 0) return { passed: true };
    return {
      passed: false,
      reason: t(language, 'compare.dmlState'),
      details: {
        type: 'dml',
        differences,
      },
    };
  }

  return { passed: false, reason: t(language, 'compare.kindMismatch') };
}

export async function dropOrphanSandboxes(): Promise<void> {
  const result = await sandboxAdminPool.query<{ schema_name: string }>(
    `SELECT schema_name
     FROM information_schema.schemata
     WHERE schema_name LIKE 's\\_%' ESCAPE '\\'
       AND schema_name NOT IN ('pg_catalog', 'information_schema')`,
  );
  for (const row of result.rows) {
    await dropSandbox(row.schema_name);
  }
}

export async function closeSandboxPools(): Promise<void> {
  await Promise.allSettled([sandboxAdminPool.end(), sandboxRunnerPool.end()]);
}
