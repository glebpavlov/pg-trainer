import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import cors from '@fastify/cors';
import { appPool } from './db.js';
import { createTask, type TaskRow } from './generator/worker.js';
import { geminiClient } from './llm/client.js';
import {
  DIFFICULTIES,
  getTopic,
  TOPICS,
  type Difficulty,
  type TopicDefinition,
} from './models.js';
import { runAttempt, type AttemptResponse } from './attempts.js';
import { runDebug, type DebugResponse } from './debug.js';
import { SandboxExecutionError } from './sandbox.js';
import type { LlmStatus } from './llm/geminiClient.js';
import type { Dataset, SchemaModel } from './models.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TaskSummary {
  id: string;
  status: TaskRow['status'];
  topic: string;
  difficulty: string;
  title: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
}

export interface TaskAttemptSummary {
  id: string;
  passed: boolean;
  durationMs: number;
  createdAt: string;
  sql: string;
}

export interface TaskDetail extends TaskSummary {
  prompt: string;
  statementKind: 'select' | 'dml';
  ordered: boolean;
  columns: string[];
  schema: SchemaModel;
  visibleDataset: {
    name: string;
    description: string;
    rows: { table: string; values: (string | null)[] }[];
  };
  hiddenDatasets: { name: string; description: string }[];
  hints: string[];
  explanation: string | null;
  successFeedback: string | null;
  attempts: TaskAttemptSummary[];
}

export interface HealthResponse {
  ok: boolean;
  database: 'ok' | 'error';
  llm: LlmStatus | null;
  topics: { id: string; label: string; kind: 'select' | 'dml' | null }[];
  difficulties: readonly string[];
}

function iso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toSummary(row: TaskRow): TaskSummary {
  return {
    id: row.id,
    status: row.status,
    topic: row.topic,
    difficulty: row.difficulty,
    title: row.title,
    error: row.error,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    readyAt: iso(row.ready_at),
  };
}

async function loadTaskRow(id: string): Promise<TaskRow | null> {
  const result = await appPool.query<TaskRow>('SELECT * FROM tasks WHERE id = $1', [id]);
  return result.rows[0] ?? null;
}

async function toDetail(row: TaskRow): Promise<TaskDetail> {
  const datasets = (row.datasets ?? []) as Dataset[];
  const visible = datasets.find((dataset) => dataset.visibility === 'visible');
  const hidden = datasets.filter((dataset) => dataset.visibility === 'hidden');
  const attemptsResult = await appPool.query<{
    id: string;
    passed: boolean;
    duration_ms: number;
    created_at: Date;
    sql: string;
  }>(
    `SELECT id, passed, duration_ms, created_at, sql
     FROM attempts WHERE task_id = $1 ORDER BY created_at DESC LIMIT 12`,
    [row.id],
  );

  if (
    !row.prompt ||
    !row.statement_kind ||
    row.ordered === null ||
    !row.result_columns ||
    !row.schema_model ||
    !visible ||
    !row.hints
  ) {
    throw new Error('Готовая задача содержит неполные данные');
  }

  return {
    ...toSummary(row),
    prompt: row.prompt,
    statementKind: row.statement_kind,
    ordered: row.ordered,
    columns: row.result_columns,
    schema: row.schema_model,
    visibleDataset: {
      name: visible.name,
      description: visible.description,
      rows: visible.rows,
    },
    hiddenDatasets: hidden.map((dataset) => ({
      name: dataset.name,
      description: dataset.description,
    })),
    hints: row.hints,
    explanation: row.explanation,
    successFeedback: row.success_feedback,
    attempts: attemptsResult.rows.map((attempt) => ({
      id: attempt.id,
      passed: attempt.passed,
      durationMs: attempt.duration_ms,
      createdAt: iso(attempt.created_at)!,
      sql: attempt.sql,
    })),
  };
}

function isTopicId(value: unknown): value is string {
  return typeof value === 'string' && TOPICS.some((topic) => topic.id === value);
}

function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && (DIFFICULTIES as readonly string[]).includes(value);
}

function badRequest(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: message });
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      serializers: {
        req(request) {
          return { method: request.method, url: request.url };
        },
      },
    },
    bodyLimit: 64 * 1024,
  });

  await app.register(cors, { origin: true });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'request failed');
    if (reply.sent) return;
    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (statusCode >= 400 && statusCode < 500) {
      const message = error instanceof Error ? error.message : 'Ошибка запроса';
      return reply.code(statusCode).send({ error: message });
    }
    return reply.code(500).send({ error: 'Внутренняя ошибка сервера' });
  });

  app.get('/api/health', async (request, reply): Promise<HealthResponse | undefined> => {
    let database: HealthResponse['database'] = 'ok';
    try {
      await appPool.query('SELECT 1');
    } catch {
      database = 'error';
    }
    let llm: LlmStatus | null = null;
    try {
      llm = await geminiClient.getStatus();
    } catch (error) {
      request.log.warn({ err: error }, 'failed to read LLM status');
    }
    if (database === 'error') {
      reply.code(503);
    }
    return {
      ok: database === 'ok',
      database,
      llm,
      topics: TOPICS.map((topic: TopicDefinition) => ({
        id: topic.id,
        label: topic.label,
        kind: topic.kind,
      })),
      difficulties: DIFFICULTIES,
    };
  });

  app.get('/api/tasks', async (request) => {
    const rawLimit = (request.query as { limit?: string | number }).limit;
    const limit = Math.min(50, Math.max(1, Number(rawLimit) || 20));
    const result = await appPool.query<TaskRow>(
      `SELECT * FROM tasks
       WHERE status <> 'failed'
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit],
    );
    return { tasks: result.rows.map(toSummary) };
  });

  app.post('/api/tasks', async (request, reply) => {
    const body = (request.body ?? {}) as { topic?: unknown; difficulty?: unknown };
    if (!isTopicId(body.topic)) return badRequest(reply, 'Неизвестная тема');
    if (!isDifficulty(body.difficulty)) return badRequest(reply, 'Неизвестная сложность');
    const row = await createTask(body.topic, body.difficulty);
    return reply.code(202).send({ task: toSummary(row) });
  });

  app.get('/api/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'Задание не найдено' });
    const row = await loadTaskRow(id);
    if (!row) return reply.code(404).send({ error: 'Задание не найдено' });
    if (row.status === 'ready') return { task: await toDetail(row) };
    return { task: toSummary(row) };
  });

  app.post('/api/tasks/:id/debug', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'Задание не найдено' });

    const body = (request.body ?? {}) as { sql?: unknown };
    if (typeof body.sql !== 'string' || !body.sql.trim()) {
      return badRequest(reply, 'Введите SQL-запрос');
    }
    if (body.sql.length > 20_000) return badRequest(reply, 'Слишком длинный запрос');
    if (body.sql.includes('\0')) return badRequest(reply, 'Запрос содержит недопустимый символ');

    const row = await loadTaskRow(id);
    if (!row) return reply.code(404).send({ error: 'Задание не найдено' });
    if (row.status !== 'ready') {
      return reply.code(409).send({ error: 'Задание ещё не готово' });
    }

    try {
      const result: DebugResponse = await runDebug(row, body.sql);
      return result;
    } catch (error) {
      if (error instanceof SandboxExecutionError) {
        return reply.code(422).send({ error: error.message });
      }
      if (error instanceof Error && error.message === 'TASK_NOT_READY') {
        return reply.code(409).send({ error: 'Задание ещё не готово' });
      }
      throw error;
    }
  });

  app.post('/api/tasks/:id/attempts', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'Задание не найдено' });

    const body = (request.body ?? {}) as { sql?: unknown };
    if (typeof body.sql !== 'string' || !body.sql.trim()) {
      return badRequest(reply, 'Введите SQL-запрос');
    }
    if (body.sql.length > 20_000) return badRequest(reply, 'Слишком длинный запрос');
    if (body.sql.includes('\0')) return badRequest(reply, 'Запрос содержит недопустимый символ');

    const row = await loadTaskRow(id);
    if (!row) return reply.code(404).send({ error: 'Задание не найдено' });
    if (row.status !== 'ready') {
      return reply.code(409).send({ error: 'Задание ещё не готово' });
    }

    const result: AttemptResponse = await runAttempt(row, body.sql);
    return result;
  });

  return app;
}
