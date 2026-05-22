import type { PaymentEventConsumer } from '../../domain/ports/events';

/**
 * Default consumer when Kafka is disabled. The internal HTTP ingest endpoint
 * still exercises the full settlement pipeline, which keeps local development
 * and e2e runs broker-free.
 */
export class NoopPaymentEventConsumer implements PaymentEventConsumer {
  async start(): Promise<void> {
    return Promise.resolve();
  }

  async stop(): Promise<void> {
    return Promise.resolve();
  }
}
