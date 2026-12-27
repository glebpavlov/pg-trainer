import type { TopicDefinition } from '../models.js';
import { runCodeTests } from './runner.js';
import type { CodeLanguage, CodeSpec, CodeTaskDraft, CodeTest } from './types.js';
import { formatCodeError } from './types.js';

export class CodeDraftRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodeDraftRejectedError';
  }
}

function reject(message: string): never {
  throw new CodeDraftRejectedError(message);
}

const JS_RESERVED = new Set([
  'abstract', 'arguments', 'await', 'boolean', 'break', 'byte', 'case', 'catch', 'char',
  'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'double', 'else',
  'enum', 'eval', 'export', 'extends', 'false', 'final', 'finally', 'float', 'for',
  'function', 'goto', 'if', 'implements', 'import', 'in', 'instanceof', 'int', 'interface',
  'let', 'long', 'native', 'new', 'null', 'package', 'private', 'protected', 'public',
  'return', 'short', 'static', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws',
  'transient', 'true', 'try', 'typeof', 'var', 'void', 'volatile', 'while', 'with', 'yield',
]);

const RESERVED_ENTRY_NAMES = new Set([
  'assert', 'collect', 'console', 'entry', 'module', 'exports', 'require', 'process', 'globalThis',
  'Promise', 'Array', 'Object', 'Error', 'Math', 'JSON', 'Date', 'RegExp', 'Map', 'Set',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function validateEntryName(entry: string): void {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(entry)) {
    reject(`entry "${entry}" is not a valid JavaScript identifier`);
  }
  if (JS_RESERVED.has(entry) || RESERVED_ENTRY_NAMES.has(entry)) {
    reject(`entry "${entry}" is a reserved name; choose a descriptive camelCase function name`);
  }
}

function topicLanguageRule(topic: TopicDefinition): CodeLanguage | null {
  if (topic.id === 'js-basics' || topic.id === 'js-async') return 'js';
  if (topic.id === 'js-ts' || topic.id === 'rxjs-core' || topic.id === 'rxjs-async') return 'ts';
  return null;
}

function validateTopicLanguage(topic: TopicDefinition, draft: CodeTaskDraft): void {
  const required = topicLanguageRule(topic);
  if (required && draft.codeLanguage !== required) {
    reject(
      `codeLanguage must be "${required}" for topic "${topic.labels.en}", got "${draft.codeLanguage}"`,
    );
  }
  if (topic.id === 'rxjs-core' || topic.id === 'rxjs-async') {
    if (!/\bfrom\s+['"]rxjs(?:\/[^'"]*)?['"]/.test(draft.referenceCode)) {
      reject(
        'RxJS tasks must import from "rxjs" in referenceCode and actually use RxJS streams/operators',
      );
    }
  }
}

function validateTestsShape(draft: CodeTaskDraft): void {
  if (!Array.isArray(draft.tests) || draft.tests.length < 4 || draft.tests.length > 6) {
    reject('tests must contain 4 to 6 cases');
  }
  const visible = draft.tests.filter((test) => test.visibility === 'visible');
  const hidden = draft.tests.filter((test) => test.visibility === 'hidden');
  if (visible.length < 1 || visible.length > 2) {
    reject('tests must contain 1 or 2 visible tests');
  }
  if (hidden.length < 2 || hidden.length > 4) {
    reject('tests must contain 2 to 4 hidden tests');
  }

  const names = new Set<string>();
  const entryPattern = new RegExp(`\\b${escapeRegExp(draft.entry)}\\b`);
  for (const test of draft.tests) {
    const name = test.name.trim();
    if (!name) reject('a test name is empty');
    const lowered = name.toLowerCase();
    if (names.has(lowered)) reject(`duplicate test name "${name}"`);
    names.add(lowered);
    if (!/\bassert\b/.test(test.code)) {
      reject(
        `test "${name}" must use the provided assert helper (for example assert.deepStrictEqual)`,
      );
    }
    if (!entryPattern.test(test.code)) {
      reject(`test "${name}" must call the exported function "${draft.entry}"`);
    }
    if (/\bimport\s|\brequire\s*\(/.test(test.code)) {
      reject(`test "${name}" must not contain imports or require(); imports belong in solution code`);
    }
  }
}

export async function validateCodeDraft(
  draft: CodeTaskDraft,
  topic: TopicDefinition,
): Promise<CodeSpec> {
  if (topic.track !== 'js') reject(`topic "${topic.id}" is not a JS/TS topic`);
  if (!draft.title.trim()) reject('title is empty');
  if (!draft.prompt.trim() || draft.prompt.length < 30) reject('prompt is too short');
  if (!Array.isArray(draft.hints) || draft.hints.length < 2) {
    reject('at least two hints are required');
  }
  if (draft.hints.some((hint) => !hint.trim())) reject('a hint is empty');
  if (!draft.explanation.trim() || draft.explanation.trim().length < 40) {
    reject('explanation is missing or too short');
  }
  if (!draft.successFeedback.trim() || draft.successFeedback.trim().length < 10) {
    reject('successFeedback is missing or too short');
  }

  validateEntryName(draft.entry);
  validateTopicLanguage(topic, draft);
  validateTestsShape(draft);

  if (!draft.referenceCode.trim()) reject('referenceCode is empty');
  if (draft.referenceCode.includes('\0')) reject('referenceCode contains a null byte');
  if (!draft.starterCode.trim()) reject('starterCode is empty');
  if (draft.starterCode.includes('\0')) reject('starterCode contains a null byte');
  if (
    draft.starterCode.trim() === draft.referenceCode.trim() ||
    draft.starterCode.replace(/\s+/g, ' ').trim() ===
      draft.referenceCode.replace(/\s+/g, ' ').trim()
  ) {
    reject('starterCode must be a skeleton and must not contain the full reference solution');
  }
  if (draft.starterCode.includes(draft.referenceCode.trim())) {
    reject('starterCode must not embed referenceCode');
  }

  const spec: CodeSpec = {
    language: draft.codeLanguage,
    entry: draft.entry,
    starterCode: draft.starterCode,
    tests: draft.tests.map<CodeTest>((test) => ({
      name: test.name.trim(),
      visibility: test.visibility,
      code: test.code,
    })),
  };

  const referenceResult = await runCodeTests(draft.referenceCode, spec, spec.tests);
  if (referenceResult.error) {
    reject(`referenceCode does not compile/run: ${formatCodeError(referenceResult.error, 'en')}`);
  }
  const failed = referenceResult.tests.find((test) => !test.passed);
  if (failed) {
    reject(
      `referenceCode failed ${failed.visibility} test "${failed.name}": ${
        failed.message || 'assertion failed'
      }`,
    );
  }

  const starterCheck = await runCodeTests(draft.starterCode, spec, [
    {
      name: 'starter syntax/export check',
      visibility: 'visible',
      code: '',
    },
  ]);
  if (starterCheck.error) {
    reject(
      `starterCode must be valid and export function "${spec.entry}": ${formatCodeError(
        starterCheck.error,
        'en',
      )}`,
    );
  }
  const starterFailure = starterCheck.tests.find((test) => !test.passed);
  if (starterFailure) {
    reject(
      `starterCode must load without runtime errors: ${
        starterFailure.message || 'runner error'
      }`,
    );
  }

  return spec;
}
