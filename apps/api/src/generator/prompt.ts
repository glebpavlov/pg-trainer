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

DATABASE MODEL RULES
- 2 to 4 tables. Use lowercase snake_case English table and column names, max 30 chars, and avoid SQL keywords (no order, user, group, table, select, etc.).
- Every table has an integer "id" primary key (or another integer/bigint primary key), at least 2 columns, and no more than 8 columns.
- Allowed column types only: integer, bigint, numeric, text, boolean, date, timestamptz.
- Foreign keys must point to the primary key of another table. No self-references and no cycles. Empty strings in references mean "no foreign key".
- Give every table a short description in Russian.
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
- The prompt must be unambiguous. If ordering matters, require a total deterministic order (with a unique tie-breaker) and set result.ordered=true. If ordering does not matter, set result.ordered=false and do not ask for a specific row order.
- "result.columns" is the exact ordered list of output column names for a SELECT task. The reference query must return exactly these names, in this order. Use short lowercase snake_case aliases. For DML tasks use [].
- "referenceSql" is one PostgreSQL statement, valid and unambiguous on EVERY dataset. Use unqualified table names (the server sets search_path). Do not include Markdown, comments about the answer, transaction control, or multiple statements. SELECT tasks: SELECT / WITH ... SELECT only. DML tasks: one data-modifying statement, no RETURNING, final state must be defined precisely in the prompt.
- Prefer deterministic ordering inside window functions and aggregates. Avoid floating point arithmetic; use integers/numeric and state rounding explicitly if needed.
- If a correct solution could legitimately produce several outputs (for example ties at a cutoff), fix the tie rule in the prompt and reference query.
- "hints": exactly 3 progressive hints in Russian. Hint 1 is a conceptual nudge, hint 2 names the key SQL idea or clause, hint 3 is a strong outline without necessarily spelling out the complete final query. Never include the full reference query in the hints.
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
