# pg_trainer — SQL interview-prep trainer

[Русский](README.md) | **English**

A local learning tool (not production): Node.js + TypeScript, PostgreSQL in Docker and Angular.
Every task is generated from scratch by Gemini in one request: schema, data, prompt, reference query,
hints, a detailed walkthrough for the “I give up” button, and a short note after a correct solution.
There is no question bank — tasks are created dynamically and validated by executing SQL in PostgreSQL.
The interface and new tasks support Russian and English (see [Languages and localization](#languages-and-localization)).

## Quick start

Requires Node.js 22+, npm and Docker with Compose.

```bash
npm install
cp .env.example .env   # if .env does not exist yet; then add your Gemini keys and proxies
npm run dev
```

`npm run dev` does everything:

1. starts PostgreSQL 17 in Docker (`docker compose up -d --wait`);
2. starts the backend on `http://127.0.0.1:3000` and Angular on `http://127.0.0.1:4200`;
3. on `Ctrl+C` (or if one process crashes), stops the processes and runs `docker compose down`.

Open **http://127.0.0.1:4200**.

PostgreSQL and its volume persist between runs, so task history is preserved.
To reset the database completely: `docker compose down -v`.

## `.env` configuration

The root `.env` file is ignored by git and must never be committed.

| Variable | Purpose |
| --- | --- |
| `API_PORT` | Backend port (default `3000`) |
| `APP_DATABASE_URL` | Backend connection to the application database |
| `SANDBOX_ADMIN_DATABASE_URL` | Owner of sandbox schemas |
| `SANDBOX_RUNNER_DATABASE_URL` | Restricted role that executes learner SQL |
| `GEMINI_API_KEYS` | One or more Gemini API keys, comma-separated |
| `GEMINI_PROXIES` | Comma-separated SOCKS5 proxies (optional) |
| `GEMINI_MODEL` | Gemini model (default `gemini-3.5-flash-lite`) |
| `GEMINI_COOLDOWN_MS` | Mandatory pause after every Gemini request (default `6500`) |

### Key and proxy rotation

`apps/api/src/llm/geminiClient.ts`:

- serializes Gemini requests and waits for the global cooldown to finish before each one;
- stores key/proxy state and the last request time in PostgreSQL, so cooldowns and limits survive
  application restarts;
- on `429`, puts the key on cooldown (using `retryDelay` from the response or 60+ seconds) and tries the next one;
- on `401/403` / an invalid key, excludes it for 24 hours;
- on a network error through a proxy, temporarily excludes that proxy and tries another key/proxy;
- on `5xx`, temporarily excludes the key;
- keys and proxy URLs are never stored in the database: only SHA-256 hashes and error texts are kept.

## Languages and localization

- **Interface.** The `RU` / `EN` buttons in the header switch all labels, UI hints, error messages
  and date formatting. The choice is saved in `localStorage`; on first launch the language is
  detected from the browser (Russian or English, otherwise Russian).
- **Tasks.** `POST /api/tasks` accepts `language: "ru" | "en"` (if omitted, the language is taken
  from the `Accept-Language` header, otherwise `ru`). The language is stored in the `tasks.language`
  column. Gemini writes the title, prompt, table and dataset descriptions, hints, walkthrough and
  short feedback in the selected language; table/column names and SQL stay English.
- **History.** Already generated tasks are not translated and remain in the language they were
  created in (old tasks are treated as Russian after migration). If a task's language differs from
  the interface language, the task card shows an unobtrusive notice; new tasks use the current
  interface language.
- **API.** The backend localizes validation messages, PostgreSQL sandbox errors, check results and
  generation errors according to `Accept-Language` (or the task language for background generation).
- **Documentation.** The Russian version is [README.md](README.md); this file is the English version.
- The generator panel selects “Any topic” by default.

## How generation and validation work

1. `POST /api/tasks` creates a task in the `queued` state with the selected language.
2. The background worker (`apps/api/src/generator/worker.ts`) picks it up and asks Gemini in one request to return JSON:
   a schema (2–4 tables), 1 visible and 2–3 hidden datasets, a prompt, reference SQL, 3 hints,
   a detailed `explanation` with theory and a step-by-step solution (for “I give up”), and a short
   `successFeedback` after a correct answer (what was done right and which typical pattern it is).
3. The backend compiles safe DDL from the structured schema description itself (raw model DDL is
   never executed) and validates every dataset in PostgreSQL.
4. The reference query runs on every dataset; the result is canonicalized and saved as expected.
   If the reference or data fails validation, the model receives the error text and fixes the
   package (up to 2 attempts). The finished task is saved in full, so attempts and hints do not call Gemini.
5. `POST /api/tasks/:id/attempts` executes learner SQL in a separate temporary schema under the
   `trainer_sandbox_runner` role with object-creation privileges revoked. The transaction is always
   rolled back; for SELECT tasks it is `READ ONLY`. The query is prepared via `PREPARE` in the
   extended protocol, which guarantees exactly one statement. The result (columns and rows) is
   compared, not the SQL text: any correct query is accepted. For DML, the final state of all tables is compared.
6. On failure, the visible dataset can be inspected row by row; hidden datasets only report
   pass/fail and do not reveal their data.
7. For debugging, `POST /api/tasks/:id/debug` (the “Run on sample” button in the editor) executes
   the current SQL only on the visible dataset in the same temporary schema and rolls back.
   The response shows result columns and rows (up to 200 rows, with a truncation flag) or the final
   state of all tables after DML with changed tables highlighted. PostgreSQL errors are returned as
   text; no attempt is saved and neither hidden datasets nor Gemini are involved. For SELECT tasks
   the transaction remains `READ ONLY`.
8. After checking a solution, a sound plays: a short “ta-da” on success or a sad descending motif
   on failure (Web Audio API, no external files). Failed generations are not shown in the task history.
9. Prompt, table descriptions, hints, walkthrough and feedback are rendered as Markdown
   (GitHub-flavored, including ```sql blocks). Model HTML is sanitized with DOMPurify before insertion.
   The walkthrough and feedback are stored with the task, so displaying them makes no extra Gemini calls.

Types and NULL are compared with PostgreSQL semantics: `integer`/`bigint`/`numeric` are canonicalized
into normalized numbers, `NULL` is distinct from an empty string, and row order is considered only
when the task requires sorting.

## Structure

```
apps/api/          Fastify + pg backend, generation, sandbox, LLM client, i18n
apps/web/          Angular 21 + CodeMirror 6, UI i18n
docker/init/       PostgreSQL bootstrap script (roles and databases)
scripts/dev.mjs    start/stop Docker + API + Angular
```

Main endpoints (errors are localized via `Accept-Language: ru | en`):

- `GET /api/health` — database, key/proxy and cooldown status; topics with localized labels;
- `GET /api/tasks` — latest tasks (excluding `failed`), with a `language` field;
- `POST /api/tasks` — create a task `{ topic, difficulty, language? }`; `language` is `"ru"` or
  `"en"`, defaults to `Accept-Language`, otherwise `"ru"`;
- `GET /api/tasks/:id` — details of a ready task or its status;
- `POST /api/tasks/:id/attempts` — check SQL `{ sql }`. On success the response can be shown with
  the task's `successFeedback`.
- `POST /api/tasks/:id/debug` — execute SQL `{ sql }` only on the visible sample for debugging:
  return result rows or table state after DML without saving an attempt.

## Commands

```bash
npm run dev                  # everything together + Docker
npm run dev:api              # API only (start Docker yourself)
npm run dev:web              # Angular only
npm run build                # API typecheck + Angular production build
npm test                     # unit tests
npm run test:integration     # sandbox integration tests (requires running Postgres)
```

Integration tests use the running Docker Postgres (`docker compose up -d --wait`).

## Limitations

- The application is single-user and local, with no authentication.
- This is not a production solution: the sandbox protects against accidental/invalid SQL, but is
  not designed for untrusted users with network access.
- Generative AI can make mistakes; the reference query and data are executed in PostgreSQL before
  a task is shown, but task wording should still be read critically.
