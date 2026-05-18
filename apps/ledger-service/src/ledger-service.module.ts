import { Module } from '@nestjs/common';
import { CommonModule } from '@nexapay/common';

/**
 * Double-entry financial core. Owns MySQL exclusively. Exposes the same
 * operations over gRPC and internal REST (Milestone 7) behind
 * `ILedgerTransport` in `@nexapay/contracts`.
 */
@Module({
  imports: [CommonModule],
})
export class LedgerServiceModule {}
