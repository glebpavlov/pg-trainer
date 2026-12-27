import test from 'node:test';
import assert from 'node:assert/strict';
import { languageFromAcceptLanguage, t } from '../src/i18n.js';
import { buildSystemPrompt, buildUserPrompt } from '../src/generator/prompt.js';
import { parseDraft } from '../src/generator/draftSchema.js';
import { getTopic } from '../src/models.js';

test('Accept-Language picks the best supported language', () => {
  assert.equal(languageFromAcceptLanguage(undefined), 'ru');
  assert.equal(languageFromAcceptLanguage('en-US,en;q=0.9,ru;q=0.8'), 'en');
  assert.equal(languageFromAcceptLanguage('fr;q=1,ru;q=0.5,en;q=0.7'), 'en');
  assert.equal(languageFromAcceptLanguage('en;q=0, ru;q=0.5'), 'ru');
  assert.equal(languageFromAcceptLanguage('de-DE,fr;q=0.8'), 'ru');
  assert.equal(languageFromAcceptLanguage(['ru-RU', 'en;q=0.9']), 'ru');
});

test('backend messages are localized and interpolated', () => {
  assert.equal(t('ru', 'error.taskNotFound'), 'Задание не найдено');
  assert.equal(t('en', 'error.taskNotFound'), 'Task not found');
  assert.equal(
    t('en', 'compare.columnCount', { expected: 2, actual: 1 }),
    'Expected 2 columns, the query returned 1.',
  );
  assert.match(t('ru', 'sandbox.timeout', { seconds: 3 }), /3/);
});

test('system prompt requests learner-facing text in the selected language', () => {
  const topic = getTopic('joins');
  const english = buildSystemPrompt(topic, 'easy', 'en');
  assert.match(english, /All learner-facing natural-language text MUST be written in English/);
  assert.match(english, /## What to do/);
  assert.match(english, /## Reference solution/);
  assert.match(english, /## Common mistakes/);
  assert.doesNotMatch(english, /## Что нужно сделать/);
  assert.match(english, /English/);

  const russian = buildSystemPrompt(topic, 'easy', 'ru');
  assert.match(russian, /All learner-facing natural-language text MUST be written in Russian/);
  assert.match(russian, /## Что нужно сделать/);
  assert.match(russian, /## Эталонное решение/);
  assert.match(russian, /## Частые ошибки/);

  const userPrompt = buildUserPrompt({
    topic,
    difficulty: 'easy',
    language: 'en',
    nonce: 'abc123',
    recentTitles: ['Old title'],
  });
  assert.match(userPrompt, /Write all learner-facing text in English/);
  assert.match(userPrompt, /JOINs and table relationships/);
});

test('draft parsing reports invalid JSON in task language', () => {
  assert.throws(() => parseDraft('{not json', 'ru'), /не является корректным JSON/);
  assert.throws(() => parseDraft('{not json', 'en'), /not valid JSON/);
});
