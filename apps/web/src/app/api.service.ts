import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AttemptResponse,
  DebugResponse,
  HealthResponse,
  TaskResponse,
  TaskSummary,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  health() {
    return this.http.get<HealthResponse>('/api/health');
  }

  listTasks() {
    return this.http.get<{ tasks: TaskSummary[] }>('/api/tasks');
  }

  createTask(topic: string, difficulty: string) {
    return this.http.post<{ task: TaskSummary }>('/api/tasks', { topic, difficulty });
  }

  getTask(id: string) {
    return this.http.get<{ task: TaskResponse }>(`/api/tasks/${id}`);
  }

  submitAttempt(id: string, sql: string) {
    return this.http.post<AttemptResponse>(`/api/tasks/${id}/attempts`, { sql });
  }

  debugTask(id: string, sql: string) {
    return this.http.post<DebugResponse>(`/api/tasks/${id}/debug`, { sql });
  }
}
