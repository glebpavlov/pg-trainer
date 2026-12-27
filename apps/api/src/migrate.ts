import { appPool } from './db.js';

const MIGRATION_1 = `
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'generating', 'ready', 'failed')),
  topic text NOT NULL,
  difficulty text NOT NULL,
  title text,
  prompt text,
  statement_kind text CHECK (statement_kind IN ('select', 'dml')),
  ordered boolean,
  result_columns jsonb,
  schema_model jsonb,
  datasets jsonb,
  reference_sql text,
  hints jsonb,
  error text,
  generation_attempts integer NOT NULL DEFAULT 0,
  llm_meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz
);

CREATE INDEX tasks_status_created_idx ON tasks (status, created_at);
CREATE INDEX tasks_created_idx ON tasks (created_at DESC);

CREATE TABLE attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  sql text NOT NULL,
  passed boolean NOT NULL,
  checks jsonb NOT NULL,
  duration_ms integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX attempts_task_created_idx ON attempts (task_id, created_at DESC);

CREATE TABLE llm_state (
  id integer PRIMARY KEY,
  last_request_at timestamptz
);

INSERT INTO llm_state (id) VALUES (1);

CREATE TABLE llm_keys (
  key_hash text PRIMARY KEY,
  cooldown_until timestamptz,
  last_used_at timestamptz,
  last_error_at timestamptz,
  last_error text,
  last_status integer
);

CREATE TABLE llm_proxies (
  proxy_hash text PRIMARY KEY,
  cooldown_until timestamptz,
  last_used_at timestamptz,
  last_error_at timestamptz,
  last_error text
);
`;

const MIGRATION_2 = `
ALTER TABLE tasks ADD COLUMN explanation text;
ALTER TABLE tasks ADD COLUMN success_feedback text;
`;

const MIGRATION_3 = `
ALTER TABLE tasks
  ADD COLUMN language text NOT NULL DEFAULT 'ru'
  CHECK (language IN ('ru', 'en'));
`;

const MIGRATION_4 = `
ALTER TABLE tasks
  ADD COLUMN track text NOT NULL DEFAULT 'sql' CHECK (track IN ('sql', 'js')),
  ADD COLUMN code_spec jsonb,
  ADD COLUMN reference_code text;
CREATE INDEX tasks_track_created_idx ON tasks (track, created_at DESC);
`;

const MIGRATION_5 = `
ALTER TABLE attempts
  ADD COLUMN code text,
  ALTER COLUMN sql DROP NOT NULL;
ALTER TABLE attempts
  ADD CONSTRAINT attempts_submission_check CHECK (sql IS NOT NULL OR code IS NOT NULL);
`;

const MIGRATIONS: { version: number; sql: string }[] = [
  { version: 1, sql: MIGRATION_1 },
  { version: 2, sql: MIGRATION_2 },
  { version: 3, sql: MIGRATION_3 },
  { version: 4, sql: MIGRATION_4 },
  { version: 5, sql: MIGRATION_5 },
];

export async function runMigrations(): Promise<void> {
  await appPool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const applied = await appPool.query<{ version: number }>('SELECT version FROM schema_migrations');
  const versions = new Set(applied.rows.map((row) => row.version));

  const client = await appPool.connect();
  try {
    await client.query('BEGIN');
    for (const migration of MIGRATIONS) {
      if (!versions.has(migration.version)) {
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [
          migration.version,
        ]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  // Single-process dev worker: any generation that was in flight before a restart is retried.
  await appPool.query("UPDATE tasks SET status = 'queued', updated_at = now() WHERE status = 'generating'");
}
