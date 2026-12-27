import crypto from 'node:crypto';
import https from 'node:https';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { appPool } from '../db.js';
import { DEFAULT_LANGUAGE, t, type Language } from '../i18n.js';

export class LlmUnavailableError extends Error {
  constructor(
    message: string,
    public readonly retryAt: Date | null = null,
  ) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

export class LlmFatalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmFatalError';
  }
}

export class LlmOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmOutputError';
  }
}

export interface GeminiConfig {
  keys: string[];
  proxies: string[];
  model: string;
  cooldownMs: number;
  requestTimeoutMs: number;
  proxyFailureCooldownMs: number;
  defaultKeyQuotaCooldownMs: number;
}

export interface GeminiRequest {
  systemPrompt: string;
  userPrompt: string;
  responseSchema: object;
  maxOutputTokens?: number;
  temperature?: number;
  language?: Language;
}

export interface GeminiResult {
  text: string;
  meta: {
    model: string;
    attempts: number;
    durationMs: number;
    finishReason: string | null;
    usage: unknown;
  };
}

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

interface HttpResponse {
  status: number;
  body: string;
}

interface KeyEntry {
  index: number;
  hash: string;
  value: string;
}

interface ProxyEntry {
  index: number;
  hash: string;
  value: string;
}

interface KeyState {
  cooldownUntil: Date | null;
  lastUsedAt: Date | null;
}

interface ProxyState {
  cooldownUntil: Date | null;
  lastUsedAt: Date | null;
}

interface ApiErrorInfo {
  message: string;
  status: number | null;
  retryDelayMs: number | null;
  invalidKey: boolean;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function hashSecret(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);
}

function parseRetryDelayMs(body: string): number | null {
  const patterns = [
    /"retryDelay"\s*:\s*"([^"]+)"/i,
    /retry in\s+([\d.]+)\s*s/i,
  ];
  for (const pattern of patterns) {
    const match = body.match(pattern);
    if (!match) continue;
    const seconds = Number.parseFloat(match[1]!.replace(/s$/i, ''));
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds * 1000);
  }
  return null;
}

function parseApiError(status: number, body: string): ApiErrorInfo {
  let message = '';
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: string; status?: string; details?: { reason?: string }[] };
    };
    message = parsed.error?.message ?? '';
  } catch {
    message = body.slice(0, 500);
  }
  message = message.replace(/\s+/g, ' ').trim().slice(0, 500) || `HTTP ${status}`;
  const invalidKey =
    /api key not valid|api_key_invalid|api key expired|invalid api key/i.test(body) ||
    /API_KEY_INVALID/i.test(message);
  return {
    message,
    status,
    retryDelayMs: parseRetryDelayMs(body),
    invalidKey,
  };
}

function postJson(
  url: string,
  apiKey: string,
  payload: unknown,
  proxyUrl: string | null,
  timeoutMs: number,
): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    const target = new URL(url);
    const data = Buffer.from(JSON.stringify(payload), 'utf8');
    const agent = proxyUrl ? new SocksProxyAgent(proxyUrl) : undefined;
    const request = https.request(
      {
        protocol: 'https:',
        hostname: target.hostname,
        port: 443,
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        agent,
        headers: {
          'content-type': 'application/json',
          'content-length': data.byteLength,
          'x-goog-api-key': apiKey,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', reject);
      },
    );

    const timer = setTimeout(() => {
      request.destroy(new Error('GEMINI_REQUEST_TIMEOUT'));
    }, timeoutMs);
    request.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    request.on('close', () => clearTimeout(timer));
    request.end(data);
  });
}

export class GeminiClient {
  private readonly keyEntries: KeyEntry[];
  private readonly proxyEntries: ProxyEntry[];
  private rowsReady = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly config: GeminiConfig) {
    this.keyEntries = config.keys.map((value, index) => ({
      index,
      value,
      hash: hashSecret(`key:${value}`),
    }));
    this.proxyEntries = config.proxies.map((value, index) => ({
      index,
      value,
      hash: hashSecret(`proxy:${value}`),
    }));
  }

  private sanitize(text: string): string {
    let result = text;
    for (const entry of [...this.keyEntries, ...this.proxyEntries]) {
      if (entry.value) result = result.split(entry.value).join('[redacted]');
    }
    return result.replace(/socks5:\/\/[^@\s]+@/gi, 'socks5://***@');
  }

  private locked<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async ensureRows(): Promise<void> {
    if (this.rowsReady) return;
    for (const key of this.keyEntries) {
      await appPool.query('INSERT INTO llm_keys (key_hash) VALUES ($1) ON CONFLICT DO NOTHING', [
        key.hash,
      ]);
    }
    for (const proxy of this.proxyEntries) {
      await appPool.query(
        'INSERT INTO llm_proxies (proxy_hash) VALUES ($1) ON CONFLICT DO NOTHING',
        [proxy.hash],
      );
    }
    this.rowsReady = true;
  }

  private async loadKeyStates(): Promise<Map<string, KeyState>> {
    if (this.keyEntries.length === 0) return new Map();
    const result = await appPool.query<{
      key_hash: string;
      cooldown_until: Date | null;
      last_used_at: Date | null;
    }>(
      'SELECT key_hash, cooldown_until, last_used_at FROM llm_keys WHERE key_hash = ANY($1::text[])',
      [this.keyEntries.map((entry) => entry.hash)],
    );
    return new Map(
      result.rows.map((row) => [
        row.key_hash,
        { cooldownUntil: row.cooldown_until, lastUsedAt: row.last_used_at },
      ]),
    );
  }

  private async loadProxyStates(): Promise<Map<string, ProxyState>> {
    if (this.proxyEntries.length === 0) return new Map();
    const result = await appPool.query<{
      proxy_hash: string;
      cooldown_until: Date | null;
      last_used_at: Date | null;
    }>(
      'SELECT proxy_hash, cooldown_until, last_used_at FROM llm_proxies WHERE proxy_hash = ANY($1::text[])',
      [this.proxyEntries.map((entry) => entry.hash)],
    );
    return new Map(
      result.rows.map((row) => [
        row.proxy_hash,
        { cooldownUntil: row.cooldown_until, lastUsedAt: row.last_used_at },
      ]),
    );
  }

  private isCooling(cooldownUntil: Date | null, now: number): boolean {
    return cooldownUntil !== null && cooldownUntil.getTime() > now;
  }

  private minCooldown(
    states: { cooldownUntil: Date | null }[] | ({ cooldownUntil: Date | null } | undefined)[],
  ): Date | null {
    const times = states
      .map((state) => state?.cooldownUntil?.getTime() ?? null)
      .filter((time): time is number => time !== null)
      .sort((a, b) => a - b);
    return times.length > 0 ? new Date(times[0]!) : null;
  }

  private async waitForGlobalCooldown(): Promise<void> {
    const result = await appPool.query<{ wait_ms: number }>(
      `SELECT GREATEST(
         0,
         CEIL(EXTRACT(EPOCH FROM (last_request_at + ($1 * INTERVAL '1 millisecond') - now())) * 1000)
       )::int AS wait_ms
       FROM llm_state WHERE id = 1`,
      [this.config.cooldownMs],
    );
    const waitMs = result.rows[0]?.wait_ms ?? 0;
    if (waitMs > 0) {
      console.log(`[llm] global cooldown: waiting ${(waitMs / 1000).toFixed(1)}s`);
      await sleep(waitMs + 50);
    }
  }

  private async markRequestFinished(): Promise<void> {
    await appPool.query('UPDATE llm_state SET last_request_at = now() WHERE id = 1');
  }

  private async markKeySuccess(hash: string): Promise<void> {
    await appPool.query(
      `UPDATE llm_keys
       SET cooldown_until = NULL, last_used_at = now(), last_error = NULL, last_status = 200, last_error_at = NULL
       WHERE key_hash = $1`,
      [hash],
    );
  }

  private async markKeyFailure(
    hash: string,
    input: { cooldownMs: number | null; error: string; status: number | null },
  ): Promise<void> {
    await appPool.query(
      `UPDATE llm_keys
       SET cooldown_until = CASE WHEN $2::bigint IS NULL THEN cooldown_until
                                  ELSE GREATEST(COALESCE(cooldown_until, now()), now() + ($2 * INTERVAL '1 millisecond')) END,
           last_used_at = now(),
           last_error_at = now(),
           last_error = $3,
           last_status = $4
       WHERE key_hash = $1`,
      [hash, input.cooldownMs, this.sanitize(input.error).slice(0, 300), input.status],
    );
  }

  private async markProxySuccess(hash: string): Promise<void> {
    await appPool.query(
      `UPDATE llm_proxies
       SET cooldown_until = NULL, last_used_at = now(), last_error = NULL, last_error_at = NULL
       WHERE proxy_hash = $1`,
      [hash],
    );
  }

  private async markProxyFailure(hash: string, cooldownMs: number, error: string): Promise<void> {
    await appPool.query(
      `UPDATE llm_proxies
       SET cooldown_until = GREATEST(COALESCE(cooldown_until, now()), now() + ($2 * INTERVAL '1 millisecond')),
           last_used_at = now(),
           last_error_at = now(),
           last_error = $3
       WHERE proxy_hash = $1`,
      [hash, cooldownMs, this.sanitize(error).slice(0, 300)],
    );
  }

  private async touchProxy(hash: string): Promise<void> {
    await appPool.query('UPDATE llm_proxies SET last_used_at = now() WHERE proxy_hash = $1', [hash]);
  }

  generate(request: GeminiRequest): Promise<GeminiResult> {
    return this.locked(() => this.generateSerial(request));
  }

  private async generateSerial(request: GeminiRequest): Promise<GeminiResult> {
    const language = request.language ?? DEFAULT_LANGUAGE;
    if (this.keyEntries.length === 0) {
      throw new LlmUnavailableError(t(language, 'llm.noKeys'));
    }

    await this.ensureRows();

    const startedAt = Date.now();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.config.model,
    )}:generateContent`;
    const payload = {
      systemInstruction: { parts: [{ text: request.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: request.userPrompt }] }],
      generationConfig: {
        temperature: request.temperature ?? 0.95,
        maxOutputTokens: request.maxOutputTokens ?? 16384,
        responseMimeType: 'application/json',
        responseSchema: request.responseSchema,
      },
    };

    const maxAttempts = Math.min(
      5,
      this.keyEntries.length + Math.max(1, this.proxyEntries.length),
    );
    let lastProblem = t(language, 'llm.noAttempts');

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const now = Date.now();
      const [keyStates, proxyStates] = await Promise.all([
        this.loadKeyStates(),
        this.loadProxyStates(),
      ]);

      const availableKeys = this.keyEntries
        .filter((entry) => !this.isCooling(keyStates.get(entry.hash)?.cooldownUntil ?? null, now))
        .sort((a, b) => {
          const aTime = keyStates.get(a.hash)?.lastUsedAt?.getTime() ?? 0;
          const bTime = keyStates.get(b.hash)?.lastUsedAt?.getTime() ?? 0;
          return aTime - bTime || a.index - b.index;
        });

      if (availableKeys.length === 0) {
        const retryAt =
          this.minCooldown(
            this.keyEntries.map((entry) => ({
              cooldownUntil: keyStates.get(entry.hash)?.cooldownUntil ?? null,
            })),
          ) ?? new Date(now + this.config.defaultKeyQuotaCooldownMs);
        throw new LlmUnavailableError(
          t(language, 'llm.keysPaused', {
            time: retryAt.toLocaleTimeString(language === 'ru' ? 'ru-RU' : 'en-US'),
          }),
          retryAt,
        );
      }

      let availableProxies: ProxyEntry[] = [];
      if (this.proxyEntries.length > 0) {
        availableProxies = this.proxyEntries
          .filter(
            (entry) => !this.isCooling(proxyStates.get(entry.hash)?.cooldownUntil ?? null, now),
          )
          .sort((a, b) => {
            const aTime = proxyStates.get(a.hash)?.lastUsedAt?.getTime() ?? 0;
            const bTime = proxyStates.get(b.hash)?.lastUsedAt?.getTime() ?? 0;
            return aTime - bTime || a.index - b.index;
          });
        if (availableProxies.length === 0) {
          const retryAt = this.minCooldown(
            this.proxyEntries.map((entry) => ({
              cooldownUntil: proxyStates.get(entry.hash)?.cooldownUntil ?? null,
            })),
          );
          throw new LlmUnavailableError(t(language, 'llm.proxiesPaused'), retryAt);
        }
      }

      const key = availableKeys[0]!;
      const proxy = availableProxies[0] ?? null;
      const proxyLabel = proxy ? `proxy#${proxy.index + 1}` : 'direct';
      const keyLabel = `key#${key.index + 1}`;

      await this.waitForGlobalCooldown();

      let response: HttpResponse | null = null;
      let networkError: Error | null = null;
      const requestStarted = Date.now();

      try {
        response = await postJson(
          url,
          key.value,
          payload,
          proxy?.value ?? null,
          this.config.requestTimeoutMs,
        );
      } catch (error) {
        networkError = error instanceof Error ? error : new Error(String(error));
      } finally {
        await this.markRequestFinished();
      }

      if (networkError) {
        const duration = Date.now() - requestStarted;
        const networkMessage = this.sanitize(networkError.message);
        console.warn(
          `[llm] ${keyLabel} via ${proxyLabel}: network error after ${duration}ms (${networkMessage})`,
        );
        lastProblem = t(language, 'llm.networkError', { proxy: proxyLabel });
        if (proxy) {
          await this.markProxyFailure(
            proxy.hash,
            this.config.proxyFailureCooldownMs,
            networkMessage,
          );
        }
        if (attempt < maxAttempts) continue;
        break;
      }

      const http = response!;
      const duration = Date.now() - requestStarted;

      if (http.status >= 200 && http.status < 300) {
        await this.markKeySuccess(key.hash);
        if (proxy) await this.markProxySuccess(proxy.hash);

        let parsed: {
          candidates?: {
            content?: { parts?: { text?: string }[] };
            finishReason?: string;
          }[];
          promptFeedback?: { blockReason?: string };
          usageMetadata?: unknown;
        };
        try {
          parsed = JSON.parse(http.body);
        } catch {
          throw new LlmOutputError(t(language, 'llm.invalidJson'));
        }

        const candidate = parsed.candidates?.[0];
        const finishReason = candidate?.finishReason ?? null;
        const text = (candidate?.content?.parts ?? [])
          .map((part) => part.text ?? '')
          .join('')
          .trim();

        if (parsed.promptFeedback?.blockReason) {
          throw new LlmOutputError(
            t(language, 'llm.blocked', { reason: parsed.promptFeedback.blockReason }),
          );
        }
        if (!text) {
          throw new LlmOutputError(t(language, 'llm.empty'));
        }
        if (finishReason === 'MAX_TOKENS') {
          throw new LlmOutputError(t(language, 'llm.truncated'));
        }

        console.log(
          `[llm] ${keyLabel} via ${proxyLabel}: 200 in ${duration}ms, ${text.length} chars`,
        );
        return {
          text,
          meta: {
            model: this.config.model,
            attempts: attempt,
            durationMs: Date.now() - startedAt,
            finishReason,
            usage: parsed.usageMetadata ?? null,
          },
        };
      }

      const info = parseApiError(http.status, http.body);

      if (http.status === 429) {
        const cooldownMs = Math.max(
          60_000,
          (info.retryDelayMs ?? this.config.defaultKeyQuotaCooldownMs) + 2_000,
        );
        await this.markKeyFailure(key.hash, {
          cooldownMs,
          error: info.message,
          status: 429,
        });
        if (proxy) await this.touchProxy(proxy.hash);
        lastProblem = t(language, 'llm.keyLimit', { key: keyLabel });
        console.warn(
          `[llm] ${keyLabel} via ${proxyLabel}: 429 quota, key cooldown ${Math.round(
            cooldownMs / 1000,
          )}s`,
        );
        continue;
      }

      if (http.status === 401 || http.status === 403 || (http.status === 400 && info.invalidKey)) {
        await this.markKeyFailure(key.hash, {
          cooldownMs: 24 * 60 * 60_000,
          error: info.message,
          status: http.status,
        });
        if (proxy) await this.touchProxy(proxy.hash);
        lastProblem = t(language, 'llm.keyRejected', { key: keyLabel });
        console.warn(`[llm] ${keyLabel} via ${proxyLabel}: ${http.status} key rejected`);
        continue;
      }

      if (http.status >= 500) {
        await this.markKeyFailure(key.hash, {
          cooldownMs: 15_000,
          error: info.message,
          status: http.status,
        });
        if (proxy) await this.touchProxy(proxy.hash);
        lastProblem = t(language, 'llm.unavailableStatus', { status: http.status });
        console.warn(`[llm] ${keyLabel} via ${proxyLabel}: ${http.status} server error`);
        continue;
      }

      // Non-retryable API error (bad request, unsupported schema/model, etc.).
      await this.markKeyFailure(key.hash, {
        cooldownMs: null,
        error: info.message,
        status: http.status,
      });
      throw new LlmFatalError(
        t(language, 'llm.rejected', {
          status: http.status,
          message: this.sanitize(info.message),
        }),
      );
    }

    throw new LlmUnavailableError(t(language, 'llm.failed', { problem: lastProblem }), null);
  }

  async getStatus(): Promise<LlmStatus> {
    if (this.keyEntries.length > 0 || this.proxyEntries.length > 0) {
      try {
        await this.ensureRows();
      } catch {
        // Status must stay available even if the DB is temporarily unavailable.
      }
    }

    const [keyStates, proxyStates, global] = await Promise.all([
      this.loadKeyStates(),
      this.loadProxyStates(),
      appPool.query<{ last_request_at: Date | null }>(
        'SELECT last_request_at FROM llm_state WHERE id = 1',
      ),
    ]);
    const now = Date.now();
    const keys = this.keyEntries.map((entry) => keyStates.get(entry.hash));
    const proxies = this.proxyEntries.map((entry) => proxyStates.get(entry.hash));
    const availableKeys = keys.filter((state) => !this.isCooling(state?.cooldownUntil ?? null, now));
    const availableProxies = proxies.filter(
      (state) => !this.isCooling(state?.cooldownUntil ?? null, now),
    );

    const lastRequest = global.rows[0]?.last_request_at ?? null;
    const nextGlobal = lastRequest
      ? new Date(lastRequest.getTime() + this.config.cooldownMs)
      : null;

    return {
      configured: this.keyEntries.length > 0,
      keyCount: this.keyEntries.length,
      proxyCount: this.proxyEntries.length,
      availableKeys: availableKeys.length,
      availableProxies: availableProxies.length,
      nextKeyAt: this.minCooldown(keys)?.toISOString() ?? null,
      nextProxyAt: this.minCooldown(proxies)?.toISOString() ?? null,
      nextGlobalRequestAt:
        nextGlobal && nextGlobal.getTime() > now ? nextGlobal.toISOString() : null,
    };
  }
}
