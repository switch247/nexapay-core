import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import type { PaymentEventConsumer } from '../../domain/ports/events';
import { PAYMENT_EVENT_CONSUMER } from '../../domain/ports/tokens';
import { KafkaPaymentEventConsumer } from './kafka-payment-event.consumer';
import { NoopPaymentEventConsumer } from './noop-payment-event.consumer';

/**
 * Kafka is opt-in (`KAFKA_ENABLED`). When disabled the worker still exposes
 * the internal ingest endpoint, so the settlement pipeline is fully testable
 * without a broker.
 */
@Module({
  providers: [
    {
      provide: PAYMENT_EVENT_CONSUMER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PaymentEventConsumer => {
        if (!config.get('KAFKA_ENABLED', { infer: true })) {
          return new NoopPaymentEventConsumer();
        }

        const brokers = config
          .get('KAFKA_BROKERS', { infer: true })
          .split(',')
          .map((broker) => broker.trim())
          .filter((broker) => broker.length > 0);

        return new KafkaPaymentEventConsumer({
          brokers,
          clientId: config.get('KAFKA_CLIENT_ID', { infer: true }),
          groupId: config.get('KAFKA_CONSUMER_GROUP', { infer: true }),
          topic: config.get('KAFKA_PAYMENT_TOPIC', { infer: true }),
          dlqTopic: config.get('KAFKA_DLQ_TOPIC', { infer: true }),
        });
      },
    },
  ],
  exports: [PAYMENT_EVENT_CONSUMER],
})
export class MessagingInfrastructureModule {}
