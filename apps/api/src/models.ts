import type { CanonicalRow } from './canonical.js';
import type { Language } from './i18n.js';

export const COLUMN_TYPES = [
  'integer',
  'bigint',
  'numeric',
  'text',
  'boolean',
  'date',
  'timestamptz',
] as const;

export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface ColumnReference {
  table: string;
  column: string;
}

export interface ColumnDef {
  name: string;
  type: ColumnType;
  nullable: boolean;
  primaryKey: boolean;
  unique: boolean;
  references: ColumnReference | null;
}

export interface TableDef {
  name: string;
  description: string;
  columns: ColumnDef[];
}

export interface SchemaModel {
  tables: TableDef[];
}

export type SeedCell = string | null;

export interface SeedRow {
  table: string;
  values: SeedCell[];
}

export type DatasetVisibility = 'visible' | 'hidden';

export interface DatasetDraft {
  name: string;
  visibility: DatasetVisibility;
  description: string;
  rows: SeedRow[];
}

export interface ExpectedSelect {
  kind: 'select';
  columns: string[];
  rows: CanonicalRow[];
}

export interface ExpectedTableState {
  columns: string[];
  rows: CanonicalRow[];
}

export interface ExpectedDml {
  kind: 'dml';
  tables: Record<string, ExpectedTableState>;
}

export type Expected = ExpectedSelect | ExpectedDml;

export interface Dataset extends DatasetDraft {
  expected: Expected;
}

export type StatementKind = 'select' | 'dml';

export interface TaskDraft {
  title: string;
  prompt: string;
  statementKind: StatementKind;
  schema: SchemaModel;
  datasets: DatasetDraft[];
  result: {
    ordered: boolean;
    columns: string[];
  };
  referenceSql: string;
  hints: string[];
  explanation: string;
  successFeedback: string;
}

export const TRACKS = [
  { id: 'sql', labels: { ru: 'SQL / PostgreSQL', en: 'SQL / PostgreSQL' } },
  { id: 'js', labels: { ru: 'JS / TS / RxJS', en: 'JS / TS / RxJS' } },
] as const;

export type TrackId = (typeof TRACKS)[number]['id'];

export function isTrackId(value: unknown): value is TrackId {
  return typeof value === 'string' && TRACKS.some((track) => track.id === value);
}

export function getTrack(id: TrackId) {
  return TRACKS.find((track) => track.id === id) ?? TRACKS[0];
}

export interface TopicDefinition {
  id: string;
  track: TrackId;
  labels: Record<Language, string>;
  kind: StatementKind | null;
  instruction: string;
}

export const TOPICS: TopicDefinition[] = [
  {
    id: 'any',
    track: 'sql',
    labels: { ru: 'Любая тема', en: 'Any topic' },
    kind: null,
    instruction:
      'Choose one fresh, practical SQL topic yourself (joins, grouping, subqueries, CTE, window functions, or a single data-modifying statement).',
  },
  {
    id: 'joins',
    track: 'sql',
    labels: { ru: 'JOIN и связи таблиц', en: 'JOINs and table relationships' },
    kind: 'select',
    instruction:
      'The task must require joining at least two tables, including a LEFT JOIN or an anti-join where appropriate.',
  },
  {
    id: 'aggregates',
    track: 'sql',
    labels: { ru: 'GROUP BY, HAVING, агрегаты', en: 'GROUP BY, HAVING, aggregates' },
    kind: 'select',
    instruction:
      'The task must require grouping, aggregate functions and/or HAVING. Make sure NULL and empty groups are handled deliberately.',
  },
  {
    id: 'subqueries',
    track: 'sql',
    labels: { ru: 'Подзапросы', en: 'Subqueries' },
    kind: 'select',
    instruction:
      'The task must require a scalar subquery, IN/EXISTS, or a correlated subquery.',
  },
  {
    id: 'cte',
    track: 'sql',
    labels: { ru: 'CTE (WITH)', en: 'CTE (WITH)' },
    kind: 'select',
    instruction:
      'The task must require a common table expression. More than one CTE or a data-modifying CTE is fine for a SELECT task only when it does not modify data.',
  },
  {
    id: 'windows',
    track: 'sql',
    labels: { ru: 'Оконные функции', en: 'Window functions' },
    kind: 'select',
    instruction:
      'The task must require at least one window function (ranking, running total, LAG/LEAD, etc.). Ordering and ties must be unambiguous.',
  },
  {
    id: 'dml',
    track: 'sql',
    labels: { ru: 'INSERT / UPDATE / DELETE', en: 'INSERT / UPDATE / DELETE' },
    kind: 'dml',
    instruction:
      'The task must ask for exactly one data-modifying statement: INSERT, UPDATE, or DELETE. Do not use RETURNING. Describe the required final state precisely.',
  },
  {
    id: 'js-any',
    track: 'js',
    labels: {
      ru: 'Любая тема JS / TS / RxJS',
      en: 'Any JS / TS / RxJS topic',
    },
    kind: null,
    instruction:
      'Choose one fresh, practical JavaScript/TypeScript/RxJS function task yourself: JS fundamentals, async/Promises, TypeScript, or RxJS streams.',
  },
  {
    id: 'js-basics',
    track: 'js',
    labels: {
      ru: 'Основы JS: функции, массивы, объекты',
      en: 'JS fundamentals: functions, arrays, objects',
    },
    kind: null,
    instruction:
      'The task must test JavaScript fundamentals: closures, `this`, array/object methods, prototypes, equality/coercion, or small utility functions. Focus on a pure function contract with subtle edge cases.',
  },
  {
    id: 'js-async',
    track: 'js',
    labels: {
      ru: 'Promise, async/await, Event Loop',
      en: 'Promises, async/await, Event Loop',
    },
    kind: null,
    instruction:
      'The task must test Promises/async-await or the event loop: sequencing, error handling, concurrency limits, retries/timeouts, or preserving result order. The exported function returns a Promise.',
  },
  {
    id: 'js-ts',
    track: 'js',
    labels: {
      ru: 'TypeScript: типы, дженерики',
      en: 'TypeScript: types, generics',
    },
    kind: null,
    instruction:
      'The task must require TypeScript: typed generics, discriminated unions, type guards, utility types or typed API wrappers. Set codeLanguage to "ts"; runtime tests verify behavior, while the prompt should emphasize types. The learner must export the function.',
  },
  {
    id: 'rxjs-core',
    track: 'js',
    labels: { ru: 'RxJS: операторы и потоки', en: 'RxJS: operators and streams' },
    kind: null,
    instruction:
      'The task must require RxJS 7 operators on streams: map/filter/scan/reduce, flattening (switchMap/mergeMap/concatMap), combining streams (combineLatest/forkJoin), error handling or multicasting. The exported function takes plain JSON-serializable arguments and returns an Observable; tests use collect(). Set codeLanguage to "ts".',
  },
  {
    id: 'rxjs-async',
    track: 'js',
    labels: {
      ru: 'RxJS: асинхронность и отписки',
      en: 'RxJS: async, errors and subscriptions',
    },
    kind: null,
    instruction:
      'The task must test RxJS async behavior: debounceTime/throttleTime/auditTime, delay, retry, takeUntil, switchMap cancellation or race. Keep timings small (up to ~40 ms) and deterministic; tests use collect(). Set codeLanguage to "ts".',
  },
];

export function findTopic(id: string): TopicDefinition | undefined {
  return TOPICS.find((topic) => topic.id === id);
}

export function getTopic(id: string): TopicDefinition {
  return findTopic(id) ?? TOPICS[0]!;
}

export function topicsForTrack(track: TrackId): TopicDefinition[] {
  return TOPICS.filter((topic) => topic.track === track);
}

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
