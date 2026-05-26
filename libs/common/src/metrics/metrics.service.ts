import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import { MetricsRegistry } from './registry';

/**
 * NestJS injectable wrapper around `MetricsRegistry`. Pre-registers the
 * platform's standard metrics so every service records the same set:
 * HTTP requests, payments, ledger postings, bank errors, outbox lag,
 * consumer lag.
 */
@Injectable()
export class MetricsService {
  private readonly registry: MetricsRegistry;

  // HTTP metrics
  readonly httpRequestsTotal: (labels: {
    method: string;
    route: string;
    status: string;
  }) => void;
  readonly httpRequestDuration: (
    value: number,
    labels: {
      method: string;
      route: string;
    },
  ) => void;

  // Payment metrics
  readonly paymentsTotal: (labels: {
    outcome: string;
    environment: string;
  }) => void;
  readonly paymentAmountTotal: (
    value: number,
    labels: {
      currency: string;
      environment: string;
    },
  ) => void;

  // Ledger metrics
  readonly ledgerPostingsTotal: (labels: { outcome: string }) => void;
  readonly ledgerErrorsTotal: (labels: { code: string }) => void;

  // Bank metrics
  readonly bankErrorsTotal: (labels: { code: string }) => void;

  // Outbox metrics
  readonly outboxLag: {
    set: (value: number) => void;
    inc: () => void;
    dec: () => void;
  };
  readonly outboxPublishedTotal: () => void;
  readonly outboxFailedTotal: () => void;

  // Consumer metrics
  readonly consumerLag: {
    set: (value: number) => void;
    inc: () => void;
    dec: () => void;
  };
  readonly consumerProcessedTotal: () => void;
  readonly consumerDlqTotal: () => void;

  constructor(config: ConfigService<Env, true>) {
    const serviceName = config.get('SERVICE_NAME', { infer: true });
    const environment = config.get('NODE_ENV', { infer: true });
    this.registry = new MetricsRegistry(serviceName, environment);

    this.httpRequestsTotal = this.registry.counter(
      'http_requests_total',
      'Total HTTP requests by method, route and status',
      ['method', 'route', 'status'],
    );
    this.httpRequestDuration = this.registry.histogram(
      'http_request_duration_ms',
      'HTTP request duration in milliseconds',
      [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
      ['method', 'route'],
    );

    this.paymentsTotal = this.registry.counter(
      'payments_total',
      'Total payments by outcome and environment',
      ['outcome', 'environment'],
    );
    this.paymentAmountTotal = this.registry.histogram(
      'payment_amount_minor_units',
      'Payment amount in minor units',
      [1000, 10000, 100000, 1000000],
      ['currency', 'environment'],
    );

    this.ledgerPostingsTotal = this.registry.counter(
      'ledger_postings_total',
      'Total ledger postings by outcome',
      ['outcome'],
    );
    this.ledgerErrorsTotal = this.registry.counter(
      'ledger_errors_total',
      'Total ledger errors by code',
      ['code'],
    );

    this.bankErrorsTotal = this.registry.counter(
      'bank_errors_total',
      'Total bank errors by code',
      ['code'],
    );

    this.outboxLag = this.registry.gauge('outbox_lag', 'Pending outbox events');
    this.outboxPublishedTotal = this.registry.counter(
      'outbox_published_total',
      'Total outbox events published',
    );
    this.outboxFailedTotal = this.registry.counter(
      'outbox_failed_total',
      'Total outbox publish failures',
    );

    this.consumerLag = this.registry.gauge(
      'consumer_lag',
      'Kafka consumer lag in messages',
    );
    this.consumerProcessedTotal = this.registry.counter(
      'consumer_processed_total',
      'Total consumer messages processed',
    );
    this.consumerDlqTotal = this.registry.counter(
      'consumer_dlq_total',
      'Total consumer messages dead-lettered',
    );
  }

  /** Emit the OpenMetrics text format for scraping. */
  render(): string {
    return this.registry.render();
  }
}
