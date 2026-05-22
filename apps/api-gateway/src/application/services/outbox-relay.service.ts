import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';

import type {
  OutboxEvent,
  OutboxRepository,
  PaymentEventPublisher,
} from '../../domain/ports/payments';
import {
  CLOCK,
  OUTBOX_REPOSITORY,
  PAYMENT_EVENT_PUBLISHER,
  type Clock,
} from '../../domain/ports/tokens';

export interface OutboxRelayOptions {
  readonly enabled: boolean;
  readonly intervalMs: number;
  readonly batchSize: number;
}

/**
 * Drains the transactional outbox on a timer. The payment path still attempts
 * an inline publish so the happy path is immediate; this relay is the safety
 * net for broker outages, crashes between commit and publish, and rows written
 * by older processes.
 *
 * A row is marked published only after `publish` resolves. A broker failure
 * stops the batch instead of skipping ahead, so per-merchant ordering is kept.
 */
@Injectable()
export class OutboxRelay implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;

  constructor(
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox: OutboxRepository,
    @Inject(PAYMENT_EVENT_PUBLISHER)
    private readonly publisher: PaymentEventPublisher,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly options: OutboxRelayOptions,
  ) {}

  onModuleInit(): void {
    if (!this.options.enabled) {
      this.logger.log('Outbox relay disabled');
      return;
    }

    this.timer = setInterval(() => {
      void this.runOnce();
    }, this.options.intervalMs);
    // Never keep a process (or a Jest run) alive just for the relay.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Publishes one batch; returns how many rows reached the broker. */
  async runOnce(): Promise<number> {
    if (this.inFlight) {
      return 0;
    }

    this.inFlight = true;

    try {
      const pending = await this.outbox.listPending(this.options.batchSize);
      let published = 0;

      for (const event of pending) {
        if (!(await this.publishOne(event))) {
          break;
        }

        published += 1;
      }

      return published;
    } catch (error) {
      this.logger.error(
        'Outbox relay could not read pending events',
        error instanceof Error ? error.stack : String(error),
      );
      return 0;
    } finally {
      this.inFlight = false;
    }
  }

  private async publishOne(event: OutboxEvent): Promise<boolean> {
    try {
      await this.publisher.publish(event);
      await this.outbox.markPublished(event.eventId, this.clock.now());
      return true;
    } catch (error) {
      this.logger.warn(
        `Outbox event ${event.eventId} is still pending: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }
}
