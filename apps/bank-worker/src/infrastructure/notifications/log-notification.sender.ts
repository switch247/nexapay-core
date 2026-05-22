import { Injectable, Logger } from '@nestjs/common';

import type {
  NotificationSender,
  SettlementNotification,
} from '../../domain/ports/notifications';

/**
 * Sandbox notification adapter: writes a structured line instead of calling an
 * email/SMS provider. Binding a real provider only replaces this class.
 */
@Injectable()
export class LogNotificationSender implements NotificationSender {
  private readonly logger = new Logger('MerchantNotification');

  async send(notification: SettlementNotification): Promise<void> {
    this.logger.log(
      `${notification.kind} merchant=${notification.merchantId} ` +
        `payment=${notification.paymentId} settlement=${notification.settlementId} ` +
        `amount=${notification.amount} ${notification.currency}` +
        (notification.bankReference !== undefined
          ? ` bankReference=${notification.bankReference}`
          : '') +
        (notification.reason !== undefined
          ? ` reason=${notification.reason}`
          : ''),
    );
  }
}
