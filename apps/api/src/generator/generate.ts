import { randomBytes } from 'node:crypto';
import { ZodError } from 'zod';
import { t, type Language } from '../i18n.js';
import type { Difficulty, Dataset, TaskDraft, TopicDefinition } from '../models.js';
import {
  LlmFatalError,
  LlmOutputError,
  LlmUnavailableError,
  type GeminiClient,
  type GeminiResult,
} from '../llm/geminiClient.js';
import { SandboxExecutionError } from '../sandbox.js';
import { ModelError } from '../schemaModel.js';
import { geminiResponseSchema, parseDraft } from './draftSchema.js';
import { buildSystemPrompt, buildUserPrompt } from './prompt.js';
import { DraftRejectedError, validateDraft } from './validate.js';

const MAX_GENERATION_ATTEMPTS = 2;

export class GenerationFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerationFailedError';
  }
}

export interface GenerationOutcome {
  draft: TaskDraft;
  datasets: Dataset[];
  llmMeta: {
    model: string;
    llmCalls: number;
    durationMs: number;
    finishReason: string | null;
    usage: unknown;
  };
}

function errorText(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || 'response'}: ${issue.message}`)
      .join('; ');
  }
  return error instanceof Error ? error.message : String(error);
}

function clipFeedback(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 1500);
}

export async function generateValidatedTask(input: {
  topic: TopicDefinition;
  difficulty: Difficulty;
  language: Language;
  recentTitles: string[];
  client: GeminiClient;
}): Promise<GenerationOutcome> {
  const { language } = input;
  const startedAt = Date.now();
  const systemPrompt = buildSystemPrompt(input.topic, input.difficulty, language);
  const nonce = randomBytes(5).toString('hex');
  let feedback = '';
  let lastError = t(language, 'generation.unknown');
  let llmCalls = 0;
  let lastResult: GeminiResult | null = null;

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const userPrompt = buildUserPrompt({
      topic: input.topic,
      difficulty: input.difficulty,
      language,
      nonce,
      recentTitles: input.recentTitles,
      feedback,
    });

    let generated: GeminiResult;
    try {
      generated = await input.client.generate({
        systemPrompt,
        userPrompt,
        responseSchema: geminiResponseSchema,
        language,
      });
    } catch (error) {
      if (error instanceof LlmUnavailableError || error instanceof LlmFatalError) throw error;
      if (error instanceof LlmOutputError) {
        lastError = error.message;
        feedback = clipFeedback(
          `Your previous response was unusable (${error.message}). Return a complete, shorter JSON package that fits the token limit and matches the schema.`,
        );
        continue;
      }
      throw error;
    }

    llmCalls += 1;
    lastResult = generated;

    let draft: TaskDraft;
    try {
      draft = parseDraft(generated.text, language);
    } catch (error) {
      lastError = t(language, 'generation.invalidJson', { details: errorText(error) });
      feedback = clipFeedback(
        `Your previous JSON did not match the required structure (${errorText(
          error,
        )}). Return the complete package again, following the JSON schema exactly.`,
      );
      continue;
    }

    try {
      const datasets = await validateDraft(draft, input.topic, language);
      return {
        draft,
        datasets,
        llmMeta: {
          model: generated.meta.model,
          llmCalls,
          durationMs: Date.now() - startedAt,
          finishReason: generated.meta.finishReason,
          usage: generated.meta.usage,
        },
      };
    } catch (error) {
      if (
        error instanceof DraftRejectedError ||
        error instanceof ModelError ||
        error instanceof SandboxExecutionError
      ) {
        lastError = error.message;
        feedback = clipFeedback(
          `The server executed your package in PostgreSQL and rejected it: ${error.message}. ` +
            'Fix the schema, data, reference SQL, result contract or row format and return a complete corrected JSON package.',
        );
        continue;
      }
      throw error;
    }
  }

  throw new GenerationFailedError(
    t(language, 'generation.failed', {
      attempts: MAX_GENERATION_ATTEMPTS,
      reason: lastError,
    }),
  );
}
