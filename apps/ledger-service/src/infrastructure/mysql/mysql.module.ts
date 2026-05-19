import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';

import { LEDGER_REPOSITORY } from '../../domain/ports/tokens';
import { LedgerSchemaInitializer } from './ledger-schema.initializer';
import { MYSQL_POOL, createMySqlPool } from './mysql-pool';
import { MySqlLedgerRepository } from './mysql-ledger.repository';

@Module({
  providers: [
    {
      provide: MYSQL_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createMySqlPool(config),
    },
    LedgerSchemaInitializer,
    MySqlLedgerRepository,
    { provide: LEDGER_REPOSITORY, useExisting: MySqlLedgerRepository },
  ],
  exports: [MYSQL_POOL, LEDGER_REPOSITORY],
})
export class MySqlModule {}
