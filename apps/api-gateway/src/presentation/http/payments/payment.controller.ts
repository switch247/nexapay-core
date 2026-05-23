import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import type { ApiKeyEnvironment } from '@nexapay/contracts';
import { encodeCursor } from '@nexapay/contracts';

import {
  CreatePaymentUseCase,
  GetPaymentUseCase,
  ListPaymentsUseCase,
} from '../../../application/use-cases/payments/payment.use-cases';
import type { Payment } from '../../../domain/entities/payment.entity';
import { ValidationError } from '../../../domain/errors/domain-error';
import {
  ApiKeyAuth,
  Public,
  RateLimit,
} from '../../decorators/auth.decorators';
import { CurrentApiKey } from '../../decorators/current-auth.decorator';
import type { ApiKeyPrincipal } from '../../http/principal';
import { parsePageRequest } from '../../../application/services/cursors';
import { CreatePaymentDto, ListPaymentsQueryDto } from './dto/payment.dto';

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

interface PaymentResponse {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly environment: ApiKeyEnvironment;
  readonly status: string;
  readonly amount: string;
  readonly fee: string;
  readonly net: string;
  readonly currency: string;
  readonly ledgerTransactionId: string;
  readonly createdAt: string;
  readonly replayed: boolean;
  readonly description?: string;
  readonly customerReference?: string;
}

/**
 * Machine-facing payment intake. API keys are the only credential: the JWT
 * portal never creates charges, which keeps browser sessions out of the money
 * path.
 */
@RateLimit('machine')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly createPayment: CreatePaymentUseCase,
    private readonly getPayment: GetPaymentUseCase,
    private readonly listPayments: ListPaymentsUseCase,
  ) {}

  @Public()
  @ApiKeyAuth()
  @Post()
  async create(
    @CurrentApiKey() principal: ApiKeyPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreatePaymentDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PaymentResponse> {
    const result = await this.createPayment.execute({
      merchantId: principal.merchantId,
      environment: principal.environment,
      idempotencyKey: requireIdempotencyKey(idempotencyKey),
      amount: body.amount,
      currency: body.currency,
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
      ...(body.customerReference !== undefined
        ? { customerReference: body.customerReference }
        : {}),
      ...(body.metadata !== undefined ? { metadata: body.metadata } : {}),
    });

    response.status(result.replayed ? 200 : 201);

    return toPaymentResponse(result.payment, result.replayed);
  }

  @Public()
  @ApiKeyAuth()
  @Get()
  async list(
    @CurrentApiKey() principal: ApiKeyPrincipal,
    @Query() query: ListPaymentsQueryDto,
  ): Promise<{ data: readonly PaymentResponse[]; nextCursor?: string }> {
    const page = parsePageRequest(query.limit, query.cursor);

    const result = await this.listPayments.execute(
      principal.merchantId,
      principal.environment,
      page,
    );

    return {
      data: result.items.map((payment) => toPaymentResponse(payment, false)),
      ...(result.nextCursor !== undefined
        ? {
            nextCursor: encodeCursor({
              createdAt: result.nextCursor.createdAt.toISOString(),
              id: result.nextCursor.id,
            }),
          }
        : {}),
    };
  }

  @Public()
  @ApiKeyAuth()
  @Get(':paymentId')
  async one(
    @CurrentApiKey() principal: ApiKeyPrincipal,
    @Param('paymentId') paymentId: string,
  ): Promise<PaymentResponse> {
    const payment = await this.getPayment.execute(
      principal.merchantId,
      paymentId,
      principal.environment,
    );

    return toPaymentResponse(payment, false);
  }
}

function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? '';

  if (key.length === 0) {
    throw new ValidationError('Idempotency-Key header is required');
  }

  if (!IDEMPOTENCY_PATTERN.test(key)) {
    throw new ValidationError(
      'Idempotency-Key must be 8-128 characters of [A-Za-z0-9._:-]',
    );
  }

  return key;
}

function toPaymentResponse(
  payment: Payment,
  replayed: boolean,
): PaymentResponse {
  const description = payment.description;
  const customerReference = payment.customerReference;

  return {
    paymentId: payment.paymentId,
    merchantId: payment.merchantId,
    environment: payment.environment,
    status: payment.status,
    amount: payment.amount.toMinorUnits(),
    fee: payment.fee.toMinorUnits(),
    net: payment.net.toMinorUnits(),
    currency: payment.currency,
    ledgerTransactionId: payment.ledgerTransactionId ?? '',
    createdAt: payment.createdAt.toISOString(),
    replayed,
    ...(description !== undefined ? { description } : {}),
    ...(customerReference !== undefined ? { customerReference } : {}),
  };
}
