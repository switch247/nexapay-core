import { Injectable, Logger } from '@nestjs/common';

import type {
  OutboxEvent,
  PaymentEventPublisher,
} from '../../domain/ports/payments';

/**
 * Used when Kafka is disabled (local sandbox, tests). Events are still written
 * to the outbox; this publisher only records that delivery was intentionally
 * skipped.
 */
@Injectable()
export class NoopPaymentEventPublisher implements PaymentEventPublisher {
  private readonly logger = new Logger(NoopPaymentEventPublisher.name);

  async publish(event: OutboxEvent): Promise<void> {
    this.logger.debug(
      `Kafka disabled; suppressing ${event.type} event ${event.eventId}`,
    );
  }
}
