import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { Kafka, type Producer } from 'kafkajs';

import type {
  OutboxEvent,
  PaymentEventPublisher,
} from '../../domain/ports/payments';

/**
 * The subset of `kafkajs`'s producer this adapter uses. Declaring it locally
 * keeps the tests free of a broker and of `kafkajs` internals.
 */
export interface KafkaPaymentProducer {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(record: {
    readonly topic: string;
    readonly messages: Array<{
      readonly key: string;
      readonly value: string;
      readonly headers: Readonly<Record<string, string>>;
    }>;
  }): Promise<unknown>;
}

export type KafkaPaymentProducerFactory = () => KafkaPaymentProducer;

export interface KafkaPaymentEventPublisherOptions {
  readonly brokers: readonly string[];
  readonly clientId: string;
  readonly topic: string;
  /** Test seam; production always builds a real `kafkajs` producer. */
  readonly producerFactory?: KafkaPaymentProducerFactory;
}

/**
 * Kafka producer for payment events. Messages are keyed by merchant so all
 * events for one tenant land on the same partition and stay ordered.
 */
@Injectable()
export class KafkaPaymentEventPublisher
  implements PaymentEventPublisher, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(KafkaPaymentEventPublisher.name);
  private readonly producer: KafkaPaymentProducer;
  private readonly topic: string;
  private connected = false;

  constructor(options: KafkaPaymentEventPublisherOptions) {
    this.producer = options.producerFactory?.() ?? createProducer(options);
    this.topic = options.topic;
  }

  async onModuleInit(): Promise<void> {
    await this.producer.connect();
    this.connected = true;
    this.logger.log(`Kafka producer connected (topic ${this.topic})`);
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.connected) {
      return;
    }

    await this.producer.disconnect();
    this.connected = false;
  }

  async publish(event: OutboxEvent): Promise<void> {
    await this.producer.send({
      topic: this.topic,
      messages: [
        {
          key: event.merchantId,
          value: JSON.stringify({
            eventId: event.eventId,
            type: event.type,
            occurredAt: event.createdAt.toISOString(),
            data: event.payload,
          }),
          headers: {
            'event-id': event.eventId,
            'event-type': event.type,
            'aggregate-id': event.aggregateId,
          },
        },
      ],
    });
  }
}

function createProducer(
  options: KafkaPaymentEventPublisherOptions,
): KafkaPaymentProducer {
  const kafka = new Kafka({
    clientId: options.clientId,
    brokers: [...options.brokers],
    retry: { initialRetryTime: 200, retries: 5 },
  });

  const producer: Producer = kafka.producer({
    allowAutoTopicCreation: true,
    idempotent: true,
  });

  return producer;
}
