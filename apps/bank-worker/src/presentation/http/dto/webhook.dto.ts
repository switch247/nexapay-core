import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

import { DELIVERY_ID, MERCHANT_ID, WEBHOOK_ID } from './settlement.dto';

export class RegisterWebhookDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @Length(1, 2_048)
  url!: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  description?: string;
}

export class ListWebhooksQueryDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;
}

export class WebhookParamDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @Matches(WEBHOOK_ID)
  webhookId!: string;
}

export class ListDeliveriesQueryDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class DeliveryParamDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @Matches(DELIVERY_ID)
  deliveryId!: string;
}
