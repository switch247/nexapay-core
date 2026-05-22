import type {
  PayoutAccount,
  Settlement as SettlementContract,
  WebhookDelivery as WebhookDeliveryContract,
  WebhookEndpoint,
} from '@nexapay/contracts';

import type { Settlement } from '../../domain/entities/settlement.entity';
import type { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import type { WebhookEndpointRecord } from '../../domain/ports/webhooks';

export function settlementResponse(settlement: Settlement): SettlementContract {
  return {
    settlementId: settlement.settlementId,
    paymentId: settlement.paymentId,
    merchantId: settlement.merchantId,
    amount: settlement.amount,
    currency: settlement.currency,
    status: settlement.status,
    ...(settlement.ledgerTransactionId !== undefined
      ? { ledgerTransactionId: settlement.ledgerTransactionId }
      : {}),
    ...(settlement.bankTransferId !== undefined
      ? { bankTransferId: settlement.bankTransferId }
      : {}),
    ...(settlement.bankReference !== undefined
      ? { bankReference: settlement.bankReference }
      : {}),
    ...(settlement.failureCode !== undefined
      ? { failureCode: settlement.failureCode }
      : {}),
    ...(settlement.failureReason !== undefined
      ? { failureReason: settlement.failureReason }
      : {}),
    attempts: settlement.attempts,
    createdAt: settlement.createdAt.toISOString(),
    updatedAt: settlement.updatedAt.toISOString(),
  };
}

export function webhookResponse(
  endpoint: WebhookEndpointRecord,
): WebhookEndpoint {
  return {
    webhookId: endpoint.webhookId,
    merchantId: endpoint.merchantId,
    url: endpoint.url,
    ...(endpoint.description !== undefined
      ? { description: endpoint.description }
      : {}),
    active: endpoint.active,
    secretVersion: endpoint.secretVersion,
    createdAt: endpoint.createdAt.toISOString(),
    updatedAt: endpoint.updatedAt.toISOString(),
  };
}

export function deliveryResponse(
  delivery: WebhookDelivery,
): WebhookDeliveryContract {
  return {
    deliveryId: delivery.deliveryId,
    merchantId: delivery.merchantId,
    webhookId: delivery.webhookId,
    eventId: delivery.eventId,
    eventType: delivery.eventType,
    status: delivery.status,
    attempts: delivery.attempts,
    nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    ...(delivery.lastStatusCode !== undefined
      ? { lastStatusCode: delivery.lastStatusCode }
      : {}),
    ...(delivery.lastError !== undefined
      ? { lastError: delivery.lastError }
      : {}),
    createdAt: delivery.createdAt.toISOString(),
    updatedAt: delivery.updatedAt.toISOString(),
  };
}

export function payoutAccountResponse(account: PayoutAccount): PayoutAccount {
  return account;
}
