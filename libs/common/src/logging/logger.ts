import type { LogLevel } from './levels';

const SENSITIVE_KEYS = new Set([
  'password',
  'secret',
  'token',
  'key',
  'authorization',
  'api-key',
  'x-api-key',
  'cookie',
  'refresh_token',
  'access_token',
  'totp',
  'pii',
  'credit_card',
  'card_number',
]);

const SENSITIVE_VALUE = '[REDACTED]';

/**
 * Fields that are always dropped from log output because they contain
 * connection details or credentials.
 */
const DROP_KEYS = new Set(['sql', 'query', 'connectionString', 'uri', 'url']);

/**
 * Redact sensitive values from a log record. Nested objects are walked
 * recursively; arrays are preserved with each element redacted.
 */
export function redact(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redact(item));
  }

  if (typeof value === 'object') {
    const redacted: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();

      let isSensitive = false;
      for (const sk of SENSITIVE_KEYS) {
        if (lower === sk || lower.includes(sk)) {
          isSensitive = true;
          break;
        }
      }

      if (isSensitive) {
        redacted[key] = SENSITIVE_VALUE;
      } else if (DROP_KEYS.has(lower)) {
        // Drop connection strings and raw SQL entirely.
        continue;
      } else {
        redacted[key] = redact(val);
      }
    }

    return redacted;
  }

  return value;
}

const LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/**
 * Minimal structured JSON logger. One JSON object per line on stdout so the
 * output can be consumed by log collectors (Loki, CloudWatch, etc.).
 *
 * Secrets and PII are redacted automatically. Correlation IDs and tenant IDs
 * are attached via the `setContext` / `clearContext` helpers so every log
 * line in a request carries the same `traceId` and `merchantId`.
 */
export class Logger {
  private readonly context: Record<string, unknown> = {};
  private level: LogLevel = 'info';

  constructor(private readonly service: string) {}

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  setContext(key: string, value: unknown): void {
    this.context[key] = value;
  }

  clearContext(key: string): void {
    delete this.context[key];
  }

  clearAllContext(): void {
    for (const key of Object.keys(this.context)) {
      delete this.context[key];
    }
  }

  private shouldLog(level: LogLevel): boolean {
    return LEVELS[level] >= LEVELS[this.level];
  }

  private write(
    level: LogLevel,
    message: string,
    extra?: Record<string, unknown>,
  ): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const redactedExtra = extra !== undefined ? redact(extra) : {};
    const extraRecord =
      typeof redactedExtra === 'object' && redactedExtra !== null
        ? (redactedExtra as Record<string, unknown>)
        : {};

    const record: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      message,
      ...Object.assign({}, this.context),
      ...extraRecord,
    };

    console.log(JSON.stringify(record));
  }

  debug(message: string, extra?: Record<string, unknown>): void {
    this.write('debug', message, extra);
  }

  info(message: string, extra?: Record<string, unknown>): void {
    this.write('info', message, extra);
  }

  warn(message: string, extra?: Record<string, unknown>): void {
    this.write('warn', message, extra);
  }

  error(message: string, extra?: Record<string, unknown>): void {
    this.write('error', message, extra);
  }
}
