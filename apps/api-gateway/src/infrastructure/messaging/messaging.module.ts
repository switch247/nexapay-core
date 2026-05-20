import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import { PAYMENT_EVENT_PUBLISHER } from '../../domain/ports/tokens';
import type { PaymentEventPublisher } from '../../domain/ports/payments';
import { KafkaPaymentEventPublisher } from './kafka-payment-event.publisher';
import { NoopPaymentEventPublisher } from './noop-payment-event.publisher';

/**
 * Kafka is opt-in (`KAFKA_ENABLED`). When disabled, the no-op publisher keeps
 * the outbox flow intact without requiring a broker.
 */
@Module({
  providers: [
    {
      provide: PAYMENT_EVENT_PUBLISHER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PaymentEventPublisher => {
        if (!config.get('KAFKA_ENABLED', { infer: true })) {
          return new NoopPaymentEventPublisher();
        }

        const brokers = config
          .get('KAFKA_BROKERS', { infer: true })
          .split(',')
          .map((broker) => broker.trim())
          .filter((broker) => broker.length > 0);

        return new KafkaPaymentEventPublisher({
          brokers,
          clientId: config.get('KAFKA_CLIENT_ID', { infer: true }),
          topic: config.get('KAFKA_PAYMENT_TOPIC', { infer: true }),
        });
      },
    },
  ],
  exports: [PAYMENT_EVENT_PUBLISHER],
})
export class MessagingModule {}
