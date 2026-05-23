import type { ApiKeyEnvironment } from '@nexapay/contracts';

import type { Payment } from '../entities/payment.entity';
import type { PageRequest, PageResult } from './pagination';

export interface PaymentRepository {
  /** Returns false when the unique `(merchantId, environment, idempotencyKey)` exists. */
  create(payment: Payment): Promise<boolean>;
  findById(
    merchantId: string,
    paymentId: string,
    environment: ApiKeyEnvironment,
  ): Promise<Payment | null>;
  findByIdempotencyKey(
    merchantId: string,
    environment: ApiKeyEnvironment,
    idempotencyKey: string,
  ): Promise<Payment | null>;
  listByMerchant(
    merchantId: string,
    environment: ApiKeyEnvironment,
    page: PageRequest,
  ): Promise<PageResult<Payment>>;
  countByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number>;
  /** Sandbox reset only: removes one tenant's TEST payments. */
  deleteByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number>;
}

/** Transactional outbox row: written with the payment, relayed asynchronously. */
export interface OutboxEvent {
  readonly eventId: string;
  readonly type: string;
  readonly aggregateId: string;
  readonly merchantId: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly createdAt: Date;
}

export interface OutboxRepository {
  append(event: OutboxEvent): Promise<void>;
  markPublished(eventId: string, publishedAt: Date): Promise<void>;
  listPending(limit: number): Promise<OutboxEvent[]>;
}

export interface PaymentEventPublisher {
  publish(event: OutboxEvent): Promise<void>;
}
