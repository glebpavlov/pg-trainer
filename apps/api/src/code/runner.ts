import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { CodeLanguage, CodeSpec, CodeSuiteError, CodeSuiteResult, CodeTest, CodeTestResult } from './types.js';
import { clipText } from './types.js';

const RUNNER_CHILD = fileURLToPath(new URL('./runnerChild.mjs', import.meta.url));
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const RESULT_MARKER = '__PG_TRAINER_CODE_RESULT__';

const DEFAULT_TOTAL_TIMEOUT_MS = 8000;
const DEFAULT_TEST_TIMEOUT_MS = 2500;

export interface CodeRunOptions {
  totalTimeoutMs?: number;
  testTimeoutMs?: number;
  syncTimeoutMs?: number;
  evalTimeoutMs?: number;
}

interface ChildTestResult {
  index: number;
  passed: boolean;
  message?: string;
  logs?: string[];
}

interface ChildOutput {
  error?: {
    kind?: string;
    entry?: string;
    details?: string;
  };
  tests?: ChildTestResult[];
}

function formatEsbuildError(error: unknown): string {
  if (error && typeof error === 'object' && 'errors' in error) {
    const errors = (error as { errors?: unknown }).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      return clipText(
        errors
          .slice(0, 4)
          .map((item) => {
            const record = item as {
              text?: unknown;
              location?: { line?: unknown; column?: unknown } | null;
            };
            const text = String(record.text ?? 'build error');
            const location = record.location;
            if (location && typeof location.line === 'number') {
              return `${text} (line ${location.line}${
                typeof location.column === 'number' ? `, column ${location.column}` : ''
              })`;
            }
            return text;
          })
          .join('; '),
        1200,
      );
    }
  }
  if (error instanceof Error) return clipText(error.message, 1200);
  return clipText(String(error), 1200);
}

async function bundleCandidate(
  code: string,
  language: CodeLanguage,
): Promise<{ bundle: string } | { compileError: string }> {
  try {
    const result = await build({
      stdin: {
        contents: code,
        loader: language === 'ts' ? 'ts' : 'js',
        sourcefile: language === 'ts' ? 'solution.ts' : 'solution.js',
        resolveDir: PROJECT_ROOT,
      },
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'browser',
      target: 'es2022',
      logLevel: 'silent',
      plugins: [
        {
          name: 'allow-rxjs-only',
          setup(buildApi) {
            buildApi.onResolve({ filter: /.*/ }, (args) => {
              if (args.kind === 'entry-point') return undefined;
              const fromDependency =
                args.importer.includes('/node_modules/') ||
                args.importer.includes('\\node_modules\\');
              if (!fromDependency) {
                if (args.path === 'rxjs' || args.path.startsWith('rxjs/')) {
                  return undefined;
                }
                return {
                  errors: [
                    {
                      text: `Only imports from "rxjs" are allowed (not "${args.path}")`,
                    },
                  ],
                };
              }
              return undefined;
            });
          },
        },
      ],
    });
    return { bundle: result.outputFiles?.[0]?.text ?? '' };
  } catch (error) {
    return { compileError: formatEsbuildError(error) };
  }
}

function runChild(
  job: Record<string, unknown>,
  totalTimeoutMs: number,
): Promise<{ output: ChildOutput | null; timedOut: boolean; details: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--max-old-space-size=128',
        '--permission',
        `--allow-fs-read=${RUNNER_CHILD}`,
        '--no-warnings',
        RUNNER_CHILD,
      ],
      {
        cwd: path.dirname(RUNNER_CHILD),
        env: {},
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let overflow = false;

    const finish = (result: { output: ChildOutput | null; timedOut: boolean; details: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill('SIGKILL');
      } catch {
        // Already gone.
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      finish({
        output: null,
        timedOut: true,
        details: `Code execution exceeded ${Math.round(totalTimeoutMs / 1000)} s`,
      });
    }, totalTimeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (overflow) return;
      stdout += chunk.toString('utf8');
      if (stdout.length > 256 * 1024) {
        overflow = true;
        finish({ output: null, timedOut: false, details: 'Runner output exceeded the limit' });
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 8000) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      finish({
        output: null,
        timedOut: false,
        details: `Could not start the code runner: ${error.message}`,
      });
    });
    child.on('close', (code) => {
      if (settled) return;
      const lines = stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const resultLine = [...lines].reverse().find((line) => line.startsWith(RESULT_MARKER));
      if (!resultLine) {
        const details =
          stderr.trim() ||
          stdout.trim() ||
          `The code runner exited with code ${code ?? 'unknown'}`;
        finish({ output: null, timedOut: false, details: clipText(details, 800) });
        return;
      }
      try {
        const output = JSON.parse(resultLine.slice(RESULT_MARKER.length)) as ChildOutput;
        finish({ output, timedOut: false, details: '' });
      } catch (error) {
        finish({
          output: null,
          timedOut: false,
          details: `Invalid runner response: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
    });

    try {
      child.stdin.end(JSON.stringify(job));
    } catch (error) {
      finish({
        output: null,
        timedOut: false,
        details: `Could not send code to the runner: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    }
  });
}

function toSuiteError(error: ChildOutput['error']): CodeSuiteError {
  switch (error?.kind) {
    case 'missingExport':
      return { kind: 'missingExport', entry: error.entry ?? '?' };
    case 'internal':
      return { kind: 'internal', details: error.details ?? 'Internal runner error' };
    default:
      return {
        kind: 'internal',
        details: error?.details ?? error?.kind ?? 'Unknown runner error',
      };
  }
}

export async function runCodeTests(
  code: string,
  spec: Pick<CodeSpec, 'language' | 'entry'>,
  tests: CodeTest[],
  options: CodeRunOptions = {},
): Promise<CodeSuiteResult> {
  const startedAt = Date.now();
  const totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  const compiled = await bundleCandidate(code, spec.language);
  if ('compileError' in compiled) {
    return {
      error: { kind: 'compile', details: compiled.compileError },
      tests: [],
      durationMs: Date.now() - startedAt,
    };
  }

  if (tests.length === 0) {
    return { error: null, tests: [], durationMs: Date.now() - startedAt };
  }

  const result = await runChild(
    {
      bundle: compiled.bundle,
      entry: spec.entry,
      tests: tests.map((test) => ({ name: test.name, code: test.code })),
      totalTimeoutMs,
      testTimeoutMs: options.testTimeoutMs ?? DEFAULT_TEST_TIMEOUT_MS,
      syncTimeoutMs: options.syncTimeoutMs ?? 1000,
      evalTimeoutMs: options.evalTimeoutMs ?? 1000,
    },
    totalTimeoutMs,
  );

  if (result.timedOut) {
    return {
      error: {
        kind: 'timeout',
        seconds: Math.max(1, Math.round(totalTimeoutMs / 1000)),
      },
      tests: [],
      durationMs: Date.now() - startedAt,
    };
  }

  if (!result.output) {
    return {
      error: { kind: 'internal', details: result.details || 'The runner produced no result' },
      tests: [],
      durationMs: Date.now() - startedAt,
    };
  }

  if (result.output.error) {
    return {
      error: toSuiteError(result.output.error),
      tests: [],
      durationMs: Date.now() - startedAt,
    };
  }

  const rawTests = Array.isArray(result.output.tests) ? result.output.tests : [];
  const byIndex = new Map(rawTests.map((test) => [test.index, test]));
  const mapped: CodeTestResult[] = tests.map((test, index) => {
    const raw = byIndex.get(index);
    return {
      index,
      name: test.name,
      visibility: test.visibility,
      passed: raw?.passed === true,
      message:
        raw?.passed === true
          ? ''
          : clipText(raw?.message || 'The test did not finish', 700),
      logs: Array.isArray(raw?.logs)
        ? raw.logs.filter((line): line is string => typeof line === 'string').slice(0, 20)
        : [],
    };
  });

  return {
    error: null,
    tests: mapped,
    durationMs: Date.now() - startedAt,
  };
}
