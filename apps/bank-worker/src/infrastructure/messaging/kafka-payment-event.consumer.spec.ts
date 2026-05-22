import {
  InvalidEventError,
  SettlementError,
} from '../../domain/errors/worker-error';
import {
  KafkaPaymentEventConsumer,
  type KafkaConsumerLike,
  type KafkaEachMessagePayload,
  type KafkaProducerLike,
} from './kafka-payment-event.consumer';

function build() {
  let runConfig:
    | { eachMessage: (payload: KafkaEachMessagePayload) => Promise<void> }
    | undefined;

  const consumer: KafkaConsumerLike = {
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    subscribe: jest.fn(async () => undefined),
    run: jest.fn(async (config) => {
      runConfig = config;
    }),
    commitOffsets: jest.fn(async () => undefined),
    seek: jest.fn(async () => undefined),
  };

  const producer: KafkaProducerLike = {
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    send: jest.fn(async () => undefined),
  };

  const adapter = new KafkaPaymentEventConsumer({
    brokers: ['127.0.0.1:9092'],
    clientId: 'test',
    groupId: 'test-group',
    topic: 'payments',
    dlqTopic: 'payments.dlq',
    retryDelayMs: 0,
    consumerFactory: () => consumer,
    producerFactory: () => producer,
  });

  return {
    adapter,
    consumer,
    producer,
    eachMessage: (): ((payload: KafkaEachMessagePayload) => Promise<void>) => {
      if (runConfig === undefined) {
        throw new Error('consumer.run was not called');
      }
      return runConfig.eachMessage;
    },
  };
}

function payload(
  offset = '5',
  raw = '{"eventId":"event-1"}',
): KafkaEachMessagePayload {
  return {
    topic: 'payments',
    partition: 0,
    message: { offset, value: Buffer.from(raw, 'utf8') },
  };
}

describe('KafkaPaymentEventConsumer', () => {
  it('commits the next offset after a successful handler', async () => {
    const harness = build();
    const handler = jest.fn(async () => undefined);

    await harness.adapter.start(handler);
    await harness.eachMessage()(payload());

    expect(handler).toHaveBeenCalledWith('{"eventId":"event-1"}');
    expect(harness.consumer.commitOffsets).toHaveBeenCalledWith([
      { topic: 'payments', partition: 0, offset: '6' },
    ]);
    expect(harness.producer.send).not.toHaveBeenCalled();
  });

  it('dead-letters a malformed event and advances the offset', async () => {
    const harness = build();
    const handler = jest.fn(async () => {
      throw new InvalidEventError('eventId is malformed');
    });

    await harness.adapter.start(handler);
    await harness.eachMessage()(payload('7', '{"bad":true}'));

    expect(harness.producer.send).toHaveBeenCalledWith({
      topic: 'payments.dlq',
      messages: [
        {
          key: 'EVENT_INVALID',
          value: '{"bad":true}',
          headers: expect.objectContaining({
            'original-topic': 'payments',
            'error-code': 'EVENT_INVALID',
          }),
        },
      ],
    });
    expect(harness.consumer.commitOffsets).toHaveBeenCalledWith([
      { topic: 'payments', partition: 0, offset: '8' },
    ]);
    expect(harness.consumer.seek).not.toHaveBeenCalled();
  });

  it('seeks back instead of committing when the failure is retryable', async () => {
    const harness = build();
    const handler = jest.fn(async () => {
      throw new SettlementError('TIMEOUT', 'bank timed out', true);
    });

    await harness.adapter.start(handler);
    await harness.eachMessage()(payload('9'));

    expect(harness.consumer.seek).toHaveBeenCalledWith({
      topic: 'payments',
      partition: 0,
      offset: '9',
    });
    expect(harness.consumer.commitOffsets).not.toHaveBeenCalled();
    expect(harness.producer.send).not.toHaveBeenCalled();
  });

  it('leaves the offset uncommitted when the DLQ is unreachable', async () => {
    const harness = build();
    const handler = jest.fn(async () => {
      throw new InvalidEventError('bad');
    });
    (harness.producer.send as jest.Mock).mockRejectedValue(
      new Error('dlq down'),
    );

    await harness.adapter.start(handler);
    await expect(harness.eachMessage()(payload())).rejects.toThrow('dlq down');

    expect(harness.consumer.commitOffsets).not.toHaveBeenCalled();
  });

  it('disconnects both clients on stop', async () => {
    const harness = build();

    await harness.adapter.start(jest.fn(async () => undefined));
    await harness.adapter.stop();

    expect(harness.consumer.disconnect).toHaveBeenCalled();
    expect(harness.producer.disconnect).toHaveBeenCalled();
  });
});
