import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Kafka } from 'kafkajs';

import type {
  PaymentEventConsumer,
  PaymentEventHandler,
} from '../../domain/ports/events';
import {
  isRetryableWorkerError,
  WorkerError,
} from '../../domain/errors/worker-error';

export interface KafkaEachMessagePayload {
  readonly topic: string;
  readonly partition: number;
  readonly message: {
    readonly offset: string;
    readonly value: Buffer | null;
  };
}

/**
 * The subset of `kafkajs`'s consumer this adapter uses. Declaring it locally
 * keeps unit tests free of a broker and of `kafkajs` internals.
 */
export interface KafkaConsumerLike {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(subscription: {
    readonly topic: string;
    readonly fromBeginning?: boolean;
  }): Promise<void>;
  run(config: {
    readonly autoCommit?: boolean;
    readonly eachMessage: (payload: KafkaEachMessagePayload) => Promise<void>;
  }): Promise<void>;
  commitOffsets(
    offsets: ReadonlyArray<{
      readonly topic: string;
      readonly partition: number;
      readonly offset: string;
    }>,
  ): Promise<void>;
  seek(seek: {
    readonly topic: string;
    readonly partition: number;
    readonly offset: string;
  }): Promise<void>;
}

export interface KafkaProducerLike {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(record: {
    readonly topic: string;
    readonly messages: ReadonlyArray<{
      readonly key: string;
      readonly value: string;
      readonly headers: Readonly<Record<string, string>>;
    }>;
  }): Promise<unknown>;
}

export type KafkaConsumerFactory = () => KafkaConsumerLike;
export type KafkaProducerFactory = () => KafkaProducerLike;

export interface KafkaPaymentEventConsumerOptions {
  readonly brokers: readonly string[];
  readonly clientId: string;
  readonly groupId: string;
  readonly topic: string;
  readonly dlqTopic: string;
  readonly retryDelayMs?: number;
  /** Test seams; production always builds real `kafkajs` clients. */
  readonly consumerFactory?: KafkaConsumerFactory;
  readonly producerFactory?: KafkaProducerFactory;
}

/**
 * Kafka consumer with manual offset commits. Terminal failures (malformed
 * events, business rejections) are published to the dead-letter topic and the
 * offset advances; transient failures are retried by seeking back to the same
 * offset, so a bank outage never silently drops a settlement.
 */
@Injectable()
export class KafkaPaymentEventConsumer
  implements PaymentEventConsumer, OnApplicationShutdown
{
  private readonly logger = new Logger(KafkaPaymentEventConsumer.name);
  private readonly consumer: KafkaConsumerLike;
  private readonly producer: KafkaProducerLike;
  private readonly retryDelayMs: number;
  private started = false;

  constructor(private readonly options: KafkaPaymentEventConsumerOptions) {
    this.consumer = options.consumerFactory?.() ?? createConsumer(options);
    this.producer = options.producerFactory?.() ?? createProducer(options);
    this.retryDelayMs = options.retryDelayMs ?? 1_000;
  }

  async start(handler: PaymentEventHandler): Promise<void> {
    await this.consumer.connect();
    await this.producer.connect();
    await this.consumer.subscribe({
      topic: this.options.topic,
      fromBeginning: false,
    });

    this.started = true;

    const running = this.consumer.run({
      autoCommit: false,
      eachMessage: (payload) => this.handleMessage(payload, handler),
    });

    // `run` resolves when the consumer disconnects, so it must not be awaited
    // here; boot would never finish.
    void running.catch((error: unknown) => {
      this.logger.error(
        'Kafka consumer loop stopped unexpectedly',
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  async stop(): Promise<void> {
    if (!this.started) {
      return;
    }

    this.started = false;
    await this.consumer.disconnect();
    await this.producer.disconnect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async handleMessage(
    payload: KafkaEachMessagePayload,
    handler: PaymentEventHandler,
  ): Promise<void> {
    const { topic, partition, message } = payload;
    const raw = message.value?.toString('utf8') ?? '';

    try {
      await handler(raw);
      await this.commit(topic, partition, message.offset);
    } catch (error) {
      if (isRetryableWorkerError(error)) {
        this.logger.warn(
          `Retrying ${topic}/${partition}@${message.offset}: ${describe(error)}`,
        );
        await delay(this.retryDelayMs);
        await this.consumer.seek({ topic, partition, offset: message.offset });
        return;
      }

      await this.deadLetter(raw, error);
      await this.commit(topic, partition, message.offset);
    }
  }

  private commit(
    topic: string,
    partition: number,
    offset: string,
  ): Promise<void> {
    return this.consumer.commitOffsets([
      {
        topic,
        partition,
        offset: (BigInt(offset) + 1n).toString(),
      },
    ]);
  }

  private async deadLetter(raw: string, error: unknown): Promise<void> {
    const code = error instanceof WorkerError ? error.code : 'INTERNAL';

    try {
      await this.producer.send({
        topic: this.options.dlqTopic,
        messages: [
          {
            key: code,
            value: raw,
            headers: {
              'original-topic': this.options.topic,
              'error-code': code,
              'error-message': describe(error).slice(0, 500),
            },
          },
        ],
      });
      this.logger.warn(
        `Event moved to ${this.options.dlqTopic}: ${code} (${describe(error)})`,
      );
    } catch (publishError) {
      // If the DLQ is unreachable the offset is left uncommitted on purpose:
      // the message will be redelivered rather than lost.
      this.logger.error(
        `Could not publish to ${this.options.dlqTopic}`,
        publishError instanceof Error
          ? publishError.stack
          : String(publishError),
      );
      throw publishError;
    }
  }
}

function createConsumer(
  options: KafkaPaymentEventConsumerOptions,
): KafkaConsumerLike {
  const kafka = new Kafka({
    clientId: options.clientId,
    brokers: [...options.brokers],
    retry: { initialRetryTime: 200, retries: 5 },
  });

  return kafka.consumer({
    groupId: options.groupId,
    sessionTimeout: 30_000,
    heartbeatInterval: 3_000,
  }) as unknown as KafkaConsumerLike;
}

function createProducer(
  options: KafkaPaymentEventConsumerOptions,
): KafkaProducerLike {
  const kafka = new Kafka({
    clientId: options.clientId,
    brokers: [...options.brokers],
    retry: { initialRetryTime: 200, retries: 5 },
  });

  return kafka.producer({
    allowAutoTopicCreation: true,
    idempotent: true,
  }) as unknown as KafkaProducerLike;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
