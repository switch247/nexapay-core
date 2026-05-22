import { WebhookDeliveryStatus } from '@nexapay/contracts';

import { ValidationError } from '../errors/worker-error';

export interface WebhookDeliveryProps {
  readonly deliveryId: string;
  readonly merchantId: string;
  readonly webhookId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly url: string;
  /** Serialised exactly as it will be signed and sent. */
  readonly payload: string;
  readonly status: WebhookDeliveryStatus;
  readonly attempts: number;
  readonly nextAttemptAt: Date;
  readonly lastStatusCode?: number;
  readonly lastError?: string;
  readonly lockedUntil?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateWebhookDeliveryInput {
  readonly deliveryId: string;
  readonly merchantId: string;
  readonly webhookId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly url: string;
  readonly payload: string;
  readonly now: Date;
}

export interface DeliveryFailureInput {
  readonly statusCode?: number;
  readonly error: string;
  readonly now: Date;
  readonly maxAttempts: number;
  readonly backoffMs: number;
}

/**
 * A webhook delivery is immutable in its destination and payload; only the
 * attempt bookkeeping changes. After `maxAttempts` failures it becomes
 * `DEAD_LETTER` and can be replayed by an operator.
 */
export class WebhookDelivery {
  private constructor(private readonly props: WebhookDeliveryProps) {}

  static create(input: CreateWebhookDeliveryInput): WebhookDelivery {
    if (input.deliveryId.trim().length === 0) {
      throw new ValidationError('deliveryId is required');
    }

    if (input.url.trim().length === 0) {
      throw new ValidationError('Webhook URL is required');
    }

    return new WebhookDelivery({
      deliveryId: input.deliveryId,
      merchantId: input.merchantId,
      webhookId: input.webhookId,
      eventId: input.eventId,
      eventType: input.eventType,
      url: input.url,
      payload: input.payload,
      status: WebhookDeliveryStatus.PENDING,
      attempts: 0,
      nextAttemptAt: input.now,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: WebhookDeliveryProps): WebhookDelivery {
    return new WebhookDelivery(props);
  }

  markSucceeded(statusCode: number, now: Date): WebhookDelivery {
    return new WebhookDelivery({
      ...this.props,
      status: WebhookDeliveryStatus.SUCCEEDED,
      attempts: this.props.attempts + 1,
      lastStatusCode: statusCode,
      lastError: undefined,
      lockedUntil: undefined,
      updatedAt: now,
    });
  }

  markFailed(input: DeliveryFailureInput): WebhookDelivery {
    const attempts = this.props.attempts + 1;
    const exhausted = attempts >= input.maxAttempts;

    return new WebhookDelivery({
      ...this.props,
      status: exhausted
        ? WebhookDeliveryStatus.DEAD_LETTER
        : WebhookDeliveryStatus.PENDING,
      attempts,
      nextAttemptAt: new Date(input.now.getTime() + input.backoffMs),
      ...(input.statusCode !== undefined
        ? { lastStatusCode: input.statusCode }
        : {}),
      lastError: input.error.slice(0, 500),
      lockedUntil: undefined,
      updatedAt: input.now,
    });
  }

  /** Operator replay: the next dispatcher tick retries immediately. */
  replay(now: Date): WebhookDelivery {
    return new WebhookDelivery({
      ...this.props,
      status: WebhookDeliveryStatus.PENDING,
      attempts: 0,
      nextAttemptAt: now,
      lastStatusCode: undefined,
      lastError: undefined,
      lockedUntil: undefined,
      updatedAt: now,
    });
  }

  get deliveryId(): string {
    return this.props.deliveryId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get webhookId(): string {
    return this.props.webhookId;
  }

  get eventId(): string {
    return this.props.eventId;
  }

  get eventType(): string {
    return this.props.eventType;
  }

  get url(): string {
    return this.props.url;
  }

  get payload(): string {
    return this.props.payload;
  }

  get status(): WebhookDeliveryStatus {
    return this.props.status;
  }

  get attempts(): number {
    return this.props.attempts;
  }

  get nextAttemptAt(): Date {
    return this.props.nextAttemptAt;
  }

  get lastStatusCode(): number | undefined {
    return this.props.lastStatusCode;
  }

  get lastError(): string | undefined {
    return this.props.lastError;
  }

  get lockedUntil(): Date | undefined {
    return this.props.lockedUntil;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  toProps(): WebhookDeliveryProps {
    return this.props;
  }
}
