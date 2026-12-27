import { DEFAULT_LANGUAGE, type Language } from '../i18n.js';
import type { Dataset, TaskDraft, TopicDefinition } from '../models.js';
import {
  executeInSandbox,
  dmlStateChanged,
  snapshotState,
  withSandbox,
  SandboxExecutionError,
  type ExecutionResult,
} from '../sandbox.js';
import { ModelError, validateDatasets, validateSchemaModel } from '../schemaModel.js';

export class DraftRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DraftRejectedError';
  }
}

function reject(message: string): never {
  throw new DraftRejectedError(message);
}

export async function validateDraft(
  draft: TaskDraft,
  topic: TopicDefinition,
  language: Language = DEFAULT_LANGUAGE,
): Promise<Dataset[]> {
  if (topic.kind && draft.statementKind !== topic.kind) {
    reject(
      `statementKind must be "${topic.kind}" for topic "${topic.labels.en}", got "${draft.statementKind}"`,
    );
  }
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

  try {
    validateSchemaModel(draft.schema);
    validateDatasets(draft.schema, draft.datasets);
  } catch (error) {
    if (error instanceof ModelError) reject(error.message);
    throw error;
  }

  const isSelect = draft.statementKind === 'select';
  if (isSelect) {
    if (draft.result.columns.length === 0) {
      reject('result.columns must list the exact output columns of a SELECT task');
    }
    const lowered = draft.result.columns.map((name) => name.toLowerCase());
    if (new Set(lowered).size !== lowered.length) {
      reject('result.columns contains duplicate column names');
    }
  } else {
    if (draft.result.columns.length !== 0) {
      reject('For a DML task result.columns must be []');
    }
    if (draft.result.ordered) reject('For a DML task result.ordered must be false');
  }

  if (!draft.referenceSql.trim()) reject('referenceSql is empty');
  if (draft.referenceSql.includes('\0')) reject('referenceSql contains a null byte');

  const validated: Dataset[] = [];

  for (const dataset of draft.datasets) {
    const context = `dataset "${dataset.name}"`;
    try {
      const expected = await withSandbox(
        draft.schema,
        dataset.rows,
        async (schemaName) => {
        if (isSelect) {
          const result = await executeInSandbox(
            schemaName,
            draft.schema,
            draft.referenceSql,
            'select',
            language,
          );
          if (result.kind !== 'select') throw new ModelError('unexpected result kind');
          if (result.columns.length !== draft.result.columns.length) {
            reject(
              `reference query on ${context} returned ${result.columns.length} columns, ` +
                `but result.columns declares ${draft.result.columns.length} (${draft.result.columns.join(', ')})`,
            );
          }
          result.columns.forEach((column, index) => {
            if (column !== draft.result.columns[index]) {
              reject(
                `reference query on ${context} returned column "${column}" at position ${
                  index + 1
                }, but result.columns declares "${draft.result.columns[index]}"`,
              );
            }
          });
          if (dataset.visibility === 'visible' && result.rows.length === 0) {
            reject(`reference query returned zero rows on the visible ${context}`);
          }
          return {
            kind: 'select' as const,
            columns: result.columns,
            rows: result.rows,
          };
        }

        const before = await snapshotState(schemaName, draft.schema, language);
        const result = await executeInSandbox(
          schemaName,
          draft.schema,
          draft.referenceSql,
          'dml',
          language,
        );
        if (result.kind !== 'dml') throw new ModelError('unexpected result kind');
        if (dataset.visibility === 'visible' && !dmlStateChanged(before, result.tables)) {
          reject(`reference DML statement does not change any table on the visible ${context}`);
        }
        return {
          kind: 'dml' as const,
          tables: result.tables,
        };
        },
        language,
      );

      validated.push({ ...dataset, expected });
    } catch (error) {
      if (error instanceof DraftRejectedError) throw error;
      if (error instanceof ModelError || error instanceof SandboxExecutionError) {
        reject(`${context}: ${error.message}`);
      }
      throw error;
    }
  }

  return validated;
}
