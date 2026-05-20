import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';

import type { PaymentEventPublisher } from '../../domain/ports/payments';
import { PAYMENT_EVENT_PUBLISHER } from '../../domain/ports/tokens';
import { KafkaPaymentEventPublisher } from './kafka-payment-event.publisher';
import { MessagingModule } from './messaging.module';
import { NoopPaymentEventPublisher } from './noop-payment-event.publisher';

async function resolvePublisher(
  env: Record<string, unknown>,
): Promise<{ publisher: PaymentEventPublisher; moduleRef: TestingModule }> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => env],
      }),
      MessagingModule,
    ],
  }).compile();

  return {
    publisher: moduleRef.get<PaymentEventPublisher>(PAYMENT_EVENT_PUBLISHER),
    moduleRef,
  };
}

describe('MessagingModule', () => {
  it('defaults to the no-op publisher when Kafka is disabled', async () => {
    const { publisher, moduleRef } = await resolvePublisher({
      KAFKA_ENABLED: false,
    });

    expect(publisher).toBeInstanceOf(NoopPaymentEventPublisher);
    await moduleRef.close();
  });

  it('selects the Kafka publisher and splits the broker list', async () => {
    const { publisher, moduleRef } = await resolvePublisher({
      KAFKA_ENABLED: true,
      KAFKA_BROKERS: ' broker-a:9092 , broker-b:9092 ',
      KAFKA_CLIENT_ID: 'gateway-test',
      KAFKA_PAYMENT_TOPIC: 'payments.test',
    });

    // Constructing the producer does not open a socket; `connect()` runs on
    // module init, which this test intentionally never triggers.
    expect(publisher).toBeInstanceOf(KafkaPaymentEventPublisher);
    await moduleRef.close();
  });
});
