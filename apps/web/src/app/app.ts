import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, type SubmissionBody } from './api.service';
import { DataGridComponent } from './data-grid.component';
import { I18nService, type Language, type TranslationKey } from './i18n.service';
import { MarkdownPipe } from './markdown.pipe';
import { SoundService } from './sound.service';
import { SqlEditorComponent } from './sql-editor.component';
import type {
  AttemptCheck,
  AttemptDetails,
  AttemptResponse,
  CodeTaskDetail,
  ColumnDef,
  DebugResponse,
  DebugTableResult,
  DmlDetails,
  HealthResponse,
  SelectDetails,
  SqlTaskDetail,
  TableDef,
  TaskDetail,
  TaskSummary,
  TrackId,
} from './models';

interface TableView {
  name: string;
  description: string;
  columns: ColumnDef[];
  columnNames: string[];
  rows: (string | null)[][];
}

const TOPIC_IDS_BY_TRACK: Record<TrackId, readonly string[]> = {
  sql: ['any', 'joins', 'aggregates', 'subqueries', 'cte', 'windows', 'dml'],
  js: ['js-any', 'js-basics', 'js-async', 'js-ts', 'rxjs-core', 'rxjs-async'],
};
const DEFAULT_TOPIC_BY_TRACK: Record<TrackId, string> = {
  sql: 'any',
  js: 'js-any',
};
const TRACK_IDS: readonly TrackId[] = ['sql', 'js'];
const DIFFICULTY_IDS = ['easy', 'medium', 'hard'] as const;

const TRACK_LABEL_KEYS: Record<TrackId, TranslationKey> = {
  sql: 'track.sql',
  js: 'track.js',
};

const TOPIC_LABEL_KEYS: Record<string, TranslationKey> = {
  any: 'topic.any',
  joins: 'topic.joins',
  aggregates: 'topic.aggregates',
  subqueries: 'topic.subqueries',
  cte: 'topic.cte',
  windows: 'topic.windows',
  dml: 'topic.dml',
  'js-any': 'topic.jsAny',
  'js-basics': 'topic.jsBasics',
  'js-async': 'topic.jsAsync',
  'js-ts': 'topic.jsTs',
  'rxjs-core': 'topic.rxjsCore',
  'rxjs-async': 'topic.rxjsAsync',
};

const DIFFICULTY_LABEL_KEYS: Record<string, TranslationKey> = {
  easy: 'difficulty.easy',
  medium: 'difficulty.medium',
  hard: 'difficulty.hard',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DatePipe, DataGridComponent, MarkdownPipe, SqlEditorComponent],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sound = inject(SoundService);
  readonly i18n = inject(I18nService);
  private loadToken = 0;

  @ViewChild(SqlEditorComponent) private sqlEditor?: SqlEditorComponent;

  readonly languages = [
    { id: 'ru' as const, label: 'RU', title: 'Русский' },
    { id: 'en' as const, label: 'EN', title: 'English' },
  ];

  readonly trackOptions = computed(() =>
    TRACK_IDS.map((id) => ({
      id,
      label: this.i18n.t(TRACK_LABEL_KEYS[id]),
    })),
  );
  readonly topicOptions = computed(() =>
    TOPIC_IDS_BY_TRACK[this.selectedTrack()].map((id) => ({
      id,
      label: this.i18n.t(TOPIC_LABEL_KEYS[id]!),
    })),
  );
  readonly difficultyOptions = computed(() =>
    DIFFICULTY_IDS.map((id) => ({ id, label: this.i18n.t(DIFFICULTY_LABEL_KEYS[id]!) })),
  );

  readonly health = signal<HealthResponse | null>(null);
  readonly healthFailed = signal(false);
  readonly tasks = signal<TaskSummary[]>([]);
  readonly currentTask = signal<TaskSummary | null>(null);
  readonly taskDetail = signal<TaskDetail | null>(null);
  readonly loadingTask = signal(false);
  readonly creating = signal(false);
  readonly submitting = signal(false);
  readonly debugging = signal(false);
  readonly globalError = signal<string | null>(null);
  readonly attemptError = signal<string | null>(null);
  readonly result = signal<AttemptResponse | null>(null);
  readonly debugResult = signal<DebugResponse | null>(null);
  readonly debugError = signal<string | null>(null);
  readonly editorDoc = signal('');
  readonly selectedTrack = signal<TrackId>('sql');
  readonly selectedTopic = signal<string>(DEFAULT_TOPIC_BY_TRACK.sql);
  readonly selectedDifficulty = signal<string>('easy');
  readonly hintsShown = signal(0);
  readonly explanationShown = signal(false);
  readonly activeTable = signal<string | null>(null);

  readonly sqlTask = computed<SqlTaskDetail | null>(() => {
    const task = this.taskDetail();
    return task?.track === 'sql' ? task : null;
  });

  readonly codeTask = computed<CodeTaskDetail | null>(() => {
    const task = this.taskDetail();
    return task?.track === 'js' ? task : null;
  });

  readonly isCodeTask = computed(() => this.codeTask() !== null);

  readonly editorLanguage = computed<'sql' | 'js' | 'ts'>(
    () => this.codeTask()?.code.language ?? 'sql',
  );

  readonly llmBadge = computed(() => {
    const health = this.health();
    if (!health) {
      return this.healthFailed()
        ? { text: this.i18n.t('llm.apiUnavailable'), tone: 'danger' as const }
        : { text: this.i18n.t('llm.checking'), tone: 'muted' as const };
    }
    const llm = health.llm;
    if (!llm?.configured) {
      return { text: this.i18n.t('llm.notConfigured'), tone: 'danger' as const };
    }
    if (llm.proxyCount > 0 && llm.availableProxies === 0) {
      return {
        text: this.i18n.t('llm.proxiesPaused', { time: this.timeLabel(llm.nextProxyAt) }),
        tone: 'warn' as const,
      };
    }
    if (llm.availableKeys === 0) {
      return {
        text: this.i18n.t('llm.keysPaused', { time: this.timeLabel(llm.nextKeyAt) }),
        tone: 'warn' as const,
      };
    }
    return {
      text: this.i18n.t('llm.ready', {
        available: llm.availableKeys,
        total: llm.keyCount,
      }),
      tone: 'ok' as const,
    };
  });

  readonly canGenerate = computed(() => {
    if (this.creating() || this.loadingTask()) return false;
    const status = this.currentTask()?.status;
    return status !== 'queued' && status !== 'generating';
  });

  readonly activeTableView = computed<TableView | null>(() => {
    const task = this.sqlTask();
    if (!task) return null;
    const table =
      task.schema.tables.find((item) => item.name === this.activeTable()) ?? task.schema.tables[0];
    if (!table) return null;
    return {
      name: table.name,
      description: table.description,
      columns: table.columns,
      columnNames: table.columns.map((column) => column.name),
      rows: task.visibleDataset.rows
        .filter((row) => row.table === table.name)
        .map((row) => row.values),
    };
  });

  readonly visibleAttempts = computed(() => {
    const task = this.taskDetail();
    if (!task) return [];
    return task.attempts.slice(0, 6);
  });

  ngOnInit(): void {
    void this.initialize();
  }

  setLanguage(language: Language): void {
    if (this.i18n.language() === language) return;
    this.i18n.setLanguage(language);
    void this.refreshHealth();
  }

  languageName(language: Language): string {
    return this.i18n.languageName(language);
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const payload = error.error as { error?: unknown } | null;
      if (payload && typeof payload.error === 'string') return payload.error;
      if (error.status === 0) return this.i18n.t('error.noConnection');
      return this.i18n.t('error.requestStatus', { status: error.status });
    }
    if (error instanceof Error) return error.message;
    return this.i18n.t('error.unknown');
  }

  private async initialize(): Promise<void> {
    await Promise.all([this.refreshHealth(), this.refreshTasks()]);
    const tasks = this.tasks();
    const candidate =
      tasks.find((task) => task.status === 'ready') ??
      tasks.find((task) => task.status === 'queued' || task.status === 'generating') ??
      tasks[0];
    if (candidate) void this.openTask(candidate.id);
  }

  private resetTaskView(): void {
    this.loadToken += 1;
    this.currentTask.set(null);
    this.taskDetail.set(null);
    this.loadingTask.set(false);
    this.result.set(null);
    this.attemptError.set(null);
    this.debugResult.set(null);
    this.debugError.set(null);
    this.globalError.set(null);
    this.hintsShown.set(0);
    this.explanationShown.set(false);
    this.activeTable.set(null);
    this.editorDoc.set('');
  }

  selectTrack(track: TrackId): void {
    if (this.selectedTrack() === track || this.creating()) return;
    this.selectedTrack.set(track);
    this.selectedTopic.set(DEFAULT_TOPIC_BY_TRACK[track]);
    this.resetTaskView();
    void this.refreshTasks();
  }

  async refreshHealth(): Promise<void> {
    try {
      const health = await firstValueFrom(this.api.health());
      this.health.set(health);
      this.healthFailed.set(false);
    } catch {
      this.healthFailed.set(true);
    }
  }

  async refreshTasks(): Promise<void> {
    const track = this.selectedTrack();
    try {
      const response = await firstValueFrom(this.api.listTasks(track));
      if (this.selectedTrack() !== track) return;
      this.tasks.set(response.tasks);
    } catch {
      // The current screen already shows the task; keep the history as-is.
    }
  }

  async generate(): Promise<void> {
    if (!this.canGenerate()) return;
    this.creating.set(true);
    this.globalError.set(null);
    try {
      const response = await firstValueFrom(
        this.api.createTask(
          this.selectedTrack(),
          this.selectedTopic(),
          this.selectedDifficulty(),
          this.i18n.language(),
        ),
      );
      this.currentTask.set(response.task);
      void this.openTask(response.task.id);
      await this.refreshTasks();
    } catch (error) {
      this.globalError.set(this.errorMessage(error));
    } finally {
      this.creating.set(false);
    }
  }

  selectFromHistory(task: TaskSummary): void {
    if (this.currentTask()?.id === task.id && this.taskDetail()) return;
    void this.openTask(task.id);
  }

  async openTask(id: string): Promise<void> {
    const token = ++this.loadToken;
    const known = this.tasks().find((task) => task.id === id);
    if (known) this.currentTask.set(known);

    this.taskDetail.set(null);
    this.result.set(null);
    this.attemptError.set(null);
    this.debugResult.set(null);
    this.debugError.set(null);
    this.globalError.set(null);
    this.hintsShown.set(0);
    this.explanationShown.set(false);
    this.activeTable.set(null);
    this.loadingTask.set(true);

    while (token === this.loadToken) {
      try {
        const response = await firstValueFrom(this.api.getTask(id));
        if (token !== this.loadToken) return;
        const task = response.task;
        this.currentTask.set(task);

        if (task.status === 'ready' && 'prompt' in task) {
          this.taskDetail.set(task);
          this.activeTable.set(
            task.track === 'sql' ? (task.schema.tables[0]?.name ?? null) : null,
          );
          this.applyEditorDoc(task);
          this.loadingTask.set(false);
          await Promise.all([this.refreshTasks(), this.refreshHealth()]);
          return;
        }

        if (task.status === 'failed') {
          this.loadingTask.set(false);
          await Promise.all([this.refreshTasks(), this.refreshHealth()]);
          return;
        }

        await sleep(1300);
      } catch (error) {
        if (token !== this.loadToken) return;
        this.loadingTask.set(false);
        this.globalError.set(this.errorMessage(error));
        return;
      }
    }
  }

  private applyEditorDoc(task: TaskDetail): void {
    const latest = task.attempts[0];
    if (task.track === 'js') {
      if (latest && !latest.passed && latest.code) {
        this.editorDoc.set(latest.code);
      } else {
        this.editorDoc.set(task.code.starterCode);
      }
      return;
    }
    if (latest && !latest.passed && latest.sql) {
      this.editorDoc.set(latest.sql);
    } else {
      this.editorDoc.set(
        `-- ${task.title}\n-- ${this.i18n.t('editor.placeholderComment')}\n\n`,
      );
    }
  }

  clearEditor(): void {
    this.sqlEditor?.setValue('');
  }

  private currentSource(): string {
    return this.sqlEditor?.getValue() ?? this.editorDoc();
  }

  private submissionBody(task: TaskDetail, source: string): SubmissionBody {
    return task.track === 'js' ? { code: source } : { sql: source };
  }

  private emptySourceMessage(task: TaskDetail): string {
    return this.i18n.t(task.track === 'js' ? 'error.enterCode' : 'error.enterSql');
  }

  async submit(): Promise<void> {
    const task = this.taskDetail();
    if (!task || this.submitting() || this.debugging()) return;
    const source = this.currentSource();
    if (!source.trim()) {
      this.attemptError.set(this.emptySourceMessage(task));
      return;
    }

    this.sound.unlock();
    this.submitting.set(true);
    this.attemptError.set(null);
    this.result.set(null);
    this.debugResult.set(null);
    this.debugError.set(null);
    try {
      const response = await firstValueFrom(
        this.api.submitAttempt(task.id, this.submissionBody(task, source)),
      );
      if (this.taskDetail()?.id !== task.id) return;
      this.result.set(response);
      if (response.passed) this.sound.playSuccess();
      else this.sound.playFailure();
      try {
        const refreshed = await firstValueFrom(this.api.getTask(task.id));
        if (refreshed.task.status === 'ready' && 'prompt' in refreshed.task) {
          if (this.taskDetail()?.id === task.id) this.taskDetail.set(refreshed.task);
        }
      } catch {
        // The attempt result is already on screen; history can refresh later.
      }
      await Promise.all([this.refreshTasks(), this.refreshHealth()]);
    } catch (error) {
      this.attemptError.set(this.errorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }

  async debug(): Promise<void> {
    const task = this.taskDetail();
    if (!task || this.debugging() || this.submitting()) return;
    const source = this.currentSource();
    if (!source.trim()) {
      this.debugResult.set(null);
      this.debugError.set(this.emptySourceMessage(task));
      return;
    }

    this.debugging.set(true);
    this.debugError.set(null);
    this.debugResult.set(null);
    this.attemptError.set(null);
    this.result.set(null);
    try {
      const response = await firstValueFrom(
        this.api.debugTask(task.id, this.submissionBody(task, source)),
      );
      if (this.taskDetail()?.id !== task.id) return;
      this.debugResult.set(response);
    } catch (error) {
      if (this.taskDetail()?.id !== task.id) return;
      this.debugError.set(this.errorMessage(error));
    } finally {
      this.debugging.set(false);
    }
  }

  retryCurrent(): void {
    const task = this.currentTask();
    if (!task || !this.canGenerate()) return;
    this.selectedTrack.set(task.track);
    this.selectedTopic.set(task.topic);
    this.selectedDifficulty.set(task.difficulty);
    void this.generate();
  }

  selectDetails(details: AttemptDetails | undefined): SelectDetails | null {
    return details?.type === 'select' ? details : null;
  }

  dmlDetails(details: AttemptDetails | undefined): DmlDetails | null {
    return details?.type === 'dml' ? details : null;
  }

  hasChangedTables(tables: DebugTableResult[]): boolean {
    return tables.some((table) => table.changed);
  }

  showNextHint(): void {
    const task = this.taskDetail();
    if (!task) return;
    this.hintsShown.update((count) => Math.min(count + 1, task.hints.length));
  }

  giveUp(): void {
    this.explanationShown.set(true);
  }

  hideExplanation(): void {
    this.explanationShown.set(false);
  }

  trackLabel(id: TrackId): string {
    return this.i18n.t(TRACK_LABEL_KEYS[id] ?? 'track.sql');
  }

  topicLabel(id: string): string {
    const key = TOPIC_LABEL_KEYS[id];
    if (key) return this.i18n.t(key);
    return this.health()?.topics.find((topic) => topic.id === id)?.label ?? id;
  }

  difficultyLabel(id: string): string {
    const key = DIFFICULTY_LABEL_KEYS[id];
    return key ? this.i18n.t(key) : id;
  }

  countPassed(checks: AttemptCheck[]): number {
    return checks.filter((check) => check.passed).length;
  }

  formatDuration(ms: number): string {
    return ms < 1000
      ? this.i18n.t('duration.ms', { value: ms })
      : this.i18n.t('duration.s', { value: (ms / 1000).toFixed(1) });
  }

  timeLabel(value: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(this.i18n.locale(), {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  trackCheck(_: number, check: AttemptCheck): string {
    return `${check.visibility}-${check.name}`;
  }

  trackTable(_: number, table: TableDef): string {
    return table.name;
  }
}
