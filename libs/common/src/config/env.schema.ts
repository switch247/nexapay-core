import { z } from 'zod';

/**
 * Canonical environment contract shared by every service.
 *
 * Milestone 1 only needs the values below; later milestones extend this schema
 * (database credentials are already present so local boots stay configuration
 * driven rather than hard-coded).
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
  LEDGER_HTTP_URL: z.string().url().default('http://127.0.0.1:3001'),

  REDIS_URL: z.string().url().default('redis://127.0.0.1:6379'),

  MYSQL_HOST: z.string().default('127.0.0.1'),
  MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  MYSQL_USER: z.string().default('nexapay'),
  MYSQL_PASSWORD: z.string().default('nexapay'),
  MYSQL_DATABASE: z.string().default('nexapay_ledger'),

  MONGO_URI: z.string().url().default('mongodb://127.0.0.1:27017/nexapay'),

  KAFKA_BROKERS: z.string().default('127.0.0.1:9092'),
});

export type Env = z.infer<typeof envSchema>;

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

  return result.data;
}
