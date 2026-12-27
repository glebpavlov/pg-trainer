export type TaskStatus = 'queued' | 'generating' | 'ready' | 'failed';
export type TrackId = 'sql' | 'js';
export type StatementKind = 'select' | 'dml';
export type Language = 'ru' | 'en';
export type CodeLanguage = 'js' | 'ts';
export type ColumnType =
  | 'integer'
  | 'bigint'
  | 'numeric'
  | 'text'
  | 'boolean'
  | 'date'
  | 'timestamptz';

export interface LlmStatus {
  configured: boolean;
  keyCount: number;
  proxyCount: number;
  availableKeys: number;
  availableProxies: number;
  nextKeyAt: string | null;
  nextProxyAt: string | null;
  nextGlobalRequestAt: string | null;
}

export interface HealthResponse {
  ok: boolean;
  database: 'ok' | 'error';
  llm: LlmStatus | null;
  tracks: { id: TrackId; label: string }[];
  topics: { id: string; label: string; track: TrackId; kind: StatementKind | null }[];
  difficulties: string[];
}

export interface TaskSummary {
  id: string;
  status: TaskStatus;
  track: TrackId;
  topic: string;
  difficulty: string;
  language: Language;
  title: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
}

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

export interface AttemptSummary {
  id: string;
  passed: boolean;
  durationMs: number;
  createdAt: string;
  sql: string | null;
  code: string | null;
}

export interface TaskDetailBase extends TaskSummary {
  prompt: string;
  hints: string[];
  explanation: string | null;
  successFeedback: string | null;
  attempts: AttemptSummary[];
}

export interface SqlTaskDetail extends TaskDetailBase {
  track: 'sql';
  statementKind: StatementKind;
  ordered: boolean;
  columns: string[];
  schema: SchemaModel;
  visibleDataset: {
    name: string;
    description: string;
    rows: { table: string; values: (string | null)[] }[];
  };
  hiddenDatasets: { name: string; description: string }[];
}

export interface CodeVisibleTest {
  name: string;
  code: string;
}

export interface CodeTaskDetail extends TaskDetailBase {
  track: 'js';
  code: {
    language: CodeLanguage;
    entry: string;
    starterCode: string;
    tests: CodeVisibleTest[];
  };
}

export type TaskDetail = SqlTaskDetail | CodeTaskDetail;

export type TaskResponse = TaskSummary | TaskDetail;

export interface SelectDetails {
  type: 'select';
  expectedColumns: string[];
  actualColumns: string[];
  expectedRows: (string | null)[][] | null;
  actualRows: (string | null)[][] | null;
  ordered: boolean;
}

export interface DmlDifference {
  table: string;
  columns: string[];
  expectedRows: (string | null)[][];
  actualRows: (string | null)[][];
}

export interface DmlDetails {
  type: 'dml';
  differences: DmlDifference[];
}

export type AttemptDetails = SelectDetails | DmlDetails;

export interface AttemptCheck {
  name: string;
  visibility: 'visible' | 'hidden';
  passed: boolean;
  message: string;
  details?: AttemptDetails;
  logs?: string[];
}

export interface AttemptResponse {
  attemptId: string;
  passed: boolean;
  durationMs: number;
  checks: AttemptCheck[];
}

export interface DebugRowsResult {
  columns: string[];
  rows: (string | null)[][];
  truncated: boolean;
}

export interface DebugTableResult {
  name: string;
  columns: string[];
  rows: (string | null)[][];
  changed: boolean;
}

export interface CodeDebugTestResult {
  name: string;
  passed: boolean;
  message: string;
  logs: string[];
}

export interface DebugResponse {
  durationMs: number;
  rows: DebugRowsResult | null;
  tables: DebugTableResult[] | null;
  code?: { tests: CodeDebugTestResult[] } | null;
}
