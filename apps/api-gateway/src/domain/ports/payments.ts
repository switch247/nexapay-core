import type { Payment } from '../entities/payment.entity';

export interface PaymentRepository {
  /** Returns false when the unique `(merchantId, idempotencyKey)` already exists. */
  create(payment: Payment): Promise<boolean>;
  findById(merchantId: string, paymentId: string): Promise<Payment | null>;
  findByIdempotencyKey(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<Payment | null>;
  listByMerchant(merchantId: string, limit: number): Promise<Payment[]>;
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
