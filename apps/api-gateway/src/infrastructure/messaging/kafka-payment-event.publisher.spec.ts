import type { OutboxEvent } from '../../domain/ports/payments';
import {
  KafkaPaymentEventPublisher,
  type KafkaPaymentProducer,
} from './kafka-payment-event.publisher';

const EVENT: OutboxEvent = {
  eventId: 'evt-1',
  type: 'payment.succeeded',
  aggregateId: 'pay-1',
  merchantId: 'merchant-1',
  payload: {
    paymentId: 'pay-1',
    amount: '10000',
    currency: 'USD',
  },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

type KafkaSendRecord = Parameters<KafkaPaymentProducer['send']>[0];

interface FakeProducer extends KafkaPaymentProducer {
  readonly connect: jest.Mock<Promise<void>, []>;
  readonly disconnect: jest.Mock<Promise<void>, []>;
  readonly send: jest.Mock<Promise<unknown>, [KafkaSendRecord]>;
}

function fakeProducer(): FakeProducer {
  return {
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    send: jest.fn(async (_record: KafkaSendRecord): Promise<unknown> => []),
  };
}

function build(producer: FakeProducer): KafkaPaymentEventPublisher {
  return new KafkaPaymentEventPublisher({
    brokers: ['127.0.0.1:9092'],
    clientId: 'gateway-test',
    topic: 'nexapay.payments.v1',
    producerFactory: () => producer,
  });
}

describe('KafkaPaymentEventPublisher', () => {
  it('publishes an envelope keyed by merchant', async () => {
    const producer = fakeProducer();
    const publisher = build(producer);

    await publisher.publish(EVENT);

    expect(producer.send).toHaveBeenCalledTimes(1);
    const record = producer.send.mock.calls[0]?.[0];
    expect(record?.topic).toBe('nexapay.payments.v1');
    expect(record?.messages).toHaveLength(1);

    const message = record?.messages[0];
    expect(message?.key).toBe('merchant-1');
    expect(message?.headers).toEqual({
      'event-id': 'evt-1',
      'event-type': 'payment.succeeded',
      'aggregate-id': 'pay-1',
    });
    expect(JSON.parse(message?.value ?? '{}')).toEqual({
      eventId: 'evt-1',
      type: 'payment.succeeded',
      occurredAt: '2026-01-01T00:00:00.000Z',
      data: {
        paymentId: 'pay-1',
        amount: '10000',
        currency: 'USD',
      },
    });
  });

  it('connects on init and disconnects once on shutdown', async () => {
    const producer = fakeProducer();
    const publisher = build(producer);

    await publisher.onModuleInit();
    await publisher.onApplicationShutdown();
    await publisher.onApplicationShutdown();

    expect(producer.connect).toHaveBeenCalledTimes(1);
    expect(producer.disconnect).toHaveBeenCalledTimes(1);
  });

  it('does not disconnect a producer that never connected', async () => {
    const producer = fakeProducer();
    const publisher = build(producer);

    await publisher.onApplicationShutdown();

    expect(producer.disconnect).not.toHaveBeenCalled();
  });

  it('propagates broker failures so the outbox row stays pending', async () => {
    const producer = fakeProducer();
    producer.send.mockRejectedValueOnce(new Error('broker unavailable'));
    const publisher = build(producer);

    await expect(publisher.publish(EVENT)).rejects.toThrow(
      'broker unavailable',
    );
  });
});
