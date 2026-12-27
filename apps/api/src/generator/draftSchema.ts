import { z } from 'zod';
import { COLUMN_TYPES, type TaskDraft } from '../models.js';

const referenceSchema = z.object({
  table: z.string(),
  column: z.string(),
});

const cellSchema = z
  .union([z.string(), z.number(), z.boolean(), z.null()])
  .transform((value) => (value === null ? null : String(value)));

export const draftSchema = z.object({
  title: z.string().min(3).max(140),
  prompt: z.string().min(30),
  statementKind: z.enum(['select', 'dml']),
  schema: z.object({
    tables: z
      .array(
        z.object({
          name: z.string().min(1),
          description: z.string().min(1),
          columns: z
            .array(
              z.object({
                name: z.string().min(1),
                type: z.enum(COLUMN_TYPES),
                nullable: z.boolean(),
                primaryKey: z.boolean(),
                unique: z.boolean(),
                references: referenceSchema.transform((reference) =>
                  reference.table.trim() && reference.column.trim()
                    ? { table: reference.table.trim(), column: reference.column.trim() }
                    : null,
                ),
              }),
            )
            .min(1)
            .max(10),
        }),
      )
      .min(2)
      .max(4),
  }),
  datasets: z
    .array(
      z.object({
        name: z.string().min(1),
        visibility: z.enum(['visible', 'hidden']),
        description: z.string().min(1),
        rows: z.array(
          z.object({
            table: z.string().min(1),
            values: z.array(cellSchema),
          }),
        ),
      }),
    )
    .min(3)
    .max(4),
  result: z.object({
    ordered: z.boolean(),
    columns: z.array(z.string().min(1).max(40)).max(12),
  }),
  referenceSql: z.string().min(5),
  hints: z.array(z.string().min(5).max(500)).min(2).max(5),
  explanation: z.string().min(20),
  successFeedback: z.string().min(10),
});

import type { Language } from '../i18n.js';
import { t } from '../i18n.js';

export function parseDraft(raw: string, language: Language = 'ru'): TaskDraft {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(t(language, 'generation.responseNotJson'));
  }
  const parsed = draftSchema.parse(json);
  return parsed as unknown as TaskDraft;
}

/**
 * JSON Schema for Gemini controlled generation (OpenAPI 3.0 subset).
 * Every property is required and optional values use empty strings / null.
 */
export const geminiResponseSchema = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    prompt: { type: 'STRING' },
    statementKind: { type: 'STRING', enum: ['select', 'dml'] },
    schema: {
      type: 'OBJECT',
      properties: {
        tables: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              description: { type: 'STRING' },
              columns: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    name: { type: 'STRING' },
                    type: { type: 'STRING', enum: [...COLUMN_TYPES] },
                    nullable: { type: 'BOOLEAN' },
                    primaryKey: { type: 'BOOLEAN' },
                    unique: { type: 'BOOLEAN' },
                    references: {
                      type: 'OBJECT',
                      properties: {
                        table: { type: 'STRING' },
                        column: { type: 'STRING' },
                      },
                      required: ['table', 'column'],
                    },
                  },
                  required: ['name', 'type', 'nullable', 'primaryKey', 'unique', 'references'],
                },
              },
            },
            required: ['name', 'description', 'columns'],
          },
        },
      },
      required: ['tables'],
    },
    datasets: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          visibility: { type: 'STRING', enum: ['visible', 'hidden'] },
          description: { type: 'STRING' },
          rows: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                table: { type: 'STRING' },
                values: {
                  type: 'ARRAY',
                  items: { type: 'STRING', nullable: true },
                },
              },
              required: ['table', 'values'],
            },
          },
        },
        required: ['name', 'visibility', 'description', 'rows'],
      },
    },
    result: {
      type: 'OBJECT',
      properties: {
        ordered: { type: 'BOOLEAN' },
        columns: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['ordered', 'columns'],
    },
    referenceSql: { type: 'STRING' },
    hints: { type: 'ARRAY', items: { type: 'STRING' } },
    explanation: { type: 'STRING' },
    successFeedback: { type: 'STRING' },
  },
  required: [
    'title',
    'prompt',
    'statementKind',
    'schema',
    'datasets',
    'result',
    'referenceSql',
    'hints',
    'explanation',
    'successFeedback',
  ],
} as const;
