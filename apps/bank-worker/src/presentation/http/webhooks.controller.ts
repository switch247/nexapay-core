import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import type { WebhookDelivery, WebhookEndpoint } from '@nexapay/contracts';

import {
  DeleteWebhookUseCase,
  ListWebhookDeliveriesUseCase,
  ListWebhooksUseCase,
  RegisterWebhookUseCase,
  ReplayWebhookDeliveryUseCase,
  RotateWebhookSecretUseCase,
} from '../../application/use-cases/webhooks.use-cases';
import {
  DeliveryParamDto,
  ListDeliveriesQueryDto,
  ListWebhooksQueryDto,
  RegisterWebhookDto,
  WebhookParamDto,
} from './dto/webhook.dto';
import { deliveryResponse, webhookResponse } from './serializers';

interface WebhookWithSecret {
  readonly endpoint: WebhookEndpoint;
  readonly secret: string;
}

/** Merchant webhook configuration, delivery log and replay. */
@Controller('worker')
export class WebhooksController {
  constructor(
    private readonly register: RegisterWebhookUseCase,
    private readonly listWebhooks: ListWebhooksUseCase,
    private readonly deleteWebhook: DeleteWebhookUseCase,
    private readonly rotateSecret: RotateWebhookSecretUseCase,
    private readonly listDeliveries: ListWebhookDeliveriesUseCase,
    private readonly replayDelivery: ReplayWebhookDeliveryUseCase,
  ) {}

  @Post('webhooks')
  async create(@Body() dto: RegisterWebhookDto): Promise<WebhookWithSecret> {
    const created = await this.register.execute({
      merchantId: dto.merchantId,
      url: dto.url,
      ...(dto.description !== undefined
        ? { description: dto.description }
        : {}),
    });

    return {
      endpoint: webhookResponse(created.endpoint),
      secret: created.secret,
    };
  }

  @Get('webhooks')
  async list(
    @Query() query: ListWebhooksQueryDto,
  ): Promise<readonly WebhookEndpoint[]> {
    const endpoints = await this.listWebhooks.execute(query.merchantId);
    return endpoints.map(webhookResponse);
  }

  @Delete('webhooks/:merchantId/:webhookId')
  @HttpCode(204)
  async remove(@Param() params: WebhookParamDto): Promise<void> {
    await this.deleteWebhook.execute(params.merchantId, params.webhookId);
  }

  @Post('webhooks/:merchantId/:webhookId/rotate-secret')
  @HttpCode(200)
  async rotate(@Param() params: WebhookParamDto): Promise<WebhookWithSecret> {
    const rotated = await this.rotateSecret.execute(
      params.merchantId,
      params.webhookId,
    );

    return {
      endpoint: webhookResponse(rotated.endpoint),
      secret: rotated.secret,
    };
  }

  @Get('webhook-deliveries')
  async deliveries(
    @Query() query: ListDeliveriesQueryDto,
  ): Promise<readonly WebhookDelivery[]> {
    const deliveries = await this.listDeliveries.execute(
      query.merchantId,
      query.limit,
    );

    return deliveries.map(deliveryResponse);
  }

  @Post('webhook-deliveries/:merchantId/:deliveryId/replay')
  @HttpCode(200)
  async replay(@Param() params: DeliveryParamDto): Promise<WebhookDelivery> {
    return deliveryResponse(
      await this.replayDelivery.execute(params.merchantId, params.deliveryId),
    );
  }
}
