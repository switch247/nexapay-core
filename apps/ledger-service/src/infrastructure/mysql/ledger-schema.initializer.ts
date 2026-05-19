import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';
import type { Pool } from 'mysql2/promise';

import { LEDGER_SCHEMA_STATEMENTS } from './ledger-schema';
import { MYSQL_POOL } from './mysql-pool';

@Injectable()
export class LedgerSchemaInitializer implements OnModuleInit {
  private readonly logger = new Logger(LedgerSchemaInitializer.name);

  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    config: ConfigService<Env, true>,
  ) {
    this.enabled = config.get('LEDGER_AUTO_MIGRATE', { infer: true });
  }

  private readonly enabled: boolean;

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    for (const statement of LEDGER_SCHEMA_STATEMENTS) {
      await this.pool.query(statement);
    }

    this.logger.log('Ledger schema is up to date');
  }
}
