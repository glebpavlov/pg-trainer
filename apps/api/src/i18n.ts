export type Language = 'ru' | 'en';

export const LANGUAGES: readonly Language[] = ['ru', 'en'];
export const DEFAULT_LANGUAGE: Language = 'ru';

const RU = {
  'error.unknownTrack': 'Неизвестное направление',
  'error.unknownTopic': 'Неизвестная тема',
  'error.topicTrackMismatch': 'Тема не относится к выбранному направлению',
  'error.unknownDifficulty': 'Неизвестная сложность',
  'error.unknownLanguage': 'Неизвестный язык',
  'error.taskNotFound': 'Задание не найдено',
  'error.enterSql': 'Введите SQL-запрос',
  'error.sqlTooLong': 'Слишком длинный запрос',
  'error.sqlNullByte': 'Запрос содержит недопустимый символ',
  'error.enterCode': 'Введите код',
  'error.codeTooLong': 'Слишком длинный код',
  'error.codeNullByte': 'Код содержит недопустимый символ',
  'error.taskNotReady': 'Задание ещё не готово',
  'error.incompleteTask': 'Готовая задача содержит неполные данные',
  'error.internal': 'Внутренняя ошибка сервера',
  'error.request': 'Ошибка запроса',

  'sandbox.multipleStatements': 'Нужно отправить ровно один SQL-оператор.',
  'sandbox.readOnly': 'В задании на SELECT нельзя изменять данные.',
  'sandbox.timeout': 'Запрос выполнялся слишком долго (лимит {seconds} с).',
  'sandbox.parameters':
    'Не используйте параметры вида $1: запрос должен быть самодостаточным.',
  'sandbox.syntax': 'Синтаксическая ошибка PostgreSQL: {message}',
  'sandbox.postgres': 'PostgreSQL: {message}',
  'sandbox.details': 'Подробности:',
  'sandbox.hint': 'Подсказка:',
  'sandbox.schemaWord': 'схема',
  'sandbox.loadFailed': 'Не удалось загрузить данные задания в песочницу: {details}',
  'sandbox.tableTooManyRows':
    'Таблица {table} содержит слишком много строк (лимит {limit}).',
  'sandbox.selectTooManyRows':
    'Запрос вернул больше {limit} строк. Для учебного задания это слишком много.',

  'check.sampleData': 'Пример данных',
  'check.hiddenDataset': 'Скрытый набор',
  'check.passed': 'Проверка пройдена',
  'check.failed': 'Результат не совпал',
  'check.codeExecution': 'Выполнение кода',

  'code.compileError': 'Ошибка компиляции: {details}',
  'code.missingExport':
    'Не найдена экспортируемая функция {name}. Экспортируйте её из кода через export.',
  'code.timeout': 'Код выполнялся слишком долго (лимит {seconds} с).',
  'code.internal': 'Ошибка запуска кода: {details}',
  'code.testFailed': 'Тест не пройден: {details}',
  'code.testFailedGeneric': 'Тест не пройден',
  'code.hiddenTestFailed': 'Скрытый тест не пройден',
  'code.hiddenTestName': 'Скрытый тест {number}',
  'code.noTests': 'В задании нет тестов',

  'compare.columnCount': 'Нужно {expected} колонок, запрос вернул {actual}.',
  'compare.columnMismatch': 'Названия или порядок колонок не совпадают с условием.',
  'compare.rowOrder': 'Строки или их порядок отличаются от ожидаемых.',
  'compare.rowSet': 'Набор строк отличается от ожидаемого.',
  'compare.dmlState': 'Итоговое состояние таблиц отличается от требуемого.',
  'compare.kindMismatch': 'Тип результата не соответствует заданию.',

  'generation.failed':
    'Не удалось получить корректное задание за {attempts} попытки. Последняя причина: {reason}',
  'generation.invalidJson': 'модель вернула JSON, не соответствующий схеме: {details}',
  'generation.internal': 'Внутренняя ошибка генерации: {details}',
  'generation.unknown': 'неизвестная ошибка',
  'generation.responseNotJson': 'Ответ модели не является корректным JSON',

  'llm.noKeys':
    'Не настроены ключи Gemini. Добавьте GEMINI_API_KEYS в .env и перезапустите приложение.',
  'llm.noAttempts': 'нет доступных попыток',
  'llm.keysPaused':
    'Все ключи Gemini сейчас на паузе из-за лимитов. Следующая попытка возможна после {time}.',
  'llm.proxiesPaused': 'Все SOCKS5-прокси временно недоступны. Попробуйте позже.',
  'llm.networkError': 'сетевая ошибка через {proxy}',
  'llm.invalidJson': 'Gemini вернул некорректный JSON-ответ',
  'llm.blocked': 'Gemini заблокировал генерацию: {reason}',
  'llm.empty': 'Gemini вернул пустой ответ',
  'llm.truncated': 'Ответ Gemini обрезан по лимиту токенов',
  'llm.keyLimit': 'лимит ключа {key}',
  'llm.keyRejected': 'ключ {key} отклонён',
  'llm.unavailableStatus': 'Gemini временно недоступен ({status})',
  'llm.rejected': 'Gemini отклонил запрос ({status}): {message}',
  'llm.failed':
    'Не удалось получить ответ Gemini: {problem}. Попробуйте сгенерировать задание ещё раз позже.',
} as const;

export type MessageKey = keyof typeof RU;

const EN: Record<MessageKey, string> = {
  'error.unknownTrack': 'Unknown track',
  'error.unknownTopic': 'Unknown topic',
  'error.topicTrackMismatch': 'The topic does not belong to the selected track',
  'error.unknownDifficulty': 'Unknown difficulty',
  'error.unknownLanguage': 'Unknown language',
  'error.taskNotFound': 'Task not found',
  'error.enterSql': 'Enter a SQL query',
  'error.sqlTooLong': 'The query is too long',
  'error.sqlNullByte': 'The query contains an invalid character',
  'error.enterCode': 'Enter code',
  'error.codeTooLong': 'The code is too long',
  'error.codeNullByte': 'The code contains an invalid character',
  'error.taskNotReady': 'The task is not ready yet',
  'error.incompleteTask': 'The ready task contains incomplete data',
  'error.internal': 'Internal server error',
  'error.request': 'Request error',

  'sandbox.multipleStatements': 'Send exactly one SQL statement.',
  'sandbox.readOnly': 'A SELECT task cannot modify data.',
  'sandbox.timeout': 'The query took too long (limit: {seconds} s).',
  'sandbox.parameters': 'Do not use parameters like $1: the query must be self-contained.',
  'sandbox.syntax': 'PostgreSQL syntax error: {message}',
  'sandbox.postgres': 'PostgreSQL: {message}',
  'sandbox.details': 'Detail:',
  'sandbox.hint': 'Hint:',
  'sandbox.schemaWord': 'schema',
  'sandbox.loadFailed': 'Failed to load the task data into the sandbox: {details}',
  'sandbox.tableTooManyRows': 'Table {table} has too many rows (limit {limit}).',
  'sandbox.selectTooManyRows':
    'The query returned more than {limit} rows, which is too many for a learning task.',

  'check.sampleData': 'Sample data',
  'check.hiddenDataset': 'Hidden dataset',
  'check.passed': 'Check passed',
  'check.failed': 'Result mismatch',
  'check.codeExecution': 'Code execution',

  'code.compileError': 'Compilation error: {details}',
  'code.missingExport':
    'Exported function {name} was not found. Export it from your code with export.',
  'code.timeout': 'Code took too long to run (limit: {seconds} s).',
  'code.internal': 'Code execution error: {details}',
  'code.testFailed': 'Test failed: {details}',
  'code.testFailedGeneric': 'Test failed',
  'code.hiddenTestFailed': 'Hidden test failed',
  'code.hiddenTestName': 'Hidden test {number}',
  'code.noTests': 'The task has no tests',

  'compare.columnCount': 'Expected {expected} columns, the query returned {actual}.',
  'compare.columnMismatch': 'Column names or their order do not match the task requirements.',
  'compare.rowOrder': 'The rows or their order differ from the expected result.',
  'compare.rowSet': 'The set of rows differs from the expected result.',
  'compare.dmlState': 'The final table state differs from the required one.',
  'compare.kindMismatch': 'The result type does not match the task.',

  'generation.failed': 'Could not generate a valid task in {attempts} attempts. Last reason: {reason}',
  'generation.invalidJson': 'the model returned JSON that does not match the schema: {details}',
  'generation.internal': 'Internal generation error: {details}',
  'generation.unknown': 'unknown error',
  'generation.responseNotJson': 'The model response is not valid JSON',

  'llm.noKeys':
    'Gemini API keys are not configured. Add GEMINI_API_KEYS to .env and restart the application.',
  'llm.noAttempts': 'no available attempts',
  'llm.keysPaused':
    'All Gemini keys are cooling down due to rate limits. The next attempt is possible after {time}.',
  'llm.proxiesPaused': 'All SOCKS5 proxies are temporarily unavailable. Try again later.',
  'llm.networkError': 'network error via {proxy}',
  'llm.invalidJson': 'Gemini returned an invalid JSON response',
  'llm.blocked': 'Gemini blocked generation: {reason}',
  'llm.empty': 'Gemini returned an empty response',
  'llm.truncated': 'The Gemini response was truncated by the token limit',
  'llm.keyLimit': 'rate limit on {key}',
  'llm.keyRejected': '{key} rejected',
  'llm.unavailableStatus': 'Gemini is temporarily unavailable ({status})',
  'llm.rejected': 'Gemini rejected the request ({status}): {message}',
  'llm.failed':
    'Failed to get a response from Gemini: {problem}. Try generating the task again later.',
};

const MESSAGES: Record<Language, Record<MessageKey, string>> = { ru: RU, en: EN };

export function isLanguage(value: unknown): value is Language {
  return value === 'ru' || value === 'en';
}

export function t(
  language: Language,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template = MESSAGES[language][key] ?? RU[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Picks the best supported language from an Accept-Language header (q-values respected). */
export function languageFromAcceptLanguage(
  header: string | string[] | undefined,
): Language {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  const entries = raw
    .split(',')
    .map((part, index) => {
      const [tagPart, ...params] = part.trim().split(';');
      const tag = (tagPart ?? '').trim().toLowerCase();
      let q = 1;
      for (const param of params) {
        const [key, value] = param.trim().split('=');
        if (key?.toLowerCase() === 'q') {
          const parsed = Number(value);
          if (Number.isFinite(parsed)) q = parsed;
        }
      }
      return { tag, q, index };
    })
    .filter((entry) => entry.tag.length > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const entry of entries) {
    if (entry.q <= 0) continue;
    if (entry.tag === 'ru' || entry.tag.startsWith('ru-')) return 'ru';
    if (entry.tag === 'en' || entry.tag.startsWith('en-')) return 'en';
  }
  return DEFAULT_LANGUAGE;
}
