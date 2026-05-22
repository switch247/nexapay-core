import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';

import { PAYMENT_EVENT_CONSUMER } from '../../domain/ports/tokens';
import type { PaymentEventConsumer } from '../../domain/ports/events';
import { parsePaymentEvent } from '../../domain/services/payment-event-parser';
import {
  ProcessPaymentEventUseCase,
  type ProcessPaymentEventResult,
} from '../use-cases/settlement.use-cases';

/**
 * Bridges the broker to the settlement use case. The same validation and
 * idempotency path serves the internal replay endpoint, so an operator can
 * re-drive an event without a Kafka client.
 */
@Injectable()
export class PaymentEventConsumerService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(PaymentEventConsumerService.name);

  constructor(
    @Inject(PAYMENT_EVENT_CONSUMER)
    private readonly consumer: PaymentEventConsumer,
    private readonly processEvent: ProcessPaymentEventUseCase,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.consumer.start((raw) => this.handleRaw(raw));
    } catch (error) {
      // The internal HTTP surface must stay available even when the broker is
      // down, so a failed subscription is logged instead of aborting boot.
      this.logger.error(
        'Payment event consumer could not start',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consumer.stop();
  }

  /** Entry point for the internal replay endpoint and the broker adapter. */
  async ingest(payload: unknown): Promise<ProcessPaymentEventResult> {
    const event = parsePaymentEvent(payload);
    return this.processEvent.execute(event);
  }

  private async handleRaw(raw: string): Promise<void> {
    await this.ingest(raw);
  }
}
