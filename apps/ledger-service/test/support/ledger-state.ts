import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'mysql2/promise';

import { MYSQL_POOL } from '../../src/infrastructure/mysql/mysql-pool';

export const MERCHANT_A = '11111111-1111-4111-8111-111111111111';
export const MERCHANT_B = '22222222-2222-4222-8222-222222222222';

/** Deletes journal rows first so the foreign key stays satisfied. */
export async function resetLedgerState(app: INestApplication): Promise<void> {
  const pool = app.get<Pool>(MYSQL_POOL);

  await pool.query('DELETE FROM ledger_entries');
  await pool.query('DELETE FROM ledger_transactions');
  await pool.query('DELETE FROM ledger_accounts');
}

let sequence = 0;

export function uniqueKey(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}
