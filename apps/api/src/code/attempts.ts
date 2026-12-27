import { appPool } from '../db.js';
import type { AttemptResponse } from '../attempts.js';
import { DEFAULT_LANGUAGE, t, type Language } from '../i18n.js';
import type { TaskRow } from '../generator/worker.js';
import { runCodeTests } from './runner.js';
import type { CodeSpec } from './types.js';
import { formatCodeError } from './types.js';

export interface CodeCheck {
  name: string;
  visibility: 'visible' | 'hidden';
  passed: boolean;
  message: string;
  logs?: string[];
}

function visibleFailureMessage(message: string, language: Language): string {
  return t(language, 'code.testFailed', {
    details: message || t(language, 'code.testFailedGeneric'),
  });
}

export async function runCodeAttempt(
  task: TaskRow,
  code: string,
  language: Language = DEFAULT_LANGUAGE,
): Promise<AttemptResponse> {
  if (task.status !== 'ready' || !task.code_spec) {
    throw new Error('TASK_NOT_READY');
  }
  const spec = task.code_spec as CodeSpec;
  const startedAt = Date.now();
  const result = await runCodeTests(code, spec, spec.tests);
  const checks: CodeCheck[] = [];

  if (result.error) {
    checks.push({
      name: t(language, 'check.codeExecution'),
      visibility: 'visible',
      passed: false,
      message: formatCodeError(result.error, language),
    });
  } else {
    let hiddenNumber = 0;
    for (const test of result.tests) {
      if (test.visibility === 'hidden') {
        hiddenNumber += 1;
        checks.push({
          name: t(language, 'code.hiddenTestName', { number: hiddenNumber }),
          visibility: 'hidden',
          passed: test.passed,
          message: test.passed
            ? t(language, 'check.passed')
            : t(language, 'code.hiddenTestFailed'),
        });
        continue;
      }
      checks.push({
        name: test.name,
        visibility: 'visible',
        passed: test.passed,
        message: test.passed
          ? t(language, 'check.passed')
          : visibleFailureMessage(test.message, language),
        logs: test.logs,
      });
    }
  }

  const passed = checks.length > 0 && checks.every((check) => check.passed);
  const durationMs = Date.now() - startedAt;
  const inserted = await appPool.query<{ id: string }>(
    `INSERT INTO attempts (task_id, code, passed, checks, duration_ms)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [task.id, code, passed, JSON.stringify(checks), durationMs],
  );

  return {
    attemptId: inserted.rows[0]!.id,
    passed,
    durationMs,
    checks,
  };
}
