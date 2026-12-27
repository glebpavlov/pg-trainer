import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';

export type Language = 'ru' | 'en';
export const LANGUAGES: readonly Language[] = ['ru', 'en'];

const STORAGE_KEY = 'pg_trainer.language';

const RU = {
  'app.title': 'pg_trainer — SQL-тренажёр на PostgreSQL и Gemini',
  'app.description':
    'Тренажёр SQL: задания генерируются с нуля, а решения проверяются выполнением в PostgreSQL.',
  'brand.subtitle': 'SQL-тренажёр для собеседования · PostgreSQL + Gemini',
  'language.aria': 'Язык интерфейса',

  'llm.apiUnavailable': 'API недоступен',
  'llm.checking': 'Проверяем соединение…',
  'llm.notConfigured': 'Gemini не настроен',
  'llm.proxiesPaused': 'Прокси на паузе до {time}',
  'llm.keysPaused': 'Ключи на паузе до {time}',
  'llm.ready': 'Gemini готов · ключей {available}/{total}',

  'generator.kicker': 'Новое задание',
  'generator.heading': 'Что тренируем?',
  'generator.topicLabel': 'Тема',
  'generator.difficultyLabel': 'Сложность',
  'generator.difficultyAria': 'Сложность задания',
  'generator.creating': 'Создаём задание…',
  'generator.retry': 'Сгенерировать ещё раз',
  'generator.generate': 'Сгенерировать задание',
  'generator.note':
    'Gemini придумает новую схему, данные и эталон. PostgreSQL проверит задание до показа. Обычно это занимает 10–30 секунд.',

  'topic.any': 'Любая тема',
  'topic.joins': 'JOIN и связи таблиц',
  'topic.aggregates': 'GROUP BY, HAVING, агрегаты',
  'topic.subqueries': 'Подзапросы',
  'topic.cte': 'CTE (WITH)',
  'topic.windows': 'Оконные функции',
  'topic.dml': 'INSERT / UPDATE / DELETE',

  'difficulty.easy': 'Легко',
  'difficulty.medium': 'Средне',
  'difficulty.hard': 'Сложно',

  'history.kicker': 'История заданий',
  'history.empty':
    'Здесь появятся сгенерированные задания. Список вопросов не используется — каждое задание новое.',
  'history.failed': 'Не удалось сгенерировать',
  'history.generating': 'Генерация задания…',

  'task.resultColumns': 'Колонки результата:',
  'task.ordered': 'порядок строк важен',
  'task.unordered': 'порядок строк не важен',
  'task.dmlContract':
    'Нужно изменить данные ровно одним оператором INSERT / UPDATE / DELETE. Итоговое состояние таблиц будет сравнено с эталонным.',
  'task.otherLanguage':
    'Это задание сгенерировано на другом языке: {language}. Текст задания не переводится; новые задания создаются на языке интерфейса.',

  'schema.kicker': 'Схема и пример данных',
  'schema.heading': 'Таблицы',
  'schema.tabsAria': 'Таблицы задания',
  'schema.sampleRows': 'Пример строк',

  'hints.kicker': 'Подсказки',
  'hints.heading': 'Если зашли в тупик',
  'hints.intro':
    'Подсказки раскрываются постепенно: от идеи к нужному приёму. Полный ответ среди них не показывается.',
  'hints.show': 'Показать подсказку {number}',
  'hints.giveUpTitle': 'Совсем застряли?',
  'hints.giveUpText':
    'Попросите подробный разбор простыми словами: что требуется в задаче, как к ней подступиться, какая теория нужна и как работает эталонный запрос.',
  'hints.giveUp': 'Сдаюсь, объясни',
  'hints.hideExplanation': 'Скрыть разбор',

  'editor.kicker': 'Ваш SQL',
  'editor.heading': 'Запрос к базе',
  'editor.placeholderComment': 'Напишите SQL-запрос и нажмите Ctrl/⌘ + Enter',
  'editor.running': 'Выполняем…',
  'editor.check': 'Проверить запрос',
  'editor.debug': 'Выполнить на примере',
  'editor.debugTitle':
    'Выполнить запрос только на видимом примере данных: без проверки и без сохранения попытки',
  'editor.clear': 'Очистить',
  'editor.note': 'Один SQL-оператор · изменения откатываются',
  'editor.ariaLabel': 'Редактор SQL',

  'debug.loadingHeading': 'Выполняем на примерных данных…',
  'debug.loadingText':
    'Запрос идёт в отдельной временной схеме; изменения будут откачены.',
  'debug.errorKicker': 'Отладка на примерных данных',
  'debug.errorHeading': 'Запрос не выполнился',
  'debug.errorText':
    'PostgreSQL вернул ошибку. Исправьте запрос и запустите отладку снова.',
  'debug.kicker': 'Отладка · только пример данных',
  'debug.heading': 'Что выполняет запрос',
  'debug.summary':
    'Выполнено на видимом наборе данных за {duration}. Скрытые наборы не проверялись, попытка не сохранена, изменения откачены.',
  'debug.resultTitle': 'Результат запроса',
  'debug.stats': 'колонок: {columns} · строк: {rows}',
  'debug.truncated': 'Показаны первые {rows}: запрос вернул больше.',
  'debug.tablesTitle': 'Состояние таблиц после запроса',
  'debug.noChanges': 'данные не изменились',
  'debug.changed': 'изменена',
  'debug.empty': 'Запрос выполнен, но не вернул строк и не изменил данные.',

  'result.checkKicker': 'Результат проверки',
  'result.correct': 'Верно!',
  'result.mismatch': 'Пока есть расхождения',
  'result.passedText': 'Запрос прошёл все проверки, включая скрытые наборы данных.',
  'result.failedSummary':
    'Пройдено проверок: {passed} из {total}. Время: {duration}.',
  'result.aiFeedback': 'Короткий разбор от Gemini',
  'result.hiddenBadge': 'скрытый набор',
  'result.diffSelectTitle': 'Пример данных: ожидание и ваш результат',
  'result.expectedColumns': 'Ожидаемые колонки',
  'result.actualColumns': 'Колонки запроса',
  'result.expected': 'Ожидается',
  'result.actual': 'Ваш результат',
  'result.diffDmlTitle': 'Пример данных: ожидаемое и фактическое состояние',
  'result.tableName': 'таблица {name}',
  'result.afterQuery': 'После вашего запроса',
  'result.footnote':
    'Скрытые наборы данных не раскрываются: так решение нельзя подогнать под видимый пример. Проверка идёт по результату запроса, поэтому подойдёт любой корректный SQL.',
  'result.placeholderHeading': 'Здесь появится результат',
  'result.placeholderText':
    '«Проверить запрос» сравнит его с эталоном на видимом и скрытых наборах. «Выполнить на примере» покажет, что запрос делает на видимом наборе данных, без проверки и сохранения попытки.',
  'attempts.recent': 'Последние попытки:',
  'attempts.total': 'всего: {count}',
  'attempts.passed': 'Верно',
  'attempts.failed': 'Неверно',

  'explanation.kicker': 'Разбор задачи',
  'explanation.heading': 'Объясняем простыми словами',
  'explanation.hide': 'Скрыть',
  'explanation.missing':
    'Это задание было сгенерировано до появления разборов, поэтому текста объяснения для него нет. Сгенерируйте новое задание — в нём разбор будет доступен сразу.',

  'failed.kicker': 'Генерация не удалась',
  'failed.heading': 'Не получилось собрать задание',
  'failed.unknownError': 'Неизвестная ошибка генерации.',
  'failed.retry': 'Попробовать снова',
  'failed.note':
    'Каждый запуск создаёт новое задание. Если причина — лимит Gemini, подождите окончания паузы: статус показан в шапке.',

  'pending.kicker': 'Генерация задания',
  'pending.heading': 'Придумываем задачу и проверяем её в PostgreSQL',
  'pending.text':
    'Gemini создаёт новую схему, наборы данных, условие и эталонный запрос. Затем backend выполняет эталон на всех наборах. Если проверка не проходит, модель исправляет задание. Это может занять до минуты.',
  'pending.step1': 'Схема и данные',
  'pending.step2': 'Условие и эталон',
  'pending.step3': 'Проверка в PostgreSQL',

  'welcome.kicker': 'Тренировка SQL без банка вопросов',
  'welcome.heading': 'Новое задание каждую попытку',
  'welcome.text':
    'Выберите тему и сложность слева. Gemini сгенерирует оригинальную схему базы, данные и задачу, а PostgreSQL проверит эталон и ваше решение на скрытых наборах данных.',
  'welcome.point1Title': 'Задание генерируется с нуля',
  'welcome.point1Text': 'Никакого фиксированного списка вопросов и типовых решений.',
  'welcome.point2Title': 'Проверяет PostgreSQL, а не языковая модель',
  'welcome.point2Text':
    'Сравнивается результат запроса, поэтому подходит любой корректный SQL.',
  'welcome.point3Title': 'Скрытые наборы ловят подгонку под пример',
  'welcome.point3Text':
    'NULL, дубликаты, пустые группы и граничные значения проверяются отдельно.',

  'grid.empty': 'Нет строк',
  'error.enterSql': 'Введите SQL-запрос.',
  'error.noConnection': 'Нет соединения с API. Проверьте, что backend запущен.',
  'error.requestStatus': 'Ошибка запроса ({status})',
  'error.unknown': 'Неизвестная ошибка',
  'duration.ms': '{value} мс',
  'duration.s': '{value} с',
} as const;

export type TranslationKey = keyof typeof RU;

const EN: Record<TranslationKey, string> = {
  'app.title': 'pg_trainer — PostgreSQL & Gemini SQL trainer',
  'app.description':
    'SQL trainer: tasks are generated from scratch and solutions are validated by running them in PostgreSQL.',
  'brand.subtitle': 'SQL interview trainer · PostgreSQL + Gemini',
  'language.aria': 'Interface language',

  'llm.apiUnavailable': 'API unavailable',
  'llm.checking': 'Checking connection…',
  'llm.notConfigured': 'Gemini is not configured',
  'llm.proxiesPaused': 'Proxies paused until {time}',
  'llm.keysPaused': 'Keys paused until {time}',
  'llm.ready': 'Gemini ready · keys {available}/{total}',

  'generator.kicker': 'New task',
  'generator.heading': 'What are we training?',
  'generator.topicLabel': 'Topic',
  'generator.difficultyLabel': 'Difficulty',
  'generator.difficultyAria': 'Task difficulty',
  'generator.creating': 'Creating task…',
  'generator.retry': 'Generate again',
  'generator.generate': 'Generate task',
  'generator.note':
    'Gemini invents a new schema, data and reference query. PostgreSQL validates the task before showing it. Usually takes 10–30 seconds.',

  'topic.any': 'Any topic',
  'topic.joins': 'JOINs and table relationships',
  'topic.aggregates': 'GROUP BY, HAVING, aggregates',
  'topic.subqueries': 'Subqueries',
  'topic.cte': 'CTE (WITH)',
  'topic.windows': 'Window functions',
  'topic.dml': 'INSERT / UPDATE / DELETE',

  'difficulty.easy': 'Easy',
  'difficulty.medium': 'Medium',
  'difficulty.hard': 'Hard',

  'history.kicker': 'Task history',
  'history.empty':
    'Generated tasks will appear here. No question bank is used — every task is new.',
  'history.failed': 'Generation failed',
  'history.generating': 'Generating task…',

  'task.resultColumns': 'Result columns:',
  'task.ordered': 'row order matters',
  'task.unordered': 'row order does not matter',
  'task.dmlContract':
    'Change the data with exactly one INSERT / UPDATE / DELETE statement. The final table state will be compared with the reference.',
  'task.otherLanguage':
    'This task was generated in another language: {language}. The task text is not translated; new tasks are generated in the interface language.',

  'schema.kicker': 'Schema and sample data',
  'schema.heading': 'Tables',
  'schema.tabsAria': 'Task tables',
  'schema.sampleRows': 'Sample rows',

  'hints.kicker': 'Hints',
  'hints.heading': 'If you get stuck',
  'hints.intro':
    'Hints unlock gradually, from a general idea to the key technique. The full answer is never shown among them.',
  'hints.show': 'Show hint {number}',
  'hints.giveUpTitle': 'Completely stuck?',
  'hints.giveUpText':
    'Ask for a detailed plain-language walkthrough: what the task requires, how to approach it, which theory you need and how the reference query works.',
  'hints.giveUp': 'I give up, explain',
  'hints.hideExplanation': 'Hide walkthrough',

  'editor.kicker': 'Your SQL',
  'editor.heading': 'Database query',
  'editor.placeholderComment': 'Write a SQL query and press Ctrl/⌘ + Enter',
  'editor.running': 'Running…',
  'editor.check': 'Check query',
  'editor.debug': 'Run on sample',
  'editor.debugTitle':
    'Run the query only on the visible sample data: no checking and no saved attempt',
  'editor.clear': 'Clear',
  'editor.note': 'One SQL statement · changes are rolled back',
  'editor.ariaLabel': 'SQL editor',

  'debug.loadingHeading': 'Running on sample data…',
  'debug.loadingText':
    'The query runs in a separate temporary schema; changes will be rolled back.',
  'debug.errorKicker': 'Debugging on sample data',
  'debug.errorHeading': 'Query failed',
  'debug.errorText': 'PostgreSQL returned an error. Fix the query and run debug again.',
  'debug.kicker': 'Debug · sample data only',
  'debug.heading': 'What the query does',
  'debug.summary':
    'Executed on the visible dataset in {duration}. Hidden datasets were not checked, no attempt was saved, and changes were rolled back.',
  'debug.resultTitle': 'Query result',
  'debug.stats': 'columns: {columns} · rows: {rows}',
  'debug.truncated': 'Showing the first {rows}: the query returned more.',
  'debug.tablesTitle': 'Table state after the query',
  'debug.noChanges': 'no data changed',
  'debug.changed': 'changed',
  'debug.empty': 'The query ran but returned no rows and did not change any data.',

  'result.checkKicker': 'Check result',
  'result.correct': 'Correct!',
  'result.mismatch': 'Not quite there yet',
  'result.passedText': 'The query passed all checks, including the hidden datasets.',
  'result.failedSummary': 'Checks passed: {passed} of {total}. Time: {duration}.',
  'result.aiFeedback': 'Short note from Gemini',
  'result.hiddenBadge': 'hidden dataset',
  'result.diffSelectTitle': 'Sample data: expected vs your result',
  'result.expectedColumns': 'Expected columns',
  'result.actualColumns': 'Query columns',
  'result.expected': 'Expected',
  'result.actual': 'Your result',
  'result.diffDmlTitle': 'Sample data: expected vs actual state',
  'result.tableName': 'table {name}',
  'result.afterQuery': 'After your query',
  'result.footnote':
    'Hidden datasets are not revealed, so a solution cannot be fitted to the visible example. Checking compares query results, so any correct SQL is accepted.',
  'result.placeholderHeading': 'The result will appear here',
  'result.placeholderText':
    '“Check query” compares it with the reference on visible and hidden datasets. “Run on sample” shows what the query does on the visible dataset without checking or saving an attempt.',
  'attempts.recent': 'Recent attempts:',
  'attempts.total': 'total: {count}',
  'attempts.passed': 'Correct',
  'attempts.failed': 'Incorrect',

  'explanation.kicker': 'Task walkthrough',
  'explanation.heading': 'Explained in plain language',
  'explanation.hide': 'Hide',
  'explanation.missing':
    'This task was generated before walkthroughs existed, so no explanation is available for it. Generate a new task — its walkthrough will be available right away.',

  'failed.kicker': 'Generation failed',
  'failed.heading': 'Could not generate the task',
  'failed.unknownError': 'Unknown generation error.',
  'failed.retry': 'Try again',
  'failed.note':
    'Each run creates a new task. If the cause is a Gemini rate limit, wait for the cooldown to end: its status is shown in the header.',

  'pending.kicker': 'Generating task',
  'pending.heading': 'Inventing a task and validating it in PostgreSQL',
  'pending.text':
    'Gemini creates a new schema, datasets, a prompt and a reference query. Then the backend runs the reference on every dataset. If validation fails, the model fixes the task. This can take up to a minute.',
  'pending.step1': 'Schema and data',
  'pending.step2': 'Prompt and reference',
  'pending.step3': 'Validation in PostgreSQL',

  'welcome.kicker': 'SQL practice without a question bank',
  'welcome.heading': 'A fresh task every time',
  'welcome.text':
    'Pick a topic and difficulty on the left. Gemini will generate an original database schema, data and a task, and PostgreSQL will validate the reference and your solution on hidden datasets.',
  'welcome.point1Title': 'Every task is generated from scratch',
  'welcome.point1Text': 'No fixed list of questions or canned solutions.',
  'welcome.point2Title': 'PostgreSQL validates, not a language model',
  'welcome.point2Text':
    'The query result is compared, so any correct SQL is accepted.',
  'welcome.point3Title': 'Hidden datasets catch overfitting to the sample',
  'welcome.point3Text':
    'NULLs, duplicates, empty groups and boundary values are checked separately.',

  'grid.empty': 'No rows',
  'error.enterSql': 'Enter a SQL query.',
  'error.noConnection': 'Cannot connect to the API. Check that the backend is running.',
  'error.requestStatus': 'Request error ({status})',
  'error.unknown': 'Unknown error',
  'duration.ms': '{value} ms',
  'duration.s': '{value} s',
};

const DICTIONARIES: Record<Language, Record<TranslationKey, string>> = {
  ru: RU,
  en: EN,
};

function isLanguage(value: unknown): value is Language {
  return value === 'ru' || value === 'en';
}

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly document = inject(DOCUMENT);

  readonly language = signal<Language>(this.initialLanguage());
  readonly locale = computed(() => (this.language() === 'ru' ? 'ru-RU' : 'en-US'));

  constructor() {
    this.applyDocument(this.language());
  }

  setLanguage(language: Language): void {
    if (this.language() === language) return;
    this.language.set(language);
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Private mode or disabled storage: the choice still applies for this session.
    }
    this.applyDocument(language);
  }

  t(key: TranslationKey, params?: Record<string, string | number>): string {
    const template = DICTIONARIES[this.language()][key];
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  }

  rows(count: number): string {
    if (this.language() === 'en') return `${count} ${count === 1 ? 'row' : 'rows'}`;
    return `${count} ${this.pluralRu(count, 'строка', 'строки', 'строк')}`;
  }

  columns(count: number): string {
    if (this.language() === 'en') return `${count} ${count === 1 ? 'column' : 'columns'}`;
    return `${count} ${this.pluralRu(count, 'колонка', 'колонки', 'колонок')}`;
  }

  languageName(language: Language): string {
    if (this.language() === 'ru') return language === 'ru' ? 'русский' : 'английский';
    return language === 'ru' ? 'Russian' : 'English';
  }

  private initialLanguage(): Language {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (isLanguage(stored)) return stored;
    } catch {
      // Ignore unavailable storage.
    }
    const browser =
      typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : '';
    if (browser.startsWith('ru')) return 'ru';
    if (browser.startsWith('en')) return 'en';
    return 'ru';
  }

  private applyDocument(language: Language): void {
    const doc = this.document;
    doc.documentElement.lang = language;
    doc.title = this.t('app.title');
    const meta = doc.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', this.t('app.description'));
  }

  private pluralRu(count: number, one: string, few: string, many: string): string {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }
}
