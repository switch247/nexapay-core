import {
  ApiKeyEnvironment,
  PAYMENT_EVENT_TYPES,
  type PaymentEventEnvelope,
} from '@nexapay/contracts';

import { InvalidEventError } from '../errors/worker-error';

const EVENT_ID = /^[A-Za-z0-9._:-]{8,128}$/;
const MERCHANT_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const RESOURCE_ID = /^[A-Za-z0-9._:-]{8,64}$/;
const CURRENCY = /^[A-Z]{3}$/;
const MINOR_UNITS = /^\d{1,19}$/;

/**
 * Validates an untrusted payment event. Kafka payloads and the internal replay
 * endpoint share this parser, so a malformed message is rejected before it can
 * move money or enqueue a webhook.
 */
export function parsePaymentEvent(value: unknown): PaymentEventEnvelope {
  const candidate = typeof value === 'string' ? parseJson(value) : value;
  const envelope = requireRecord(candidate, 'event');
  const data = requireRecord(envelope['data'], 'event.data');

  const eventId = requireString(envelope, 'eventId');
  if (!EVENT_ID.test(eventId)) {
    throw new InvalidEventError('eventId is malformed');
  }

  if (envelope['type'] !== PAYMENT_EVENT_TYPES.SUCCEEDED) {
    throw new InvalidEventError(
      `Unsupported event type "${String(envelope['type'])}"`,
    );
  }

  const occurredAt = requireTimestamp(envelope, 'occurredAt');
  const paymentId = requireString(data, 'paymentId');
  const merchantId = requireString(data, 'merchantId');
  const currency = requireString(data, 'currency');
  const ledgerTransactionId = requireString(data, 'ledgerTransactionId');

  if (!RESOURCE_ID.test(paymentId)) {
    throw new InvalidEventError('paymentId is malformed');
  }

  if (!MERCHANT_ID.test(merchantId)) {
    throw new InvalidEventError('merchantId is malformed');
  }

  if (!CURRENCY.test(currency)) {
    throw new InvalidEventError('currency must be a 3-letter ISO code');
  }

  if (ledgerTransactionId.trim().length === 0) {
    throw new InvalidEventError('ledgerTransactionId is required');
  }

  const amount = requireMinorUnits(data, 'amount');
  const fee = requireMinorUnits(data, 'fee');
  const net = requireMinorUnits(data, 'net');
  const environment = data['environment'];

  if (BigInt(amount) !== BigInt(fee) + BigInt(net)) {
    throw new InvalidEventError('amount must equal fee + net');
  }

  if (BigInt(amount) <= 0n || BigInt(net) <= 0n) {
    throw new InvalidEventError('amount and net must be positive');
  }

  return {
    eventId,
    type: PAYMENT_EVENT_TYPES.SUCCEEDED,
    occurredAt,
    data: {
      paymentId,
      merchantId,
      amount,
      fee,
      net,
      currency,
      ledgerTransactionId,
      createdAt: requireTimestamp(data, 'createdAt'),
      ...(environment === ApiKeyEnvironment.TEST ||
      environment === ApiKeyEnvironment.LIVE
        ? { environment }
        : {}),
    },
  };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new InvalidEventError('Event payload is not valid JSON');
  }
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidEventError(`${label} must be an object`);
  }

  return value as Record<string, unknown>;
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];

  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new InvalidEventError(`${key} is required`);
  }

  return value;
}

function requireTimestamp(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = requireString(record, key);

  if (Number.isNaN(Date.parse(value))) {
    throw new InvalidEventError(`${key} must be an ISO-8601 timestamp`);
  }

  return value;
}

function requireMinorUnits(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = record[key];

  if (typeof value !== 'string' || !MINOR_UNITS.test(value)) {
    throw new InvalidEventError(
      `${key} must be a non-negative integer string of minor units`,
    );
  }

  return value;
}
