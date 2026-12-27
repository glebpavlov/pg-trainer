import { displayRows } from './canonical.js';
import { DEFAULT_LANGUAGE, type Language } from './i18n.js';
import type { TaskRow } from './generator/worker.js';
import { debugInSandbox, withSandbox } from './sandbox.js';

export interface DebugResponse {
  durationMs: number;
  rows: {
    columns: string[];
    rows: (string | null)[][];
    truncated: boolean;
  } | null;
  tables: {
    name: string;
    columns: string[];
    rows: (string | null)[][];
    changed: boolean;
  }[] | null;
  code?: {
    tests: {
      name: string;
      passed: boolean;
      message: string;
      logs: string[];
    }[];
  } | null;
}

export async function runDebug(
  task: TaskRow,
  sql: string,
  language: Language = DEFAULT_LANGUAGE,
): Promise<DebugResponse> {
  if (task.status !== 'ready' || !task.datasets || !task.schema_model || !task.statement_kind) {
    throw new Error('TASK_NOT_READY');
  }
  const visible = task.datasets.find((dataset) => dataset.visibility === 'visible');
  if (!visible) throw new Error('TASK_NOT_READY');

  const schema = task.schema_model;
  const kind = task.statement_kind;
  const startedAt = Date.now();
  const result = await withSandbox(
    schema,
    visible.rows,
    (schemaName) => debugInSandbox(schemaName, schema, sql, kind, language),
    language,
  );

  return {
    durationMs: Date.now() - startedAt,
    rows: result.rows
      ? {
          columns: result.rows.columns,
          rows: displayRows(result.rows.rows),
          truncated: result.rows.truncated,
        }
      : null,
    tables: result.tables
      ? result.tables.map((table) => ({
          name: table.name,
          columns: table.columns,
          rows: displayRows(table.rows),
          changed: table.changed,
        }))
      : null,
  };
}
