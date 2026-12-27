import { DEFAULT_LANGUAGE, t, type Language } from '../i18n.js';
import type { TaskRow } from '../generator/worker.js';
import type { DebugResponse } from '../debug.js';
import { runCodeTests } from './runner.js';
import type { CodeSpec } from './types.js';
import { formatCodeError } from './types.js';

export class CodeDebugError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodeDebugError';
  }
}

export interface CodeDebugTestResult {
  name: string;
  passed: boolean;
  message: string;
  logs: string[];
}

export interface CodeDebugResult {
  tests: CodeDebugTestResult[];
}

export async function runCodeDebug(
  task: TaskRow,
  code: string,
  language: Language = DEFAULT_LANGUAGE,
): Promise<DebugResponse> {
  if (task.status !== 'ready' || !task.code_spec) {
    throw new Error('TASK_NOT_READY');
  }
  const spec = task.code_spec as CodeSpec;
  const visibleTests = spec.tests.filter((test) => test.visibility === 'visible');
  if (visibleTests.length === 0) throw new CodeDebugError(t(language, 'code.noTests'));

  const startedAt = Date.now();
  const result = await runCodeTests(code, spec, visibleTests);
  const durationMs = Date.now() - startedAt;
  if (result.error) {
    throw new CodeDebugError(formatCodeError(result.error, language));
  }

  const codeResult: CodeDebugResult = {
    tests: result.tests.map((test) => ({
      name: test.name,
      passed: test.passed,
      message: test.passed
        ? t(language, 'check.passed')
        : t(language, 'code.testFailed', {
            details: test.message || t(language, 'code.testFailedGeneric'),
          }),
      logs: test.logs,
    })),
  };

  return {
    durationMs,
    rows: null,
    tables: null,
    code: codeResult,
  };
}
