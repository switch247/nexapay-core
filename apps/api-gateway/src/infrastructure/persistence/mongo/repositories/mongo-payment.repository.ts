import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { ApiKeyEnvironment } from '@nexapay/contracts';

import { Payment } from '../../../../domain/entities/payment.entity';
import type { PaymentRepository } from '../../../../domain/ports/payments';
import type {
  PageRequest,
  PageResult,
} from '../../../../domain/ports/pagination';
import { Money } from '../../../../domain/value-objects/money';
import { isDuplicateKeyError } from '../mongo-errors';
import { PaymentRecord } from '../schemas/payment.schema';

function toEntity(record: PaymentRecord): Payment {
  const description = record.description ?? undefined;
  const customerReference = record.customerReference ?? undefined;
  const environment = record.environment ?? ApiKeyEnvironment.LIVE;

  return Payment.rehydrate({
    paymentId: record.paymentId,
    merchantId: record.merchantId,
    environment,
    amount: Money.fromMinor(BigInt(record.amount), record.currency),
    fee: Money.fromMinor(BigInt(record.fee), record.currency),
    net: Money.fromMinor(BigInt(record.net), record.currency),
    currency: record.currency,
    status: record.status,
    idempotencyKey: record.idempotencyKey,
    requestHash: record.requestHash,
    ledgerTransactionId: record.ledgerTransactionId,
    metadata: record.metadata ?? {},
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(description !== undefined ? { description } : {}),
    ...(customerReference !== undefined ? { customerReference } : {}),
  });
}

function cursorFilter(cursor: { createdAt: Date; id: string }) {
  return {
    $or: [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, paymentId: { $lt: cursor.id } },
    ],
  };
}

@Injectable()
export class MongoPaymentRepository implements PaymentRepository {
  constructor(
    @InjectModel(PaymentRecord.name)
    private readonly model: Model<PaymentRecord>,
  ) {}

  async create(payment: Payment): Promise<boolean> {
    const props = payment.toProps();

    try {
      await this.model.create({
        paymentId: props.paymentId,
        merchantId: props.merchantId,
        environment: props.environment,
        amount: props.amount.toMinorUnits(),
        fee: props.fee.toMinorUnits(),
        net: props.net.toMinorUnits(),
        currency: props.currency,
        status: props.status,
        idempotencyKey: props.idempotencyKey,
        requestHash: props.requestHash,
        ledgerTransactionId: props.ledgerTransactionId ?? '',
        metadata: props.metadata,
        createdAt: props.createdAt,
        updatedAt: props.updatedAt,
        ...(props.description !== undefined
          ? { description: props.description }
          : {}),
        ...(props.customerReference !== undefined
          ? { customerReference: props.customerReference }
          : {}),
      });

      return true;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return false;
      }

      throw error;
    }
  }

  async findById(
    merchantId: string,
    paymentId: string,
    environment: ApiKeyEnvironment,
  ): Promise<Payment | null> {
    const record = await this.model
      .findOne({ merchantId, paymentId, environment })
      .lean<PaymentRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async findByIdempotencyKey(
    merchantId: string,
    environment: ApiKeyEnvironment,
    idempotencyKey: string,
  ): Promise<Payment | null> {
    const record = await this.model
      .findOne({ merchantId, environment, idempotencyKey })
      .lean<PaymentRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async listByMerchant(
    merchantId: string,
    environment: ApiKeyEnvironment,
    page: PageRequest,
  ): Promise<PageResult<Payment>> {
    const filter: Record<string, unknown> = { merchantId, environment };

    if (page.cursor !== undefined) {
      Object.assign(filter, cursorFilter(page.cursor));
    }

    // Fetch one extra to detect whether there is a next page.
    const limit = page.limit + 1;

    const records = await this.model
      .find(filter)
      .sort({ createdAt: -1, paymentId: -1 })
      .limit(limit)
      .lean<PaymentRecord[]>()
      .exec();

    const hasMore = records.length > page.limit;
    const items = hasMore ? records.slice(0, -1) : records;

    let nextCursor: { createdAt: Date; id: string } | undefined;

    if (hasMore) {
      const last = items[items.length - 1]!;
      nextCursor = {
        createdAt: last.createdAt,
        id: last.paymentId,
      };
    }

    return {
      items: items.map(toEntity),
      ...(nextCursor !== undefined ? { nextCursor } : {}),
    };
  }

  async countByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number> {
    return this.model.countDocuments({ merchantId, environment }).exec();
  }

  async deleteByEnvironment(
    merchantId: string,
    environment: ApiKeyEnvironment,
  ): Promise<number> {
    const result = await this.model
      .deleteMany({ merchantId, environment })
      .exec();

    return result.deletedCount ?? 0;
  }
}
