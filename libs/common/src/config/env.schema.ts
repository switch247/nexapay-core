import { z } from 'zod';

const DEV_SECRET_PREFIX = 'dev-only-';

/**
 * Canonical environment contract shared by every service.
 *
 * Secrets carry development defaults so the stack boots with zero setup, but
 * `NODE_ENV=production` rejects any value that still starts with `dev-only-`.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  SERVICE_NAME: z.string().min(1).default('nexapay'),
  PORT: z.coerce.number().int().positive().max(65_535).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  TRANSPORT_MODE: z.enum(['grpc', 'rest']).default('grpc'),
  LEDGER_GRPC_URL: z.string().default('127.0.0.1:50051'),
  LEDGER_GRPC_PORT: z.coerce
    .number()
    .int()
    .positive()
    .max(65_535)
    .default(50_051),
  LEDGER_HTTP_URL: z.string().url().default('http://127.0.0.1:3001'),
  LEDGER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(5_000),

  REDIS_URL: z.string().url().default('redis://127.0.0.1:6379'),

  MYSQL_HOST: z.string().default('127.0.0.1'),
  MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  MYSQL_USER: z.string().default('nexapay'),
  MYSQL_PASSWORD: z.string().default('nexapay'),
  MYSQL_DATABASE: z.string().default('nexapay_ledger'),
  /** Test/local convenience: create the database if it does not exist. */
  MYSQL_AUTO_CREATE_DATABASE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Sandbox schema bootstrap; production would run versioned migrations. */
  LEDGER_AUTO_MIGRATE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  LEDGER_MAX_ENTRIES_PER_TRANSACTION: z.coerce
    .number()
    .int()
    .positive()
    .max(1_000)
    .default(100),

  MONGO_URI: z.string().url().default('mongodb://127.0.0.1:27017/nexapay'),

  KAFKA_BROKERS: z.string().default('127.0.0.1:9092'),
  /** Producers are opt-in so a sandbox without a broker still boots. */
  KAFKA_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  KAFKA_CLIENT_ID: z.string().min(1).default('nexapay-api-gateway'),
  KAFKA_PAYMENT_TOPIC: z.string().min(1).default('nexapay.payments.v1'),
  /** Consumer group used by the worker's settlement pipeline. */
  KAFKA_CONSUMER_GROUP: z.string().min(1).default('nexapay-bank-worker'),
  /** Poison messages are parked here after the in-process retries. */
  KAFKA_DLQ_TOPIC: z.string().min(1).default('nexapay.payments.v1.dlq'),

  // --- Transactional outbox relay ------------------------------------------
  /** When enabled, pending outbox rows are retried on a timer. */
  OUTBOX_RELAY_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  OUTBOX_RELAY_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(300_000)
    .default(5_000),
  OUTBOX_RELAY_BATCH_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .max(1_000)
    .default(50),

  // --- Settlement ----------------------------------------------------------
  /** Bank account the platform pays merchants from. */
  SETTLEMENT_BANK_ACCOUNT: z
    .string()
    .regex(/^\d{6,20}$/, 'must be 6-20 digits')
    .default('1000000001'),
  /** Ledger account credited when a settlement leaves the payable balance. */
  SETTLEMENT_LEDGER_ACCOUNT: z.string().min(1).default('platform:bank'),

  // --- Reconciliation ------------------------------------------------------
  /** When enabled, the worker periodically compares ledger vs bank balances. */
  RECONCILIATION_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** How often the reconciliation scheduler runs (ms). */
  RECONCILIATION_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600_000)
    .default(60_000),

  // --- Merchant webhooks ---------------------------------------------------
  /** Master key for deriving per-endpoint signing secrets (never sent to merchants). */
  WEBHOOK_SIGNING_SECRET: z
    .string()
    .min(32)
    .default('dev-only-webhook-signing-secret-please-change-0123456789'),
  WEBHOOK_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(5_000),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().positive().max(50).default(5),
  WEBHOOK_BASE_BACKOFF_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(300_000)
    .default(1_000),
  WEBHOOK_MAX_BACKOFF_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600_000)
    .default(60_000),
  WEBHOOK_DISPATCH_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(300_000)
    .default(1_000),
  /** Set to false to run the HTTP surface without a background sender. */
  WEBHOOK_DISPATCH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  WEBHOOK_DISPATCH_BATCH_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .max(1_000)
    .default(50),

  // --- Payments ------------------------------------------------------------
  /** Platform fee in basis points of the amount (290 = 2.90%). */
  PAYMENT_FEE_BPS: z.coerce.number().int().min(0).max(10_000).default(290),
  /** Fixed fee component in minor units of the payment currency. */
  PAYMENT_FEE_FIXED_MINOR: z.coerce.number().int().min(0).default(30),

  // --- Legacy bank (SOAP simulator + adapter) ------------------------------
  /** Port the mock bank's SOAP listener binds; the health API keeps PORT. */
  BANK_SOAP_PORT: z.coerce.number().int().positive().max(65_535).default(4_011),
  /** WSDL endpoint used by the worker's SOAP client. */
  BANK_SOAP_URL: z.string().url().default('http://127.0.0.1:4011/bank/soap'),
  BANK_SOAP_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(5_000),

  // --- Bank worker (internal webhook/settlement surface) --------------------
  /** Base URL of the bank-worker HTTP API. Internal-only, not public. */
  WORKER_HTTP_URL: z.string().url().default('http://127.0.0.1:3002'),
  /** Timeout for calls to the bank worker. */
  WORKER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(5_000),

  // --- Identity / session security -----------------------------------------
  JWT_ACCESS_SECRET: z
    .string()
    .min(32)
    .default('dev-only-access-secret-please-change-0123456789'),
  JWT_ACCESS_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(900),
  JWT_MFA_CHALLENGE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600)
    .default(300),
  MFA_STEP_UP_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600)
    .default(300),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(90).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(8).max(15).default(10),

  JWT_ISSUER: z.string().min(1).default('nexapay'),
  JWT_AUDIENCE: z.string().min(1).default('nexapay-api'),

  // --- API keys / second factor --------------------------------------------
  API_KEY_HMAC_SECRET: z
    .string()
    .min(32)
    .default('dev-only-api-key-hmac-secret-please-change-0123456789'),
  TOTP_ENCRYPTION_KEY: z
    .string()
    .length(64)
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 32 bytes hex encoded')
    .default(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ),
  TOTP_ISSUER: z.string().min(1).default('NexaPay'),

  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  COOKIE_DOMAIN: z.string().optional(),

  // --- Payload / PII encryption at rest ------------------------------------
  /** AES-256-GCM key for sensitive payloads (emails and other PII columns). */
  PII_ENCRYPTION_KEY: z
    .string()
    .length(64)
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 32 bytes hex encoded')
    .default(
      'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    ),
  /** HMAC key for deterministic blind indexes (equality lookups on encrypted data). */
  PII_INDEX_SECRET: z
    .string()
    .min(32)
    .default('dev-only-pii-index-secret-please-change-0123456789'),

  // --- Edge HTTP hardening -------------------------------------------------
  /** Comma-separated list of allowed browser origins. Empty disables CORS. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  BODY_LIMIT: z.string().min(2).default('128kb'),

  // --- Distributed rate limiting (Redis fixed window) -----------------------
  RATE_LIMIT_DEFAULT_POINTS: z.coerce
    .number()
    .int()
    .positive()
    .max(100_000)
    .default(300),
  RATE_LIMIT_DEFAULT_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(60),
  RATE_LIMIT_AUTH_POINTS: z.coerce
    .number()
    .int()
    .positive()
    .max(100_000)
    .default(15),
  RATE_LIMIT_AUTH_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(60),
  RATE_LIMIT_MACHINE_POINTS: z.coerce
    .number()
    .int()
    .positive()
    .max(100_000)
    .default(300),
  RATE_LIMIT_MACHINE_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(60),
});

export type Env = z.infer<typeof envSchema>;

const PRODUCTION_GUARDED_KEYS = [
  'JWT_ACCESS_SECRET',
  'API_KEY_HMAC_SECRET',
  'TOTP_ENCRYPTION_KEY',
  'PII_ENCRYPTION_KEY',
  'PII_INDEX_SECRET',
  'WEBHOOK_SIGNING_SECRET',
] as const;

/** Defaults shipped for local development; never acceptable in production. */
const DEV_SECRET_DEFAULTS: Readonly<Record<string, string>> = {
  JWT_ACCESS_SECRET: 'dev-only-access-secret-please-change-0123456789',
  API_KEY_HMAC_SECRET: 'dev-only-api-key-hmac-secret-please-change-0123456789',
  TOTP_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  PII_ENCRYPTION_KEY:
    'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
  PII_INDEX_SECRET: 'dev-only-pii-index-secret-please-change-0123456789',
  WEBHOOK_SIGNING_SECRET:
    'dev-only-webhook-signing-secret-please-change-0123456789',
};

/**
 * Validates raw `process.env` once at bootstrap. Fails fast with a readable
 * message instead of surfacing `undefined` deep inside a request handler.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');

    throw new Error(`Invalid environment configuration -> ${details}`);
  }

  const env = result.data;

  if (env.NODE_ENV === 'production') {
    const insecure = PRODUCTION_GUARDED_KEYS.filter((key) => {
      const rawValue = raw[key];
      const value = typeof rawValue === 'string' ? rawValue : '';

      return (
        value.length === 0 ||
        value.startsWith(DEV_SECRET_PREFIX) ||
        value === DEV_SECRET_DEFAULTS[key]
      );
    });

    if (insecure.length > 0) {
      throw new Error(
        `Invalid environment configuration -> refuse to start in production with development defaults: ${insecure.join(', ')}`,
      );
    }
  }

  return env;
}
