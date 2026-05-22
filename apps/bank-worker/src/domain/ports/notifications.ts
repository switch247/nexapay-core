export type SettlementNotificationKind =
  'settlement.completed' | 'settlement.failed';

export interface SettlementNotification {
  readonly kind: SettlementNotificationKind;
  readonly merchantId: string;
  readonly paymentId: string;
  readonly settlementId: string;
  readonly amount: string;
  readonly currency: string;
  readonly bankReference?: string;
  readonly reason?: string;
}

/**
 * Merchant notifications (email/SMS/push) behind a port. The sandbox ships a
 * logging adapter; a real provider is a one-line binding change.
 */
export interface NotificationSender {
  send(notification: SettlementNotification): Promise<void>;
}
