import type { PayoutAccount } from '@nexapay/contracts';

import type { Settlement } from '../entities/settlement.entity';

export interface UpsertPayoutAccountInput {
  readonly merchantId: string;
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  readonly now: Date;
}

export interface PayoutAccountRepository {
  upsert(input: UpsertPayoutAccountInput): Promise<PayoutAccount>;
  findByMerchantId(merchantId: string): Promise<PayoutAccount | null>;
}

export interface SettlementRepository {
  /** Idempotent: an existing row for the same payment is returned unchanged. */
  createIfAbsent(settlement: Settlement): Promise<Settlement>;
  save(settlement: Settlement): Promise<void>;
  findByPaymentId(
    merchantId: string,
    paymentId: string,
  ): Promise<Settlement | null>;
  listByMerchant(merchantId: string, limit: number): Promise<Settlement[]>;
}

export type ProcessedEventClaim = 'claimed' | 'completed' | 'busy';

/**
 * Deduplicates broker redeliveries. The claim is leased: a crashed process
 * stops blocking the event once the lease expires, while a completed event is
 * never processed again.
 */
export interface ProcessedEventRepository {
  claim(
    eventId: string,
    now: Date,
    leaseMs: number,
  ): Promise<ProcessedEventClaim>;
  complete(eventId: string, now: Date): Promise<void>;
  release(eventId: string): Promise<void>;
}
