import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Role, ApiKeyEnvironment } from '@nexapay/contracts';
import type {
  CursorPosition,
  WebhookDelivery,
  WebhookEndpoint,
} from '@nexapay/contracts';

import {
  GetPaymentUseCase,
  ListPaymentsUseCase,
} from '../../../application/use-cases/payments/payment.use-cases';
import type { Payment } from '../../../domain/entities/payment.entity';
import {
  DeletePortalWebhookUseCase,
  ListPortalWebhookDeliveriesUseCase,
  ListPortalWebhooksUseCase,
  RegisterPortalWebhookUseCase,
  ReplayPortalWebhookDeliveryUseCase,
  RotatePortalWebhookSecretUseCase,
} from '../../../application/use-cases/portal/webhook.use-cases';
import { ResetSandboxUseCase } from '../../../application/use-cases/portal/reset-sandbox.use-case';
import { RequireTwoFactor, Roles } from '../../decorators/auth.decorators';
import { CurrentUser } from '../../decorators/current-auth.decorator';
import type { UserPrincipal } from '../../http/principal';
import { parsePageRequest } from '../../../application/services/cursors';

interface RegisterWebhookDto {
  readonly url: string;
  readonly description?: string;
}

interface PortalPaymentResponse {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly environment: string;
  readonly status: string;
  readonly amount: string;
  readonly fee: string;
  readonly net: string;
  readonly currency: string;
  readonly createdAt: string;
}

function toEnvironment(value: string | undefined): ApiKeyEnvironment {
  return value === 'LIVE' ? ApiKeyEnvironment.LIVE : ApiKeyEnvironment.TEST;
}

/**
 * Developer portal endpoints. JWT-authenticated (user sessions), not API-key
 * authenticated. Sensitive operations (webhook management, sandbox reset)
 * require a recent TOTP step-up.
 */
@Controller('portal')
export class PortalController {
  constructor(
    private readonly listPaymentsUseCase: ListPaymentsUseCase,
    private readonly getPaymentUseCase: GetPaymentUseCase,
    private readonly listWebhooksUseCase: ListPortalWebhooksUseCase,
    private readonly registerWebhookUseCase: RegisterPortalWebhookUseCase,
    private readonly deleteWebhookUseCase: DeletePortalWebhookUseCase,
    private readonly rotateWebhookUseCase: RotatePortalWebhookSecretUseCase,
    private readonly listDeliveriesUseCase: ListPortalWebhookDeliveriesUseCase,
    private readonly replayDeliveryUseCase: ReplayPortalWebhookDeliveryUseCase,
    private readonly resetSandboxUseCase: ResetSandboxUseCase,
  ) {}

  @Roles(Role.MERCHANT_OWNER, Role.DEVELOPER, Role.ADMIN)
  @Get('payments')
  async listPaymentsForMerchant(
    @CurrentUser() principal: UserPrincipal,
    @Query() query: { environment?: string; limit?: number; cursor?: string },
  ): Promise<{ data: PortalPaymentResponse[]; nextCursor?: string }> {
    const environment = toEnvironment(query.environment);
    const page = parsePageRequest(query.limit, query.cursor);

    const result = await this.listPaymentsUseCase.execute(
      principal.merchantId,
      environment,
      page,
    );

    return {
      data: result.items.map((payment: Payment) => ({
        paymentId: payment.paymentId,
        merchantId: payment.merchantId,
        environment: payment.environment,
        status: payment.status,
        amount: payment.amount.toMinorUnits(),
        fee: payment.fee.toMinorUnits(),
        net: payment.net.toMinorUnits(),
        currency: payment.currency,
        createdAt: payment.createdAt.toISOString(),
      })),
      ...(result.nextCursor !== undefined
        ? {
            nextCursor: Buffer.from(
              JSON.stringify({
                createdAt: result.nextCursor.createdAt.toISOString(),
                id: result.nextCursor.id,
              }),
              'utf8',
            ).toString('base64url'),
          }
        : {}),
    };
  }

  @Roles(Role.MERCHANT_OWNER, Role.DEVELOPER, Role.ADMIN)
  @Get('payments/:paymentId')
  async getPayment(
    @CurrentUser() principal: UserPrincipal,
    @Param('paymentId') paymentId: string,
    @Query() query: { environment?: string },
  ): Promise<PortalPaymentResponse> {
    const environment = toEnvironment(query.environment);

    const payment = await this.getPaymentUseCase.execute(
      principal.merchantId,
      paymentId,
      environment,
    );

    return {
      paymentId: payment.paymentId,
      merchantId: payment.merchantId,
      environment: payment.environment,
      status: payment.status,
      amount: payment.amount.toMinorUnits(),
      fee: payment.fee.toMinorUnits(),
      net: payment.net.toMinorUnits(),
      currency: payment.currency,
      createdAt: payment.createdAt.toISOString(),
    };
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Get('webhooks')
  async listWebhooks(
    @CurrentUser() principal: UserPrincipal,
  ): Promise<readonly WebhookEndpoint[]> {
    return this.listWebhooksUseCase.execute(principal.merchantId);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post('webhooks')
  async registerWebhook(
    @CurrentUser() principal: UserPrincipal,
    @Body() body: RegisterWebhookDto,
  ): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
    return this.registerWebhookUseCase.execute({
      merchantId: principal.merchantId,
      url: body.url,
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
    });
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Delete('webhooks/:webhookId')
  async deleteWebhook(
    @CurrentUser() principal: UserPrincipal,
    @Param('webhookId') webhookId: string,
  ): Promise<void> {
    await this.deleteWebhookUseCase.execute(principal.merchantId, webhookId);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post('webhooks/:webhookId/rotate-secret')
  async rotateWebhookSecret(
    @CurrentUser() principal: UserPrincipal,
    @Param('webhookId') webhookId: string,
  ): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
    return this.rotateWebhookUseCase.execute(principal.merchantId, webhookId);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Get('webhook-deliveries')
  async listDeliveries(
    @CurrentUser() principal: UserPrincipal,
    @Query() query: { limit?: number; cursor?: string },
  ): Promise<{ data: readonly WebhookDelivery[]; nextCursor?: string }> {
    const page = parsePageRequest(query.limit, query.cursor);

    const cursor: CursorPosition | undefined =
      page.cursor !== undefined
        ? { createdAt: page.cursor.createdAt.toISOString(), id: page.cursor.id }
        : undefined;

    const result = await this.listDeliveriesUseCase.execute(
      principal.merchantId,
      page.limit,
      cursor,
    );

    return {
      data: result.data,
      ...(result.nextCursor !== undefined
        ? { nextCursor: result.nextCursor }
        : {}),
    };
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post('webhook-deliveries/:deliveryId/replay')
  async replayDelivery(
    @CurrentUser() principal: UserPrincipal,
    @Param('deliveryId') deliveryId: string,
  ): Promise<WebhookDelivery> {
    return this.replayDeliveryUseCase.execute(principal.merchantId, deliveryId);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post('sandbox/reset')
  async resetSandboxEndpoint(): Promise<{ ok: boolean }> {
    await this.resetSandboxUseCase.execute();
    return { ok: true };
  }
}
