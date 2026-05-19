import { Logger } from '@nestjs/common';
import { type ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';
import { createConnection, createPool, type Pool } from 'mysql2/promise';

export const MYSQL_POOL = Symbol('MYSQL_POOL');

const DATABASE_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

interface ConnectionSettings {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

/**
 * Builds the InnoDB pool used by the ledger repository. When explicitly enabled
 * (local/test only) the database itself is created first, which keeps a fresh
 * MySQL container usable without provisioning scripts.
 */
export async function createMySqlPool(
  config: ConfigService<Env, true>,
): Promise<Pool> {
  const settings: ConnectionSettings = {
    host: config.get('MYSQL_HOST', { infer: true }),
    port: config.get('MYSQL_PORT', { infer: true }),
    user: config.get('MYSQL_USER', { infer: true }),
    password: config.get('MYSQL_PASSWORD', { infer: true }),
    database: config.get('MYSQL_DATABASE', { infer: true }),
  };

  if (config.get('MYSQL_AUTO_CREATE_DATABASE', { infer: true })) {
    await ensureDatabase(settings);
  }

  const pool = createPool({
    ...settings,
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 10,
    idleTimeout: 30_000,
    queueLimit: 0,
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: true,
    timezone: 'Z',
  });

  // Fail fast at boot rather than on the first charge.
  const connection = await pool.getConnection();
  connection.release();

  return pool;
}

async function ensureDatabase(settings: ConnectionSettings): Promise<void> {
  if (!DATABASE_NAME_PATTERN.test(settings.database)) {
    throw new Error('MYSQL_DATABASE contains unsupported characters');
  }

  const admin = await createConnection({
    host: settings.host,
    port: settings.port,
    user: settings.user,
    password: settings.password,
  });

  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${settings.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
    );
  } finally {
    await admin.end();
  }

  Logger.log(
    `Ensured database ${settings.database} exists`,
    'MySqlPoolFactory',
  );
}
