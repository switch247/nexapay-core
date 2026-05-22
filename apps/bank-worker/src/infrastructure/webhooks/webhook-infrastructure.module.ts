import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import {
  CLOCK,
  NOTIFICATION_SENDER,
  WEBHOOK_SENDER,
} from '../../domain/ports/tokens';
import { LogNotificationSender } from '../notifications/log-notification.sender';
import { SystemClock } from '../time/system-clock';
import { HttpWebhookSender } from './http-webhook.sender';

/** Outbound adapters for merchant webhooks, notifications and time. */
@Module({
  providers: [
    {
      provide: WEBHOOK_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new HttpWebhookSender({
          timeoutMs: config.get('WEBHOOK_TIMEOUT_MS', { infer: true }),
        }),
    },
    { provide: NOTIFICATION_SENDER, useClass: LogNotificationSender },
    { provide: CLOCK, useClass: SystemClock },
  ],
  exports: [WEBHOOK_SENDER, NOTIFICATION_SENDER, CLOCK],
})
export class WebhookInfrastructureModule {}
