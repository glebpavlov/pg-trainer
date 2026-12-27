# pg_trainer — SQL & JS/TS/RxJS interview-prep trainer

[Русский](README.md) | **English**

A local learning tool (not production): Node.js + TypeScript, PostgreSQL in Docker and Angular.
The application currently has two tracks:

- **SQL / PostgreSQL** — SELECT/DML tasks: Gemini generates a schema, data, prompt, reference SQL,
  hints, a detailed walkthrough and short feedback; validation and checking run SQL in PostgreSQL.
- **JS / TS / RxJS** — tasks for one exported function: Gemini generates the prompt, starter code,
  reference solution, visible and hidden tests, hints, walkthrough and feedback; checking runs code in
  an isolated Node.js runner.

There is no question bank — tasks are generated from scratch for the selected track, topic,
difficulty and language. The interface and new tasks support Russian and English (see
[Languages and localization](#languages-and-localization)).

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
  column. Gemini writes the title, prompt, table and dataset descriptions (for SQL) or the prompt,
  test names, hints, walkthrough and feedback (for code) in the selected language. Table/column names,
  the exported function name, identifiers and code stay English.
- **Tracks and topics.** `POST /api/tasks` accepts `track: "sql" | "js"` (defaults to `sql`) and
  `topic`; the topic must belong to the selected track. JS topics are `js-any`, `js-basics`,
  `js-async`, `js-ts`, `rxjs-core`, `rxjs-async`. The code language (`codeLanguage: "js" | "ts"`) is
  chosen by the model according to the topic: `js-ts` and RxJS topics require TypeScript.
- **History.** Already generated tasks are not translated and remain in the language they were
  created in (old tasks are treated as Russian after migration). If a task's language differs from
  the interface language, the task card shows an unobtrusive notice; new tasks use the current
  interface language. History is filtered by the selected track.
- **API.** The backend localizes validation messages, PostgreSQL sandbox errors, code compilation and
  execution errors, check results and generation errors according to `Accept-Language` (or the task
  language for background generation).
- **Documentation.** The Russian version is [README.md](README.md); this file is the English version.
- The generator panel selects the `SQL / PostgreSQL` track and “Any topic” by default.

## How generation and validation work

1. `POST /api/tasks` creates a task in the `queued` state with the selected `track`, `topic`,
   `difficulty` and `language` (`track` defaults to `sql`).
2. The background worker (`apps/api/src/generator/worker.ts`) picks it up and dispatches by track:
   - **SQL.** Gemini returns JSON in one request: a schema (2–4 tables), 1 visible and 2–3 hidden
     datasets, a prompt, reference SQL, 3 hints, a detailed `explanation` with theory and a
     step-by-step solution (for “I give up”), and a short `successFeedback` after a correct answer.
     The backend compiles safe DDL from the structured schema description itself (raw model DDL is
     never executed), validates every dataset in PostgreSQL and runs the reference query on all
     datasets; the result is canonicalized and stored as expected.
   - **JS / TS / RxJS.** Gemini returns JSON in one request: title, prompt, `codeLanguage`, the
     exported function name `entry`, `starterCode` skeleton, `referenceCode`, 4–6 tests (1–2 visible
     and 2–4 hidden), 3 hints, walkthrough and feedback. The backend bundles the reference and tests
     with `esbuild` (imports from `rxjs` only), runs the reference against every test in an isolated
     Node.js child runner and verifies that the starter compiles and exports `entry`. Code runs in a
     `vm` context with code generation disabled, without `process`, `require`, `fetch`, filesystem or
     network, with per-test and total timeouts (`node --permission`, empty environment). If the
     reference fails a test or the package is invalid, the model receives the validator error and
     fixes the package (up to 2 attempts). The finished task is stored in full, so attempts and hints
     make no Gemini calls.
3. `POST /api/tasks/:id/attempts` checks the learner's solution:
   - **SQL:** executed in a separate temporary schema under the `trainer_sandbox_runner` role with
     object-creation privileges revoked. The transaction is always rolled back; for SELECT tasks it
     is `READ ONLY`. The query is prepared via `PREPARE` in the extended protocol, which guarantees
     exactly one statement. The result (columns and rows) is compared, not the SQL text: any correct
     query is accepted. For DML, the final state of all tables is compared. On failure, the visible
     dataset can be inspected row by row; hidden datasets only report pass/fail and do not reveal
     their data.
   - **JS / TS / RxJS:** code is bundled and executed in the same isolated runner against all tests.
     Visible tests return their name, failure message and `console` output; hidden tests return only
     localized “Hidden test N” / “Скрытый тест N” and pass/fail, with no names, code, messages or logs.
     The attempt is stored in `attempts.code` (with `attempts.sql` set to `NULL`; migration 5 makes
     `sql` nullable and requires at least one of the two columns). Reference code and hidden tests
     stay server-side and never appear in task detail responses.
4. For debugging, `POST /api/tasks/:id/debug`:
   - **SQL:** the “Run on sample” button executes the current SQL only on the visible dataset in the
     same temporary schema and rolls back. The response shows result columns and rows (up to 200 rows,
     with a truncation flag) or the final state of all tables after DML with changed tables
     highlighted. PostgreSQL errors are returned as text; no attempt is saved and neither hidden
     datasets nor Gemini are involved. For SELECT tasks the transaction remains `READ ONLY`.
   - **JS / TS / RxJS:** the “Run sample tests” button runs the code on visible tests only, returning
     pass/fail, message and `console` output for each test; hidden tests are not run and no attempt
     is saved.
5. After checking a solution, a sound plays: a short “ta-da” on success or a sad descending motif
   on failure (Web Audio API, no external files). Failed generations are not shown in the task history.
6. Prompt, table descriptions, hints, walkthrough and feedback are rendered as Markdown
   (GitHub-flavored, including `sql`, `js` and `ts` code blocks). Model HTML is sanitized with DOMPurify
   before insertion. The walkthrough and feedback are stored with the task, so displaying them makes
   no extra Gemini calls.

For SQL, types and NULL are compared with PostgreSQL semantics: `integer`/`bigint`/`numeric` are
canonicalized into normalized numbers, `NULL` is distinct from an empty string, and row order is
considered only when the task requires sorting. For code, tests compare function behavior via
`assert` (including `deepStrictEqual`, `rejects`, `throws`); RxJS tasks also have
`collect(observable)`, which gathers emitted values until the stream completes.

## Structure

```
apps/api/          Fastify + pg backend, SQL and code generation, sandbox, LLM client, i18n
apps/api/src/code/  JS/TS/RxJS tasks: esbuild, isolated Node.js runner, tests, prompts
apps/web/          Angular 21 + CodeMirror 6 (SQL/JS/TS), UI i18n
docker/init/       PostgreSQL bootstrap script (roles and databases)
scripts/dev.mjs    start/stop Docker + API + Angular
```

Database migrations run automatically on API startup: `tasks` and `attempts` gained `track`,
`code_spec`, `reference_code`, `code` and nullable `sql` columns.

Main endpoints (errors are localized via `Accept-Language: ru | en`):

- `GET /api/health` — database, key/proxy and cooldown status; `tracks` and `topics` with localized
  labels and a `track` field;
- `GET /api/tasks?track=sql|js` — latest tasks for the selected track (or all), excluding `failed`,
  with `track` and `language` fields;
- `POST /api/tasks` — create a task `{ track?, topic, difficulty, language? }`; `track` defaults to
  `"sql"`, `topic` must belong to the track, `language` is `"ru"` or `"en"` (defaults to
  `Accept-Language`, otherwise `"ru"`);
- `GET /api/tasks/:id` — details of a ready task or its status; SQL tasks include schema, data,
  columns and hidden datasets without rows; JS/TS/RxJS tasks include `code` with language, `entry`,
  `starterCode` and visible tests only; `attempts` include `sql` and/or `code`;
- `POST /api/tasks/:id/attempts` — check SQL `{ sql }` or code `{ code }` depending on the track. On
  success the response can be shown with the task's `successFeedback`;
- `POST /api/tasks/:id/debug` — execute SQL `{ sql }` only on the visible sample (result rows or table
  state after DML), or run visible tests `{ code }`, without saving an attempt.

## Commands

```bash
npm run dev                  # everything together + Docker
npm run dev:api              # API only (start Docker yourself)
npm run dev:web              # Angular only
npm run build                # API typecheck + Angular production build
npm test                     # unit tests
npm run test:integration     # sandbox and code API integration tests (requires running Postgres)
```

Integration tests use the running Docker Postgres (`docker compose up -d --wait`).

## Limitations

- The application is single-user and local, with no authentication.
- This is not a production solution: the SQL sandbox protects against accidental/invalid SQL, and the
  code runner isolates execution with `vm` and `node --permission`, but neither is designed for
  untrusted users with network access.
- JS/TS/RxJS tasks allow imports from `rxjs` only; Node.js APIs, the DOM, network and the filesystem
  are unavailable. Standard ECMAScript built-ins, timers and `console` are available.
- Generative AI can make mistakes; the reference and data/tests are executed before a task is shown,
  but task wording and test quality should still be read critically.
- The current tracks are SQL/PostgreSQL and JS/TS/RxJS; other topics (for example Angular) can be added
  as new tracks using the same structure.
