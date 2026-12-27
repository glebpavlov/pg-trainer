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

export interface TopicDefinition {
  id: string;
  labels: Record<Language, string>;
  kind: StatementKind | null;
  instruction: string;
}

export const TOPICS: TopicDefinition[] = [
  {
    id: 'any',
    labels: { ru: 'Любая тема', en: 'Any topic' },
    kind: null,
    instruction:
      'Choose one fresh, practical SQL topic yourself (joins, grouping, subqueries, CTE, window functions, or a single data-modifying statement).',
  },
  {
    id: 'joins',
    labels: { ru: 'JOIN и связи таблиц', en: 'JOINs and table relationships' },
    kind: 'select',
    instruction:
      'The task must require joining at least two tables, including a LEFT JOIN or an anti-join where appropriate.',
  },
  {
    id: 'aggregates',
    labels: { ru: 'GROUP BY, HAVING, агрегаты', en: 'GROUP BY, HAVING, aggregates' },
    kind: 'select',
    instruction:
      'The task must require grouping, aggregate functions and/or HAVING. Make sure NULL and empty groups are handled deliberately.',
  },
  {
    id: 'subqueries',
    labels: { ru: 'Подзапросы', en: 'Subqueries' },
    kind: 'select',
    instruction:
      'The task must require a scalar subquery, IN/EXISTS, or a correlated subquery.',
  },
  {
    id: 'cte',
    labels: { ru: 'CTE (WITH)', en: 'CTE (WITH)' },
    kind: 'select',
    instruction:
      'The task must require a common table expression. More than one CTE or a data-modifying CTE is fine for a SELECT task only when it does not modify data.',
  },
  {
    id: 'windows',
    labels: { ru: 'Оконные функции', en: 'Window functions' },
    kind: 'select',
    instruction:
      'The task must require at least one window function (ranking, running total, LAG/LEAD, etc.). Ordering and ties must be unambiguous.',
  },
  {
    id: 'dml',
    labels: { ru: 'INSERT / UPDATE / DELETE', en: 'INSERT / UPDATE / DELETE' },
    kind: 'dml',
    instruction:
      'The task must ask for exactly one data-modifying statement: INSERT, UPDATE, or DELETE. Do not use RETURNING. Describe the required final state precisely.',
  },
];

export function getTopic(id: string): TopicDefinition {
  return TOPICS.find((topic) => topic.id === id) ?? TOPICS[0]!;
}

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
