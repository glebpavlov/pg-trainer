import { appPool } from './db.js';
import { DEFAULT_LANGUAGE, t, type Language } from './i18n.js';
import {
  compareExecution,
  executeInSandbox,
  SandboxExecutionError,
  withSandbox,
  type AttemptCheck,
} from './sandbox.js';
import { displayRows, type CanonicalRow } from './canonical.js';
import type { ExpectedDml, ExpectedSelect } from './models.js';
import type { TaskRow } from './generator/worker.js';

interface SelectDetails {
  type: 'select';
  expectedColumns: string[];
  actualColumns: string[];
  expectedRows: CanonicalRow[] | null;
  actualRows: CanonicalRow[] | null;
  ordered?: boolean;
}

interface DmlDetails {
  type: 'dml';
  differences: {
    table: string;
    columns: string[];
    expectedRows: CanonicalRow[];
    actualRows: CanonicalRow[];
  }[];
}

function publicDetails(details: unknown): unknown {
  if (!details || typeof details !== 'object') return undefined;
  const typed = details as SelectDetails | DmlDetails;
  if (typed.type === 'select') {
    return {
      type: 'select',
      expectedColumns: typed.expectedColumns,
      actualColumns: typed.actualColumns,
      expectedRows: typed.expectedRows ? displayRows(typed.expectedRows) : null,
      actualRows: typed.actualRows ? displayRows(typed.actualRows) : null,
      ordered: typed.ordered ?? false,
    };
  }
  if (typed.type === 'dml') {
    return {
      type: 'dml',
      differences: typed.differences.map((difference) => ({
        table: difference.table,
        columns: difference.columns,
        expectedRows: displayRows(difference.expectedRows),
        actualRows: displayRows(difference.actualRows),
      })),
    };
  }
  return undefined;
}

export interface AttemptResponse {
  attemptId: string;
  passed: boolean;
  durationMs: number;
  checks: AttemptCheck[];
}

export async function runAttempt(
  task: TaskRow,
  sql: string,
  language: Language = DEFAULT_LANGUAGE,
): Promise<AttemptResponse> {
  if (task.status !== 'ready' || !task.datasets || !task.schema_model || !task.statement_kind) {
    throw new Error('TASK_NOT_READY');
  }

  const datasets = [...task.datasets].sort((a, b) => {
    if (a.visibility === b.visibility) return 0;
    return a.visibility === 'visible' ? -1 : 1;
  });
  const startedAt = Date.now();
  const checks: AttemptCheck[] = [];

  for (const dataset of datasets) {
    const checkName =
      dataset.visibility === 'visible'
        ? t(language, 'check.sampleData')
        : dataset.description || t(language, 'check.hiddenDataset');
    try {
      const actual = await withSandbox(
        task.schema_model,
        dataset.rows,
        (schemaName) =>
          executeInSandbox(
            schemaName,
            task.schema_model!,
            sql,
            task.statement_kind!,
            language,
          ),
        language,
      );
      const comparison = compareExecution(
        dataset.expected as ExpectedSelect | ExpectedDml,
        actual,
        task.ordered ?? false,
        language,
      );
      checks.push({
        name: checkName,
        visibility: dataset.visibility,
        passed: comparison.passed,
        message: comparison.passed
          ? t(language, 'check.passed')
          : (comparison.reason ?? t(language, 'check.failed')),
        details:
          dataset.visibility === 'visible' && !comparison.passed
            ? publicDetails(comparison.details)
            : undefined,
      });
    } catch (error) {
      if (error instanceof SandboxExecutionError) {
        checks.push({
          name: checkName,
          visibility: dataset.visibility,
          passed: false,
          message: error.message,
        });
        // A syntax error, timeout or runtime error will happen on every dataset.
        break;
      }
      throw error;
    }
  }

  const passed =
    checks.length === datasets.length && checks.every((check) => check.passed);
  const durationMs = Date.now() - startedAt;

  const inserted = await appPool.query<{ id: string }>(
    `INSERT INTO attempts (task_id, sql, passed, checks, duration_ms)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [task.id, sql, passed, JSON.stringify(checks), durationMs],
  );

  return {
    attemptId: inserted.rows[0]!.id,
    passed,
    durationMs,
    checks,
  };
}
