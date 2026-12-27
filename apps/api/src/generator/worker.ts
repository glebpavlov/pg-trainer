import { appPool } from '../db.js';
import { DEFAULT_LANGUAGE, isLanguage, t, type Language } from '../i18n.js';
import {
  LlmFatalError,
  LlmUnavailableError,
} from '../llm/geminiClient.js';
import { geminiClient } from '../llm/client.js';
import {
  getTopic,
  isTrackId,
  type Difficulty,
  type Dataset,
  type SchemaModel,
  type TrackId,
} from '../models.js';
import { GenerationFailedError, generateValidatedTask } from './generate.js';
import { generateValidatedCodeTask } from '../code/generate.js';
import type { CodeSpec } from '../code/types.js';

export interface TaskRow {
  id: string;
  status: 'queued' | 'generating' | 'ready' | 'failed';
  track: TrackId;
  topic: string;
  difficulty: string;
  language: string;
  title: string | null;
  prompt: string | null;
  statement_kind: 'select' | 'dml' | null;
  ordered: boolean | null;
  result_columns: string[] | null;
  schema_model: SchemaModel | null;
  datasets: Dataset[] | null;
  reference_sql: string | null;
  code_spec: CodeSpec | null;
  reference_code: string | null;
  hints: string[] | null;
  explanation: string | null;
  success_feedback: string | null;
  error: string | null;
  generation_attempts: number;
  llm_meta: unknown;
  created_at: Date;
  updated_at: Date;
  ready_at: Date | null;
}

const TASK_COLUMNS = `
  id, status, track, topic, difficulty, language, title, prompt, statement_kind, ordered,
  result_columns, schema_model, datasets, reference_sql, code_spec, reference_code,
  hints, explanation, success_feedback, error, generation_attempts, llm_meta,
  created_at, updated_at, ready_at
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createTask(
  track: TrackId,
  topicId: string,
  difficulty: Difficulty,
  language: Language = DEFAULT_LANGUAGE,
): Promise<TaskRow> {
  const result = await appPool.query<TaskRow>(
    `INSERT INTO tasks (track, topic, difficulty, language) VALUES ($1, $2, $3, $4)
     RETURNING ${TASK_COLUMNS}`,
    [track, topicId, difficulty, language],
  );
  return result.rows[0]!;
}

async function claimNextTask(): Promise<TaskRow | null> {
  const result = await appPool.query<TaskRow>(
    `UPDATE tasks
     SET status = 'generating', generation_attempts = generation_attempts + 1, updated_at = now(), error = NULL
     WHERE id = (
       SELECT id FROM tasks
       WHERE status = 'queued'
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING ${TASK_COLUMNS}`,
  );
  return result.rows[0] ?? null;
}

function shortError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').trim().slice(0, 1800);
}

async function processTask(task: TaskRow): Promise<void> {
  const language = isLanguage(task.language) ? task.language : DEFAULT_LANGUAGE;
  const topic = getTopic(task.topic);
  const track: TrackId = isTrackId(task.track) ? task.track : topic.track;
  try {
    const recentResult = await appPool.query<{ title: string | null }>(
      `SELECT title FROM tasks
       WHERE status = 'ready' AND id <> $1 AND track = $2 AND title IS NOT NULL
       ORDER BY created_at DESC LIMIT 6`,
      [task.id, track],
    );
    const recentTitles = recentResult.rows
      .map((row) => row.title)
      .filter((title): title is string => Boolean(title));

    if (track === 'js') {
      const outcome = await generateValidatedCodeTask({
        topic,
        difficulty: task.difficulty as Difficulty,
        language,
        recentTitles,
        client: geminiClient,
      });

      await appPool.query(
        `UPDATE tasks SET
           status = 'ready',
           title = $2,
           prompt = $3,
           statement_kind = NULL,
           ordered = NULL,
           result_columns = NULL,
           schema_model = NULL,
           datasets = NULL,
           reference_sql = NULL,
           code_spec = $4,
           reference_code = $5,
           hints = $6,
           explanation = $7,
           success_feedback = $8,
           llm_meta = $9,
           error = NULL,
           updated_at = now(),
           ready_at = now()
         WHERE id = $1`,
        [
          task.id,
          outcome.draft.title,
          outcome.draft.prompt,
          JSON.stringify(outcome.spec),
          outcome.draft.referenceCode,
          JSON.stringify(outcome.draft.hints),
          outcome.draft.explanation,
          outcome.draft.successFeedback,
          JSON.stringify({
            ...outcome.llmMeta,
            generationRun: task.generation_attempts,
          }),
        ],
      );
      console.log(
        `[worker] task ${task.id} ready: "${outcome.draft.title}" (${outcome.spec.language} code, ${outcome.llmMeta.llmCalls} LLM call(s))`,
      );
      return;
    }

    const outcome = await generateValidatedTask({
      topic,
      difficulty: task.difficulty as Difficulty,
      language,
      recentTitles,
      client: geminiClient,
    });

    await appPool.query(
      `UPDATE tasks SET
         status = 'ready',
         title = $2,
         prompt = $3,
         statement_kind = $4,
         ordered = $5,
         result_columns = $6,
         schema_model = $7,
         datasets = $8,
         reference_sql = $9,
         code_spec = NULL,
         reference_code = NULL,
         hints = $10,
         explanation = $11,
         success_feedback = $12,
         llm_meta = $13,
         error = NULL,
         updated_at = now(),
         ready_at = now()
       WHERE id = $1`,
      [
        task.id,
        outcome.draft.title,
        outcome.draft.prompt,
        outcome.draft.statementKind,
        outcome.draft.result.ordered,
        JSON.stringify(outcome.draft.result.columns),
        JSON.stringify(outcome.draft.schema),
        JSON.stringify(outcome.datasets),
        outcome.draft.referenceSql,
        JSON.stringify(outcome.draft.hints),
        outcome.draft.explanation,
        outcome.draft.successFeedback,
        JSON.stringify({
          ...outcome.llmMeta,
          generationRun: task.generation_attempts,
        }),
      ],
    );
    console.log(
      `[worker] task ${task.id} ready: "${outcome.draft.title}" (${outcome.draft.statementKind}, ${outcome.llmMeta.llmCalls} LLM call(s))`,
    );
  } catch (error) {
    let message: string;
    if (error instanceof LlmUnavailableError) {
      message = error.message;
    } else if (error instanceof LlmFatalError) {
      message = error.message;
    } else if (error instanceof GenerationFailedError) {
      message = error.message;
    } else {
      const details = shortError(error);
      message = t(language, 'generation.internal', { details });
      console.error(`[worker] task ${task.id} crashed:`, details);
    }
    if (
      error instanceof LlmUnavailableError ||
      error instanceof LlmFatalError ||
      error instanceof GenerationFailedError
    ) {
      console.warn(`[worker] task ${task.id} failed: ${message}`);
    }
    await appPool.query(
      `UPDATE tasks SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`,
      [task.id, message],
    );
  }
}

async function loop(): Promise<void> {
  while (!stopped) {
    let processed = false;
    try {
      const task = await claimNextTask();
      if (task) {
        processed = true;
        await processTask(task);
      }
    } catch (error) {
      console.error(
        '[worker] queue error:',
        error instanceof Error ? error.message : String(error),
      );
      await sleep(2000);
    }
    if (!processed && !stopped) await sleep(700);
  }
}

let stopped = true;
let loopPromise: Promise<void> | null = null;

export function startWorker(): void {
  if (loopPromise) return;
  stopped = false;
  loopPromise = loop().finally(() => {
    loopPromise = null;
  });
}

export async function stopWorker(timeoutMs = 1200): Promise<void> {
  stopped = true;
  if (!loopPromise) return;
  await Promise.race([loopPromise, sleep(timeoutMs)]);
}

/** Used by the integration test, not by the HTTP server. */
export async function processQueuedTasksOnce(): Promise<boolean> {
  const task = await claimNextTask();
  if (!task) return false;
  await processTask(task);
  return true;
}
