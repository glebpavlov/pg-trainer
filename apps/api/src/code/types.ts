import { t, type Language } from '../i18n.js';

export type CodeLanguage = 'js' | 'ts';

export interface CodeTest {
  name: string;
  visibility: 'visible' | 'hidden';
  code: string;
}

/** Stored in tasks.code_spec. Hidden tests and reference code never leave the server. */
export interface CodeSpec {
  language: CodeLanguage;
  entry: string;
  starterCode: string;
  tests: CodeTest[];
}

export interface CodeTaskDraft {
  title: string;
  prompt: string;
  codeLanguage: CodeLanguage;
  entry: string;
  starterCode: string;
  referenceCode: string;
  tests: CodeTest[];
  hints: string[];
  explanation: string;
  successFeedback: string;
}

export type CodeErrorKind = 'compile' | 'missingExport' | 'timeout' | 'internal';

export interface CodeSuiteError {
  kind: CodeErrorKind;
  details?: string;
  entry?: string;
  seconds?: number;
}

export interface CodeTestResult {
  index: number;
  name: string;
  visibility: 'visible' | 'hidden';
  passed: boolean;
  message: string;
  logs: string[];
}

export interface CodeSuiteResult {
  error: CodeSuiteError | null;
  tests: CodeTestResult[];
  durationMs: number;
}

export function clipText(value: string, max = 700): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

export function formatCodeError(error: CodeSuiteError, language: Language): string {
  switch (error.kind) {
    case 'compile':
      return t(language, 'code.compileError', {
        details: clipText(error.details ?? '', 600),
      });
    case 'missingExport':
      return t(language, 'code.missingExport', {
        name: error.entry ?? '?',
      });
    case 'timeout':
      return t(language, 'code.timeout', { seconds: error.seconds ?? 8 });
    case 'internal':
    default:
      return t(language, 'code.internal', {
        details: clipText(error.details ?? '', 600),
      });
  }
}
