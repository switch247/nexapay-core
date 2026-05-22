import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import {
  computeWebhookSignature,
  formatWebhookSignature,
  WEBHOOK_ATTEMPT_HEADER,
  WEBHOOK_DELIVERY_ID_HEADER,
  WEBHOOK_EVENT_ID_HEADER,
  WEBHOOK_EVENT_TYPE_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from '@nexapay/contracts';

import type { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import {
  CLOCK,
  WEBHOOK_DELIVERY_REPOSITORY,
  WEBHOOK_ENDPOINT_REPOSITORY,
  WEBHOOK_SENDER,
  type Clock,
} from '../../domain/ports/tokens';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRepository,
  WebhookSender,
} from '../../domain/ports/webhooks';
import { deriveWebhookSecret } from '../../domain/services/webhook-secret';

export interface WebhookDispatcherOptions {
  readonly enabled: boolean;
  readonly intervalMs: number;
  readonly batchSize: number;
  readonly maxAttempts: number;
  readonly baseBackoffMs: number;
  readonly maxBackoffMs: number;
  readonly leaseMs: number;
  readonly masterSecret: string;
}

/**
 * Retries due webhook deliveries with exponential backoff. Deliveries are
 * leased before sending, so two dispatcher instances never send the same
 * attempt; an expired lease (crashed sender) becomes claimable again.
 */
@Injectable()
export class WebhookDispatcher
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private readonly logger = new Logger(WebhookDispatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private stopped = false;
  private current: Promise<number> | null = null;

  constructor(
    @Inject(WEBHOOK_DELIVERY_REPOSITORY)
    private readonly deliveries: WebhookDeliveryRepository,
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly endpoints: WebhookEndpointRepository,
    @Inject(WEBHOOK_SENDER) private readonly sender: WebhookSender,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly options: WebhookDispatcherOptions,
  ) {}

  onModuleInit(): void {
    if (!this.options.enabled) {
      this.logger.log('Webhook dispatcher disabled');
      return;
    }

    this.timer = setInterval(() => {
      if (this.stopped || this.inFlight) {
        return;
      }

      const batch = this.dispatchDue();
      this.current = batch;
      void batch.finally(() => {
        if (this.current === batch) {
          this.current = null;
        }
      });
    }, this.options.intervalMs);
    // Never keep a process (or a Jest run) alive just for the dispatcher.
    this.timer.unref();
  }

  /**
   * `onModuleDestroy` runs before the Mongoose connection closes, so the timer
   * and any in-flight query are drained while the database is still reachable.
   * `onApplicationShutdown` is a second, idempotent safety net.
   */
  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async stop(): Promise<void> {
    if (this.stopped) {
      return;
    }

    this.stopped = true;

    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.current !== null) {
      await this.current;
    }
  }

  /** Sends one batch of due deliveries; returns how many were attempted. */
  async dispatchDue(): Promise<number> {
    if (this.stopped || this.inFlight) {
      return 0;
    }

    this.inFlight = true;

    try {
      const now = this.clock.now();
      const due = await this.deliveries.claimDue(
        now,
        this.options.batchSize,
        this.options.leaseMs,
      );

      for (const delivery of due) {
        await this.deliver(delivery);
      }

      return due.length;
    } catch (error) {
      if (!this.stopped) {
        this.logger.error(
          'Webhook dispatcher could not claim deliveries',
          error instanceof Error ? error.stack : String(error),
        );
      }
      return 0;
    } finally {
      this.inFlight = false;
    }
  }

  private async deliver(delivery: WebhookDelivery): Promise<void> {
    const endpoint = await this.endpoints.findById(
      delivery.merchantId,
      delivery.webhookId,
    );

    if (endpoint === null) {
      // The merchant deleted the endpoint while deliveries were in flight.
      // There is nothing to retry, so park the row immediately.
      await this.saveFailure(delivery, {
        error: 'Webhook endpoint no longer exists',
        maxAttempts: 1,
      });
      return;
    }

    const now = this.clock.now();
    const timestamp = Math.floor(now.getTime() / 1000);
    const secret = deriveWebhookSecret(
      this.options.masterSecret,
      endpoint.merchantId,
      endpoint.webhookId,
      endpoint.secretVersion,
    );
    const signature = computeWebhookSignature(
      secret,
      timestamp,
      delivery.payload,
    );

    try {
      const result = await this.sender.send({
        url: delivery.url,
        body: delivery.payload,
        headers: {
          'content-type': 'application/json',
          'user-agent': 'nexapay-webhooks/1',
          [WEBHOOK_SIGNATURE_HEADER]: formatWebhookSignature(
            timestamp,
            signature,
          ),
          [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
          [WEBHOOK_EVENT_ID_HEADER]: delivery.eventId,
          [WEBHOOK_EVENT_TYPE_HEADER]: delivery.eventType,
          [WEBHOOK_DELIVERY_ID_HEADER]: delivery.deliveryId,
          [WEBHOOK_ATTEMPT_HEADER]: String(delivery.attempts + 1),
        },
      });

      if (result.ok) {
        await this.deliveries.save(
          delivery.markSucceeded(result.statusCode, this.clock.now()),
        );
        return;
      }

      await this.saveFailure(delivery, {
        statusCode: result.statusCode,
        error: `Endpoint answered ${result.statusCode}`,
      });
    } catch (error) {
      await this.saveFailure(delivery, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async saveFailure(
    delivery: WebhookDelivery,
    failure: {
      readonly statusCode?: number;
      readonly error: string;
      readonly maxAttempts?: number;
    },
  ): Promise<void> {
    const attempts = failure.maxAttempts ?? this.options.maxAttempts;
    const backoffMs = Math.min(
      this.options.baseBackoffMs * 2 ** delivery.attempts,
      this.options.maxBackoffMs,
    );

    await this.deliveries.save(
      delivery.markFailed({
        ...(failure.statusCode !== undefined
          ? { statusCode: failure.statusCode }
          : {}),
        error: failure.error,
        now: this.clock.now(),
        maxAttempts: attempts,
        backoffMs,
      }),
    );
  }
}
