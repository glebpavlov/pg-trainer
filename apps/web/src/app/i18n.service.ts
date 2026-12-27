import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';

export type Language = 'ru' | 'en';
export const LANGUAGES: readonly Language[] = ['ru', 'en'];

const STORAGE_KEY = 'pg_trainer.language';

const RU = {
  'app.title': 'pg_trainer — SQL и JS/TS/RxJS тренажёр для собеседований',
  'app.description':
    'Тренажёр для собеседований: SQL/PostgreSQL и JS/TS/RxJS. Задания генерируются с нуля, а решения проверяются выполнением.',
  'brand.subtitle': 'Тренажёр для собеседований · PostgreSQL и JS/TS/RxJS · Gemini',
  'language.aria': 'Язык интерфейса',

  'track.label': 'Направление',
  'track.aria': 'Направление тренировки',
  'track.sql': 'SQL / PostgreSQL',
  'track.js': 'JS / TS / RxJS',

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
    'Gemini придумает новое задание, а сервер проверит эталон выполнением до показа. Обычно это занимает 10–30 секунд.',

  'topic.any': 'Любая тема',
  'topic.joins': 'JOIN и связи таблиц',
  'topic.aggregates': 'GROUP BY, HAVING, агрегаты',
  'topic.subqueries': 'Подзапросы',
  'topic.cte': 'CTE (WITH)',
  'topic.windows': 'Оконные функции',
  'topic.dml': 'INSERT / UPDATE / DELETE',
  'topic.jsAny': 'Любая тема JS / TS / RxJS',
  'topic.jsBasics': 'Основы JS: функции, массивы, объекты',
  'topic.jsAsync': 'Promise, async/await, Event Loop',
  'topic.jsTs': 'TypeScript: типы, дженерики',
  'topic.rxjsCore': 'RxJS: операторы и потоки',
  'topic.rxjsAsync': 'RxJS: асинхронность и отписки',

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
  'task.entryLabel': 'Экспортируемая функция:',
  'task.codeContractNote': 'изолированный Node.js · скрытые тесты при проверке',
  'task.otherLanguage':
    'Это задание сгенерировано на другом языке: {language}. Текст задания не переводится; новые задания создаются на языке интерфейса.',

  'schema.kicker': 'Схема и пример данных',
  'schema.heading': 'Таблицы',
  'schema.tabsAria': 'Таблицы задания',
  'schema.sampleRows': 'Пример строк',

  'codeTask.kicker': 'Примеры-тесты',
  'codeTask.heading': 'Видимые тесты',
  'codeTask.intro':
    'Эти тесты видит ученик. При проверке запускается полный набор, включая скрытые тесты с граничными случаями.',
  'codeTask.hiddenNote':
    'Скрытые тесты не показываются: так решение нельзя подогнать под видимые примеры.',

  'hints.kicker': 'Подсказки',
  'hints.heading': 'Если зашли в тупик',
  'hints.intro':
    'Подсказки раскрываются постепенно: от идеи к нужному приёму. Полный ответ среди них не показывается.',
  'hints.show': 'Показать подсказку {number}',
  'hints.giveUpTitle': 'Совсем застряли?',
  'hints.giveUpText':
    'Попросите подробный разбор простыми словами: что требуется в задаче, как к ней подступиться, какая теория нужна и как работает эталонное решение.',
  'hints.giveUp': 'Сдаюсь, объясни',
  'hints.hideExplanation': 'Скрыть разбор',

  'editor.kicker': 'Ваш SQL',
  'editor.heading': 'Запрос к базе',
  'editor.placeholderComment': 'Напишите SQL-запрос',
  'editor.running': 'Выполняем…',
  'editor.check': 'Проверить запрос',
  'editor.debug': 'Выполнить на примере',
  'editor.debugTitle':
    'Выполнить запрос только на видимом примере данных: без проверки и без сохранения попытки',
  'editor.clear': 'Очистить',
  'editor.note': 'Один SQL-оператор · изменения откатываются',
  'editor.ariaLabel': 'Редактор SQL',
  'editor.codeKicker': 'Ваш код',
  'editor.codeHeading': 'Решение задачи',
  'editor.checkCode': 'Проверить код',
  'editor.runSampleCode': 'Запустить примеры',
  'editor.runSampleCodeTitle':
    'Запустить только видимые примеры-тесты: без скрытых проверок и без сохранения попытки',
  'editor.codeNote': 'JS / TS · только импорт rxjs · изолированный запуск',
  'editor.codeAriaLabel': 'Редактор кода',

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
  'debug.codeLoadingHeading': 'Запускаем видимые тесты…',
  'debug.codeLoadingText':
    'Код выполняется в изоляции только на видимых тестах; попытка не сохраняется.',
  'debug.codeErrorKicker': 'Отладка на видимых тестах',
  'debug.codeErrorHeading': 'Код не выполнился',
  'debug.codeErrorText': 'Исправьте ошибку в коде и запустите отладку снова.',
  'debug.codeKicker': 'Отладка · только видимые тесты',
  'debug.codeHeading': 'Результаты видимых тестов',
  'debug.codeSummary':
    'Видимые тесты выполнены за {duration}. Скрытые тесты не запускались, попытка не сохранена.',
  'debug.codeTestsTitle': 'Видимые тесты',
  'debug.logsTitle': 'Вывод console',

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
  'result.codePassedText': 'Код прошёл все тесты, включая скрытые.',
  'result.codeFailedSummary': 'Пройдено тестов: {passed} из {total}. Время: {duration}.',
  'result.codeHiddenBadge': 'скрытый тест',
  'result.codeFootnote':
    'Скрытые тесты не раскрываются: так решение нельзя подогнать под видимые примеры. Проверяется поведение функции, поэтому подойдёт любая корректная реализация.',
  'result.codePlaceholderText':
    '«Проверить код» запустит видимые и скрытые тесты. «Запустить примеры» выполнит только видимые тесты без сохранения попытки.',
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
  'pending.heading': 'Придумываем задачу и проверяем её выполнением',
  'pending.text':
    'Gemini создаёт новую схему и данные с эталонным SQL или функцию и тесты. Затем backend выполняет эталон в PostgreSQL или изолированном Node.js. Если проверка не проходит, модель исправляет задание. Это может занять до минуты.',
  'pending.step1': 'Схема и данные или функция',
  'pending.step2': 'Условие, эталон и тесты',
  'pending.step3': 'Проверка выполнением',

  'welcome.kicker': 'Тренировка SQL и JS/TS/RxJS без банка вопросов',
  'welcome.heading': 'Новое задание каждую попытку',
  'welcome.text':
    'Выберите направление, тему и сложность слева. Gemini сгенерирует оригинальное задание, а сервер проверит эталон и ваше решение на скрытых проверках: SQL выполняется в PostgreSQL, код — в изолированном Node.js.',
  'welcome.point1Title': 'Задание генерируется с нуля',
  'welcome.point1Text': 'Никакого фиксированного списка вопросов и типовых решений.',
  'welcome.point2Title': 'Проверяет выполнение, а не языковая модель',
  'welcome.point2Text':
    'SQL сравнивается по результату в PostgreSQL, код — по поведению на тестах; подойдёт любое корректное решение.',
  'welcome.point3Title': 'Скрытые проверки ловят подгонку под пример',
  'welcome.point3Text':
    'NULL, дубликаты, пустые группы, граничные значения и скрытые тесты проверяются отдельно.',

  'grid.empty': 'Нет строк',
  'error.enterSql': 'Введите SQL-запрос.',
  'error.enterCode': 'Введите код.',
  'error.noConnection': 'Нет соединения с API. Проверьте, что backend запущен.',
  'error.requestStatus': 'Ошибка запроса ({status})',
  'error.unknown': 'Неизвестная ошибка',
  'duration.ms': '{value} мс',
  'duration.s': '{value} с',
} as const;

export type TranslationKey = keyof typeof RU;

const EN: Record<TranslationKey, string> = {
  'app.title': 'pg_trainer — SQL & JS/TS/RxJS interview trainer',
  'app.description':
    'Interview trainer for SQL/PostgreSQL and JS/TS/RxJS. Tasks are generated from scratch and solutions are validated by execution.',
  'brand.subtitle': 'Interview trainer · PostgreSQL & JS/TS/RxJS · Gemini',
  'language.aria': 'Interface language',

  'track.label': 'Track',
  'track.aria': 'Training track',
  'track.sql': 'SQL / PostgreSQL',
  'track.js': 'JS / TS / RxJS',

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
    'Gemini invents a new task, and the server validates the reference by executing it before showing it. Usually takes 10–30 seconds.',

  'topic.any': 'Any topic',
  'topic.joins': 'JOINs and table relationships',
  'topic.aggregates': 'GROUP BY, HAVING, aggregates',
  'topic.subqueries': 'Subqueries',
  'topic.cte': 'CTE (WITH)',
  'topic.windows': 'Window functions',
  'topic.dml': 'INSERT / UPDATE / DELETE',
  'topic.jsAny': 'Any JS / TS / RxJS topic',
  'topic.jsBasics': 'JS fundamentals: functions, arrays, objects',
  'topic.jsAsync': 'Promises, async/await, Event Loop',
  'topic.jsTs': 'TypeScript: types, generics',
  'topic.rxjsCore': 'RxJS: operators and streams',
  'topic.rxjsAsync': 'RxJS: async, errors and subscriptions',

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
  'task.entryLabel': 'Exported function:',
  'task.codeContractNote': 'isolated Node.js · hidden tests on check',
  'task.otherLanguage':
    'This task was generated in another language: {language}. The task text is not translated; new tasks are generated in the interface language.',

  'schema.kicker': 'Schema and sample data',
  'schema.heading': 'Tables',
  'schema.tabsAria': 'Task tables',
  'schema.sampleRows': 'Sample rows',

  'codeTask.kicker': 'Sample tests',
  'codeTask.heading': 'Visible tests',
  'codeTask.intro':
    'The learner sees these tests. Checking runs the full suite, including hidden edge-case tests.',
  'codeTask.hiddenNote':
    'Hidden tests are not shown, so a solution cannot be fitted to the visible examples.',

  'hints.kicker': 'Hints',
  'hints.heading': 'If you get stuck',
  'hints.intro':
    'Hints unlock gradually, from a general idea to the key technique. The full answer is never shown among them.',
  'hints.show': 'Show hint {number}',
  'hints.giveUpTitle': 'Completely stuck?',
  'hints.giveUpText':
    'Ask for a detailed plain-language walkthrough: what the task requires, how to approach it, which theory you need and how the reference solution works.',
  'hints.giveUp': 'I give up, explain',
  'hints.hideExplanation': 'Hide walkthrough',

  'editor.kicker': 'Your SQL',
  'editor.heading': 'Database query',
  'editor.placeholderComment': 'Write a SQL query',
  'editor.running': 'Running…',
  'editor.check': 'Check query',
  'editor.debug': 'Run on sample',
  'editor.debugTitle':
    'Run the query only on the visible sample data: no checking and no saved attempt',
  'editor.clear': 'Clear',
  'editor.note': 'One SQL statement · changes are rolled back',
  'editor.ariaLabel': 'SQL editor',
  'editor.codeKicker': 'Your code',
  'editor.codeHeading': 'Solution',
  'editor.checkCode': 'Check code',
  'editor.runSampleCode': 'Run sample tests',
  'editor.runSampleCodeTitle':
    'Run only the visible sample tests: no hidden checks and no saved attempt',
  'editor.codeNote': 'JS / TS · rxjs imports only · isolated run',
  'editor.codeAriaLabel': 'Code editor',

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
  'debug.codeLoadingHeading': 'Running visible tests…',
  'debug.codeLoadingText':
    'The code runs in isolation against visible tests only; no attempt is saved.',
  'debug.codeErrorKicker': 'Debugging visible tests',
  'debug.codeErrorHeading': 'Code failed to run',
  'debug.codeErrorText': 'Fix the code error and run debug again.',
  'debug.codeKicker': 'Debug · visible tests only',
  'debug.codeHeading': 'Visible test results',
  'debug.codeSummary':
    'Visible tests ran in {duration}. Hidden tests were not run and no attempt was saved.',
  'debug.codeTestsTitle': 'Visible tests',
  'debug.logsTitle': 'Console output',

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
  'result.codePassedText': 'The code passed all tests, including hidden ones.',
  'result.codeFailedSummary': 'Tests passed: {passed} of {total}. Time: {duration}.',
  'result.codeHiddenBadge': 'hidden test',
  'result.codeFootnote':
    'Hidden tests are not revealed, so a solution cannot be fitted to the visible examples. Checking compares function behavior, so any correct implementation is accepted.',
  'result.codePlaceholderText':
    '“Check code” runs visible and hidden tests. “Run sample tests” runs only visible tests without saving an attempt.',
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
  'pending.heading': 'Inventing a task and validating it by execution',
  'pending.text':
    'Gemini creates a new schema and data with a reference query, or a function and tests. Then the backend runs the reference in PostgreSQL or an isolated Node.js runner. If validation fails, the model fixes the task. This can take up to a minute.',
  'pending.step1': 'Schema and data or function',
  'pending.step2': 'Prompt, reference and tests',
  'pending.step3': 'Validation by execution',

  'welcome.kicker': 'SQL and JS/TS/RxJS practice without a question bank',
  'welcome.heading': 'A fresh task every time',
  'welcome.text':
    'Pick a track, topic and difficulty on the left. Gemini will generate an original task, and the server will validate the reference and your solution with hidden checks: SQL runs in PostgreSQL, code runs in an isolated Node.js runner.',
  'welcome.point1Title': 'Every task is generated from scratch',
  'welcome.point1Text': 'No fixed list of questions or canned solutions.',
  'welcome.point2Title': 'Execution validates, not a language model',
  'welcome.point2Text':
    'SQL is compared by result in PostgreSQL and code by behavior on tests, so any correct solution is accepted.',
  'welcome.point3Title': 'Hidden checks catch overfitting to the sample',
  'welcome.point3Text':
    'NULLs, duplicates, empty groups, boundary values and hidden tests are checked separately.',

  'grid.empty': 'No rows',
  'error.enterSql': 'Enter a SQL query.',
  'error.enterCode': 'Enter code.',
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
