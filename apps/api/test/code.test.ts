import test from 'node:test';
import assert from 'node:assert/strict';
import { ZodError } from 'zod';
import { t } from '../src/i18n.js';
import { getTopic } from '../src/models.js';
import { runCodeTests } from '../src/code/runner.js';
import {
  buildCodeSystemPrompt,
  buildCodeUserPrompt,
} from '../src/code/prompt.js';
import { parseCodeDraft } from '../src/code/draftSchema.js';
import { CodeDraftRejectedError, validateCodeDraft } from '../src/code/validate.js';
import type { CodeLanguage, CodeSpec, CodeTaskDraft, CodeTest } from '../src/code/types.js';

function tests(): CodeTest[] {
  return [
    {
      name: 'even values are squared and summed',
      visibility: 'visible',
      code: 'assert.strictEqual(sumEvenSquares([1, 2, 3, 4]), 20);',
    },
    {
      name: 'empty input returns zero',
      visibility: 'hidden',
      code: 'assert.strictEqual(sumEvenSquares([]), 0);',
    },
    {
      name: 'negative even numbers are included',
      visibility: 'hidden',
      code: 'assert.strictEqual(sumEvenSquares([-2, 2, 5]), 8);',
    },
    {
      name: 'odd values are ignored',
      visibility: 'hidden',
      code: 'assert.strictEqual(sumEvenSquares([1, 3, 5]), 0);',
    },
  ];
}

function draft(overrides: Partial<CodeTaskDraft> = {}): CodeTaskDraft {
  return {
    title: 'Sum squares of even numbers',
    prompt:
      'Implement an exported function sumEvenSquares(values) that takes an array of numbers and returns the sum of squares of all even numbers. Do not mutate the input.',
    codeLanguage: 'js',
    entry: 'sumEvenSquares',
    starterCode:
      'export function sumEvenSquares(values) {\n  // TODO: sum squares of even numbers\n  return 0;\n}',
    referenceCode:
      'export function sumEvenSquares(values) {\n  return values.filter((value) => value % 2 === 0).reduce((sum, value) => sum + value * value, 0);\n}',
    tests: tests(),
    hints: ['Filter or inspect each number.', 'Use value % 2 === 0.', 'Reduce the even squares.'],
    explanation:
      '## What to do\n\nReturn the sum of squares of even values. Filter the array, square each remaining value and reduce the result.\n\n## Reference solution\n\n```js\nexport function sumEvenSquares(values) { return values.filter((v) => v % 2 === 0).reduce((s, v) => s + v * v, 0); }\n```',
    successFeedback: "Yes, that's right! Filtering and reducing handles every edge case cleanly.",
    ...overrides,
  };
}

function spec(language: CodeLanguage = 'js'): Pick<CodeSpec, 'language' | 'entry'> {
  return { language, entry: 'sumEvenSquares' };
}

test('runner executes JavaScript tests and captures console output', async () => {
  const code = `export function sumEvenSquares(values) {
    console.log('received', values.length);
    return values.filter((value) => value % 2 === 0).reduce((sum, value) => sum + value * value, 0);
  }`;
  const result = await runCodeTests(code, spec(), tests());
  assert.equal(result.error, null);
  assert.equal(result.tests.length, 4);
  assert.equal(result.tests.every((item) => item.passed), true);
  assert.match(result.tests[0]!.logs.join('\n'), /'received' 4/);
  assert.match(result.tests[1]!.logs.join('\n'), /'received' 0/);
});

test('runner reports failed assertions and visible failure messages', async () => {
  const code = 'export function sumEvenSquares(values) { return values.length; }';
  const result = await runCodeTests(code, spec(), tests());
  assert.equal(result.error, null);
  assert.equal(result.tests[0]!.passed, false);
  assert.match(result.tests[0]!.message, /Expected 20 but got 4/);
  assert.equal(result.tests[1]!.passed, true);
  assert.equal(result.tests[2]!.passed, false);
});

test('runner returns compile, missing export and import restriction errors', async () => {
  const broken = await runCodeTests(
    'export function sumEvenSquares(values) { return values;',
    spec(),
    tests(),
  );
  assert.equal(broken.error?.kind, 'compile');
  assert.match(broken.error?.details ?? '', /Expected|Unterminated|Unexpected/i);

  const missing = await runCodeTests(
    'export function anotherName() { return 0; }',
    spec(),
    tests(),
  );
  assert.equal(missing.error?.kind, 'missingExport');
  assert.equal(missing.error?.entry, 'sumEvenSquares');

  const badImport = await runCodeTests(
    "import fs from 'node:fs';\nexport function sumEvenSquares() { return fs; }",
    spec(),
    tests(),
  );
  assert.equal(badImport.error?.kind, 'compile');
  assert.match(badImport.error?.details ?? '', /Only imports from "rxjs" are allowed/);

  const relativeImport = await runCodeTests(
    "import helper from './helper.js';\nexport function sumEvenSquares() { return helper; }",
    spec(),
    tests(),
  );
  assert.equal(relativeImport.error?.kind, 'compile');
  assert.match(relativeImport.error?.details ?? '', /Only imports from "rxjs" are allowed/);
});

test('runner isolates process, require, fetch and eval', async () => {
  const code = `export function sumEvenSquares() {
    let evalBlocked = false;
    try {
      eval('1 + 1');
    } catch {
      evalBlocked = true;
    }
    return [typeof process, typeof require, typeof fetch, evalBlocked].join(',');
  }`;
  const result = await runCodeTests(code, spec(), [
    {
      name: 'sandbox globals are unavailable',
      visibility: 'visible',
      code: "assert.strictEqual(sumEvenSquares(), 'undefined,undefined,undefined,true');",
    },
  ]);
  assert.equal(result.error, null);
  assert.equal(result.tests[0]!.passed, true, result.tests[0]!.message);
});

test('runner supports async functions, promises and rejects assertions', async () => {
  const code = `export async function sumEvenSquares(values) {
    await Promise.resolve();
    if (!Array.isArray(values)) throw new TypeError('values must be an array');
    return values.filter((value) => value % 2 === 0).reduce((sum, value) => sum + value * value, 0);
  }`;
  const result = await runCodeTests(code, spec(), [
    {
      name: 'async result resolves',
      visibility: 'visible',
      code: 'assert.strictEqual(await sumEvenSquares([2, 3]), 4);',
    },
    {
      name: 'async errors reject',
      visibility: 'hidden',
      code: "await assert.rejects(() => sumEvenSquares('nope'), /must be an array/);",
    },
  ]);
  assert.equal(result.error, null);
  assert.equal(result.tests.every((item) => item.passed), true);
});

test('runner supports TypeScript and RxJS observables with collect()', async () => {
  const code = `import { filter, from, map } from 'rxjs';

export function sumEvenSquares(values: number[]) {
  return from(values).pipe(
    filter((value: number) => value % 2 === 0),
    map((value: number) => value * value),
  );
}`;
  const result = await runCodeTests(code, { language: 'ts', entry: 'sumEvenSquares' }, [
    {
      name: 'emits squared even values',
      visibility: 'visible',
      code: 'assert.deepStrictEqual(await collect(sumEvenSquares([1, 2, 3, 4])), [4, 16]);',
    },
    {
      name: 'completes on empty input',
      visibility: 'hidden',
      code: 'assert.deepStrictEqual(await collect(sumEvenSquares([])), []);',
    },
  ]);
  assert.equal(result.error, null);
  assert.equal(result.tests.every((item) => item.passed), true, result.tests[0]?.message);
});

test('runner times out hanging promises and infinite loops', async () => {
  const hanging = await runCodeTests(
    'export function sumEvenSquares() { return new Promise(() => {}); }',
    spec(),
    [
      {
        name: 'never settles',
        visibility: 'visible',
        code: 'await sumEvenSquares();',
      },
    ],
    { testTimeoutMs: 150, totalTimeoutMs: 3000 },
  );
  assert.equal(hanging.error, null);
  assert.equal(hanging.tests[0]!.passed, false);
  assert.match(hanging.tests[0]!.message, /timed out/i);

  const looping = await runCodeTests(
    'export function sumEvenSquares() { while (true) {} }',
    spec(),
    [
      {
        name: 'infinite loop',
        visibility: 'visible',
        code: 'assert.strictEqual(sumEvenSquares(), 0);',
      },
    ],
    { syncTimeoutMs: 150, testTimeoutMs: 500, evalTimeoutMs: 300, totalTimeoutMs: 3000 },
  );
  assert.equal(looping.tests[0]!.passed, false);
  assert.match(looping.tests[0]!.message, /timed out/i);
});

test('validateCodeDraft accepts a valid task and keeps hidden tests server-side in the spec', async () => {
  const topic = getTopic('js-basics');
  const validated = await validateCodeDraft(draft(), topic);
  assert.equal(validated.language, 'js');
  assert.equal(validated.entry, 'sumEvenSquares');
  assert.equal(validated.tests.length, 4);
  assert.equal(validated.tests.filter((item) => item.visibility === 'hidden').length, 3);
  assert.equal(validated.starterCode, draft().starterCode);
});

test('validateCodeDraft rejects broken, leaking or invalid reference and starter code', async () => {
  const topic = getTopic('js-basics');
  const failedReference = draft({
    referenceCode:
      'export function sumEvenSquares(values) { return values.reduce((sum, value) => sum + value, 0); }',
  });
  await assert.rejects(
    () => validateCodeDraft(failedReference, topic),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /referenceCode failed visible test/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({ starterCode: draft().referenceCode }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /must not contain the full reference solution/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({
          starterCode: `// skeleton\n${draft().referenceCode}`,
        }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /must not embed referenceCode/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({
          starterCode: draft()
            .referenceCode.replace('\n  ', '\n    ')
            .replace('return values', 'return values'),
        }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /must not contain the full reference solution/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({
          starterCode:
            "throw new Error('broken module');\nexport function sumEvenSquares(values) { return 0; }",
        }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError &&
      /starterCode must load without runtime errors/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({
          starterCode: 'export function wrongName(values) { return 0; }',
        }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError &&
      /starterCode must be valid and export function "sumEvenSquares"/.test(error.message),
  );

  await assert.rejects(
    () =>
      validateCodeDraft(
        draft({
          referenceCode:
            "import fs from 'node:fs';\nexport function sumEvenSquares() { return fs; }",
        }),
        topic,
      ),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /does not compile\/run/.test(error.message),
  );
});

test('validateCodeDraft enforces topic language and RxJS import rules', async () => {
  await assert.rejects(
    () => validateCodeDraft(draft({ codeLanguage: 'ts' }), getTopic('js-basics')),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /codeLanguage must be "js"/.test(error.message),
  );

  const tsTopic = getTopic('js-ts');
  const tsDraft = draft({
    codeLanguage: 'ts',
    entry: 'sumEvenSquares',
    referenceCode:
      'export function sumEvenSquares(values: number[]): number {\n  return values.filter((value) => value % 2 === 0).reduce((sum, value) => sum + value * value, 0);\n}',
    starterCode:
      'export function sumEvenSquares(values: number[]): number {\n  // TODO\n  return 0;\n}',
  });
  const validated = await validateCodeDraft(tsDraft, tsTopic);
  assert.equal(validated.language, 'ts');

  await assert.rejects(
    () => validateCodeDraft(draft({ codeLanguage: 'js' }), tsTopic),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /codeLanguage must be "ts"/.test(error.message),
  );

  const rxDraft = draft({
    codeLanguage: 'ts',
    referenceCode:
      'export function sumEvenSquares(values: number[]) { return values.filter((value) => value % 2 === 0).reduce((sum, value) => sum + value * value, 0); }',
  });
  await assert.rejects(
    () => validateCodeDraft(rxDraft, getTopic('rxjs-core')),
    (error: unknown) =>
      error instanceof CodeDraftRejectedError && /RxJS tasks must import from "rxjs"/.test(error.message),
  );

  const rxValid = draft({
    codeLanguage: 'ts',
    tests: [
      {
        name: 'collects squared even values',
        visibility: 'visible',
        code: 'assert.deepStrictEqual(await collect(sumEvenSquares([2, 3])), [4]);',
      },
      {
        name: 'handles empty stream',
        visibility: 'hidden',
        code: 'assert.deepStrictEqual(await collect(sumEvenSquares([])), []);',
      },
      {
        name: 'filters negative odds',
        visibility: 'hidden',
        code: 'assert.deepStrictEqual(await collect(sumEvenSquares([-1, -2, 4])), [4, 16]);',
      },
      {
        name: 'returns multiple emissions',
        visibility: 'hidden',
        code: 'assert.deepStrictEqual(await collect(sumEvenSquares([2, 4, 6])), [4, 16, 36]);',
      },
    ],
    referenceCode:
      "import { filter, from, map } from 'rxjs';\nexport function sumEvenSquares(values: number[]) {\n  return from(values).pipe(filter((value: number) => value % 2 === 0), map((value: number) => value * value));\n}",
    starterCode:
      "import { Observable } from 'rxjs';\nexport function sumEvenSquares(values: number[]): Observable<number> {\n  // TODO\n  return new Observable<number>();\n}",
  });
  const rxSpec = await validateCodeDraft(rxValid, getTopic('rxjs-core'));
  assert.equal(rxSpec.tests.length, 4);
  assert.equal(rxSpec.language, 'ts');
});

test('validateCodeDraft validates test shape, names and entry usage', async () => {
  const topic = getTopic('js-basics');
  const reject = async (candidate: CodeTaskDraft, pattern: RegExp) => {
    await assert.rejects(
      () => validateCodeDraft(candidate, topic),
      (error: unknown) => error instanceof CodeDraftRejectedError && pattern.test(error.message),
    );
  };

  await reject(draft({ tests: tests().slice(0, 3) }), /4 to 6 cases/);
  await reject(
    draft({
      tests: [
        ...tests().slice(0, 2),
        { name: 'second visible', visibility: 'visible', code: 'assert.ok(sumEvenSquares([2]) === 4);' },
        { name: 'third visible', visibility: 'visible', code: 'assert.ok(sumEvenSquares([]) === 0);' },
        { name: 'fourth visible', visibility: 'visible', code: 'assert.ok(sumEvenSquares([4]) === 16);' },
      ],
    }),
    /visible tests/,
  );
  await reject(
    draft({
      tests: tests().map((item, index) =>
        index === 1 ? { ...item, name: tests()[0]!.name } : item,
      ),
    }),
    /duplicate test name/,
  );
  await reject(
    draft({
      tests: tests().map((item, index) =>
        index === 1 ? { ...item, code: 'sumEvenSquares([]);' } : item,
      ),
    }),
    /must use the provided assert helper/,
  );
  await reject(
    draft({
      tests: tests().map((item, index) =>
        index === 1 ? { ...item, code: 'assert.strictEqual(1, 1);' } : item,
      ),
    }),
    /must call the exported function/,
  );
  for (const [entry, pattern] of [
    ['class', /reserved name/],
    ['bad-name', /not a valid JavaScript identifier/],
    ['process', /reserved name/],
    ['entry', /reserved name/],
  ] as const) {
    await reject(draft({ entry }), pattern);
  }

  await reject(draft({ prompt: 'too short' }), /prompt is too short/);
  await reject(draft({ hints: ['only one'] }), /at least two hints/);
  await reject(
    draft({
      hints: [' hint one ', ' hint two ', ' hint three '],
      explanation: 'short',
    }),
    /explanation is missing or too short/,
  );
  await reject(
    draft({
      tests: tests().map((item, index) =>
        index === 1
          ? { ...item, code: "import x from 'rxjs'; assert.ok(sumEvenSquares([]));" }
          : item,
      ),
    }),
    /must not contain imports/,
  );
});

test('code prompt builds localized language, topic and feedback instructions', () => {
  const rx = getTopic('rxjs-core');
  const english = buildCodeSystemPrompt(rx, 'medium', 'en');
  assert.match(english, /All learner-facing natural-language text MUST be written in English/);
  assert.match(english, /codeLanguage MUST be "ts"/);
  assert.match(english, /RXJS RULES/);
  assert.match(english, /collect\(/);
  assert.match(english, /## Reference solution/);
  assert.doesNotMatch(english, /## Эталонное решение/);

  const russian = buildCodeSystemPrompt(getTopic('js-basics'), 'easy', 'ru');
  assert.match(russian, /MUST be written in Russian/);
  assert.match(russian, /codeLanguage MUST be "js"/);
  assert.match(russian, /## Эталонное решение/);
  assert.doesNotMatch(russian, /## Reference solution/);

  const user = buildCodeUserPrompt({
    topic: getTopic('js-async'),
    difficulty: 'easy',
    language: 'en',
    nonce: 'abc123',
    recentTitles: ['Old task'],
    feedback: 'test naming failed',
  });
  assert.match(user, /Write all learner-facing text in English/);
  assert.match(user, /old exercise|Recently used exercise titles/);
  assert.match(user, /Old task/);
  assert.match(user, /test naming failed/);
  assert.match(user, /abc123/);
});

test('parseCodeDraft validates JSON, schemas and localized errors', () => {
  assert.throws(() => parseCodeDraft('{not json', 'ru'), /не является корректным JSON/);
  assert.throws(() => parseCodeDraft('{not json', 'en'), /not valid JSON/);
  assert.throws(() => parseCodeDraft('{"title": "x"}', 'en'), ZodError);

  const parsed = parseCodeDraft(JSON.stringify(draft()), 'en');
  assert.equal(parsed.entry, 'sumEvenSquares');
  assert.equal(parsed.tests.length, 4);
  assert.throws(
    () => parseCodeDraft(JSON.stringify(draft({ tests: tests().slice(0, 3) })), 'en'),
    ZodError,
  );
});

test('code backend messages are localized in Russian and English', () => {
  assert.match(t('ru', 'code.missingExport', { name: 'foo' }), /foo/);
  assert.match(t('en', 'code.missingExport', { name: 'foo' }), /foo/);
  assert.match(t('ru', 'code.hiddenTestName', { number: 2 }), /Скрытый тест 2/);
  assert.match(t('en', 'code.hiddenTestName', { number: 2 }), /Hidden test 2/);
  assert.match(t('ru', 'error.unknownTrack'), /направление/i);
  assert.match(t('en', 'error.topicTrackMismatch'), /track/i);
});
