import { z } from 'zod';
import type { Language } from '../i18n.js';
import { t } from '../i18n.js';
import type { CodeTaskDraft } from './types.js';

const codeTestSchema = z.object({
  name: z.string().min(2).max(120),
  visibility: z.enum(['visible', 'hidden']),
  code: z.string().min(5).max(6000),
});

export const codeDraftSchema = z.object({
  title: z.string().min(3).max(140),
  prompt: z.string().min(30),
  codeLanguage: z.enum(['js', 'ts']),
  entry: z.string().min(1).max(60),
  starterCode: z.string().min(5).max(6000),
  referenceCode: z.string().min(10).max(16000),
  tests: z.array(codeTestSchema).min(4).max(6),
  hints: z.array(z.string().min(5).max(500)).min(2).max(5),
  explanation: z.string().min(20),
  successFeedback: z.string().min(10),
});

export function parseCodeDraft(raw: string, language: Language = 'ru'): CodeTaskDraft {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(t(language, 'generation.responseNotJson'));
  }
  return codeDraftSchema.parse(json) as CodeTaskDraft;
}

/**
 * JSON Schema for Gemini controlled generation of JS/TS/RxJS tasks.
 * Keep in sync with codeDraftSchema.
 */
export const geminiCodeResponseSchema = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    prompt: { type: 'STRING' },
    codeLanguage: { type: 'STRING', enum: ['js', 'ts'] },
    entry: { type: 'STRING' },
    starterCode: { type: 'STRING' },
    referenceCode: { type: 'STRING' },
    tests: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          visibility: { type: 'STRING', enum: ['visible', 'hidden'] },
          code: { type: 'STRING' },
        },
        required: ['name', 'visibility', 'code'],
      },
    },
    hints: { type: 'ARRAY', items: { type: 'STRING' } },
    explanation: { type: 'STRING' },
    successFeedback: { type: 'STRING' },
  },
  required: [
    'title',
    'prompt',
    'codeLanguage',
    'entry',
    'starterCode',
    'referenceCode',
    'tests',
    'hints',
    'explanation',
    'successFeedback',
  ],
} as const;
