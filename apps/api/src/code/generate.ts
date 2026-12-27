import { randomBytes } from 'node:crypto';
import { ZodError } from 'zod';
import { t, type Language } from '../i18n.js';
import type { Difficulty, TopicDefinition } from '../models.js';
import {
  LlmFatalError,
  LlmOutputError,
  LlmUnavailableError,
  type GeminiClient,
  type GeminiResult,
} from '../llm/geminiClient.js';
import { GenerationFailedError } from '../generator/generate.js';
import { geminiCodeResponseSchema, parseCodeDraft } from './draftSchema.js';
import { buildCodeSystemPrompt, buildCodeUserPrompt } from './prompt.js';
import { CodeDraftRejectedError, validateCodeDraft } from './validate.js';
import type { CodeSpec, CodeTaskDraft } from './types.js';

const MAX_GENERATION_ATTEMPTS = 2;

export interface CodeGenerationOutcome {
  draft: CodeTaskDraft;
  spec: CodeSpec;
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

export async function generateValidatedCodeTask(input: {
  topic: TopicDefinition;
  difficulty: Difficulty;
  language: Language;
  recentTitles: string[];
  client: GeminiClient;
}): Promise<CodeGenerationOutcome> {
  const { language } = input;
  const startedAt = Date.now();
  const systemPrompt = buildCodeSystemPrompt(input.topic, input.difficulty, language);
  const nonce = randomBytes(5).toString('hex');
  let feedback = '';
  let lastError = t(language, 'generation.unknown');
  let llmCalls = 0;

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const userPrompt = buildCodeUserPrompt({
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
        responseSchema: geminiCodeResponseSchema,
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

    let draft: CodeTaskDraft;
    try {
      draft = parseCodeDraft(generated.text, language);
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
      const spec = await validateCodeDraft(draft, input.topic);
      return {
        draft,
        spec,
        llmMeta: {
          model: generated.meta.model,
          llmCalls,
          durationMs: Date.now() - startedAt,
          finishReason: generated.meta.finishReason,
          usage: generated.meta.usage,
        },
      };
    } catch (error) {
      if (error instanceof CodeDraftRejectedError) {
        lastError = error.message;
        feedback = clipFeedback(
          `The server compiled your code with esbuild and ran the reference solution and tests in an isolated Node.js runner, and rejected the package: ${error.message}. ` +
            'Fix the TypeScript/JavaScript, imports, exports, starter skeleton, tests or language/topic rules and return a complete corrected JSON package.',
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
