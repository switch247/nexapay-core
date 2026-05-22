import { Body, Controller, HttpCode, Post } from '@nestjs/common';

import type { Settlement } from '@nexapay/contracts';

import { PaymentEventConsumerService } from '../../application/services/payment-event-consumer.service';
import { settlementResponse } from './serializers';

interface IngestResponse {
  readonly duplicate: boolean;
  readonly webhookDeliveries: number;
  readonly settlement: Settlement;
}

/**
 * Internal replay/ingest endpoint. It runs the exact pipeline a Kafka message
 * would, which keeps settlement testable without a broker and lets operators
 * re-drive a dead-lettered event.
 */
@Controller('worker/payment-events')
export class PaymentEventsController {
  constructor(private readonly events: PaymentEventConsumerService) {}

  @Post()
  @HttpCode(200)
  async ingest(@Body() body: unknown): Promise<IngestResponse> {
    const result = await this.events.ingest(body);

    return {
      duplicate: result.duplicate,
      webhookDeliveries: result.webhookDeliveries,
      settlement: settlementResponse(result.settlement),
    };
  }
}
