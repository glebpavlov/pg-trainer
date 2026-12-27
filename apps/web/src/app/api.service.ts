import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { I18nService } from './i18n.service';
import type {
  AttemptResponse,
  DebugResponse,
  HealthResponse,
  Language,
  TaskResponse,
  TaskSummary,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(I18nService);

  private headers(): { headers: HttpHeaders } {
    return {
      headers: new HttpHeaders({ 'Accept-Language': this.i18n.language() }),
    };
  }

  health() {
    return this.http.get<HealthResponse>('/api/health', this.headers());
  }

  listTasks() {
    return this.http.get<{ tasks: TaskSummary[] }>('/api/tasks', this.headers());
  }

  createTask(topic: string, difficulty: string, language: Language) {
    return this.http.post<{ task: TaskSummary }>(
      '/api/tasks',
      { topic, difficulty, language },
      this.headers(),
    );
  }

  getTask(id: string) {
    return this.http.get<{ task: TaskResponse }>(`/api/tasks/${id}`, this.headers());
  }

  submitAttempt(id: string, sql: string) {
    return this.http.post<AttemptResponse>(
      `/api/tasks/${id}/attempts`,
      { sql },
      this.headers(),
    );
  }

  debugTask(id: string, sql: string) {
    return this.http.post<DebugResponse>(
      `/api/tasks/${id}/debug`,
      { sql },
      this.headers(),
    );
  }
}
