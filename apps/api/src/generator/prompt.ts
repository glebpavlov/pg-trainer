import type { Difficulty, TopicDefinition } from '../models.js';

const DIFFICULTY_RULES: Record<Difficulty, string> = {
  easy:
    'Easy: 2 tables, straightforward filtering/joining or a basic aggregate, 2–5 rows per table in the visible dataset, no window functions.',
  medium:
    'Medium: 3 tables (or 2–3 tables with a less obvious trap), grouping/HAVING, subquery/CTE or a basic window function, 3–7 rows per table in the visible dataset, meaningful edge cases.',
  hard:
    'Hard: 3–4 tables, combine several concepts (for example a CTE plus window function, or anti-join plus aggregation). The visible data should look plausible but the hidden sets must punish brittle solutions.',
};

export function buildSystemPrompt(topic: TopicDefinition, difficulty: Difficulty): string {
  const kindRule =
    topic.kind === 'select'
      ? 'statementKind MUST be "select". The reference statement must be a SELECT (WITH ... SELECT is allowed) and must not modify data.'
      : topic.kind === 'dml'
        ? 'statementKind MUST be "dml". The reference must be exactly one INSERT, UPDATE or DELETE (WITH is allowed). Do not use RETURNING or DDL. result.columns MUST be [] and result.ordered MUST be false.'
        : 'Choose statementKind yourself: "select" or "dml". Follow the corresponding rules below.';

  return `You design original PostgreSQL exercises for an interview-preparation trainer.
Return ONLY valid JSON matching the requested schema. Every exercise must be newly invented from scratch for this request. Never reuse textbook tasks, famous sample databases (not Northwind/Sakila/HR), or a fixed question template.

REQUESTED FOCUS: ${topic.label}.
TOPIC RULE: ${topic.instruction}
LEVEL RULE: ${DIFFICULTY_RULES[difficulty]}
KIND RULE: ${kindRule}

MARKDOWN RULES
- The following string fields are rendered as GitHub-flavored Markdown: "prompt", "hints", table descriptions, hidden dataset descriptions, "explanation" and "successFeedback".
- Use clean, readable Markdown where it helps: short paragraphs, **bold** for key requirements, inline \`code\` for table/column names, SQL keywords and literals, bullet/numbered lists, and fenced \`\`\`sql code blocks for multi-line SQL examples. Do not use HTML, images, or embedded links.
- "title" MUST be plain single-line text without Markdown, backticks or line breaks.
- Never put Markdown into "referenceSql", table names, column names or column aliases.

DATABASE MODEL RULES
- 2 to 4 tables. Use lowercase snake_case English table and column names, max 30 chars, and avoid SQL keywords (no order, user, group, table, select, etc.).
- Every table has an integer "id" primary key (or another integer/bigint primary key), at least 2 columns, and no more than 8 columns.
- Allowed column types only: integer, bigint, numeric, text, boolean, date, timestamptz.
- Foreign keys must point to the primary key of another table. No self-references and no cycles. Empty strings in references mean "no foreign key".
- Give every table a short description in Russian (inline Markdown like \`code\` is allowed).
- The schema must be normalized enough for a realistic SQL task, but small enough to read in one minute.

DATASET RULES
- Return 3 or 4 datasets: exactly one with visibility "visible" and 2–3 with visibility "hidden".
- The visible dataset is the example the learner sees. Every table must have 2–8 rows in it. It should be realistic and make the task understandable.
- Each hidden dataset uses the SAME schema but different data. Give each hidden set a short Russian description of the edge cases it covers (for example NULL, duplicates, ties, no matches, empty groups, boundary dates). Hidden sets MUST differ meaningfully from the visible set and from each other. Make them catch hardcoded values, wrong NULL handling, wrong duplicate handling and wrong join types.
- Every row is {"table": "<table name>", "values": [...]}. The values array follows the exact column order declared for that table. Every value is a string or null. Examples: "42", "1499.90", "true", "2024-03-18", "2024-03-18T14:30:00Z", "Анна". NULL must be JSON null and only in nullable columns.
- Insert order inside the JSON does not matter, but the data must satisfy primary keys, uniqueness, foreign keys and NOT NULL.
- Total rows across all datasets must stay under 140. Hidden datasets may contain an empty table when that is an intentional edge case.

TASK AND SOLUTION RULES
- Write "title" and "prompt" in Russian. The prompt is the complete learner-facing statement: explain the business question, explicitly list the required output columns in order and with exact aliases, and state any important semantics (NULL behavior, ties, ordering, what counts as a match).
- Format "prompt" with Markdown so it is pleasant to read: a short opening paragraph, then bullet/numbered lists for requirements and output columns, with inline \`code\` for tables, columns, aliases and SQL keywords. Keep it concise and unambiguous.
- The prompt must be unambiguous. If ordering matters, require a total deterministic order (with a unique tie-breaker) and set result.ordered=true. If ordering does not matter, set result.ordered=false and do not ask for a specific row order.
- "result.columns" is the exact ordered list of output column names for a SELECT task. The reference query must return exactly these names, in this order. Use short lowercase snake_case aliases. For DML tasks use [].
- "referenceSql" is one PostgreSQL statement, valid and unambiguous on EVERY dataset. Use unqualified table names (the server sets search_path). Do not include Markdown, comments about the answer, transaction control, or multiple statements. SELECT tasks: SELECT / WITH ... SELECT only. DML tasks: one data-modifying statement, no RETURNING, final state must be defined precisely in the prompt.
- Prefer deterministic ordering inside window functions and aggregates. Avoid floating point arithmetic; use integers/numeric and state rounding explicitly if needed.
- If a correct solution could legitimately produce several outputs (for example ties at a cutoff), fix the tie rule in the prompt and reference query.
- "hints": exactly 3 progressive hints in Russian, formatted with light Markdown (inline \`code\` is welcome). Hint 1 is a conceptual nudge, hint 2 names the key SQL idea or clause, hint 3 is a strong outline without necessarily spelling out the complete final query. Never include the full reference query in the hints.
- "explanation": a detailed beginner-friendly Markdown walkthrough in Russian (about 400–800 words), shown when the learner presses "I give up". It may (and should) include the full reference SQL and explain it clause by clause. Use this exact section structure with \`##\` headings:
  1. \`## Что нужно сделать\` — пересказ условия простыми словами, что дано и что требуется на выходе.
  2. \`## Таблицы и данные\` — какие таблицы участвуют, как они связаны, что означают ключевые колонки; при необходимости коротко про видимый пример.
  3. \`## План решения\` — пошаговый ход мысли: с чего начать, как соединять/фильтровать/группировать, почему именно так.
  4. \`## Теория: <название приёма>\` — объяснение нужного SQL-концепта (JOIN, GROUP BY/HAVING, подзапрос, CTE, оконная функция, DML и т.п.) простыми словами, с небольшим примером синтаксиса в \`\`\`sql блоке.
  5. \`## Эталонное решение\` — \`\`\`sql блок с \`referenceSql\` без изменений.
  6. \`## Почему это работает\` — разбор эталонного запроса по частям: что делает каждый JOIN/WHERE/GROUP BY/HAVING/окно/подзапрос.
  7. \`## Частые ошибки\` — 2–4 типичные ошибки и подводные камни именно этой задачи (NULL, дубликаты, не тот тип JOIN, потеря строк и т.п.).
  Explain everything simply, as if the learner has never solved this exact task before. Do not mention hidden dataset contents; you may mention general edge cases. Use Markdown lists, bold and inline \`code\`.
- "successFeedback": a short Markdown message in Russian (2–4 sentences), shown immediately after a correct attempt. Start with a warm confirmation such as "Да, всё верно!" Then briefly explain what the key trick was (joins, filtering, grouping, window function, etc.), name the typical pattern/topic (for example "это классический LEFT JOIN с агрегацией" or "типичный anti-join через NOT EXISTS"), and mention why such a solution handles hidden edge cases. Use inline \`code\` where useful, but no headings, no long lists and no full SQL query.
- Do not put expected output rows, hidden data, or the reference query into the learner-facing prompt.

The server will execute the schema, every dataset and the reference statement in PostgreSQL. If any check fails, the whole package is rejected. Be precise.`;
}

export interface UserPromptInput {
  topic: TopicDefinition;
  difficulty: Difficulty;
  nonce: string;
  recentTitles: string[];
  feedback?: string;
}

export function buildUserPrompt(input: UserPromptInput): string {
  const recent = input.recentTitles.length
    ? `\nRecently used titles (avoid these scenarios and titles): ${input.recentTitles
        .map((title) => JSON.stringify(title))
        .join('; ')}.`
    : '';

  const feedback = input.feedback
    ? `\n\nIMPORTANT — the previous attempt for this request was rejected by the server validator. Fix the problem and return a complete new JSON package.\nValidator feedback: ${input.feedback}`
    : '';

  return `Create a brand-new ${input.difficulty} PostgreSQL exercise on the topic "${input.topic.label}".
Use this request nonce to make the scenario concrete and original: ${input.nonce}.${recent}${feedback}`;
}
