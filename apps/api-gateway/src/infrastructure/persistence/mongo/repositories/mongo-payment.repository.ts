import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { Payment } from '../../../../domain/entities/payment.entity';
import type { PaymentRepository } from '../../../../domain/ports/payments';
import { Money } from '../../../../domain/value-objects/money';
import { isDuplicateKeyError } from '../mongo-errors';
import { PaymentRecord } from '../schemas/payment.schema';

function toEntity(record: PaymentRecord): Payment {
  const description = record.description ?? undefined;
  const customerReference = record.customerReference ?? undefined;

  return Payment.rehydrate({
    paymentId: record.paymentId,
    merchantId: record.merchantId,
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
  ): Promise<Payment | null> {
    const record = await this.model
      .findOne({ merchantId, paymentId })
      .lean<PaymentRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async findByIdempotencyKey(
    merchantId: string,
    idempotencyKey: string,
  ): Promise<Payment | null> {
    const record = await this.model
      .findOne({ merchantId, idempotencyKey })
      .lean<PaymentRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async listByMerchant(merchantId: string, limit: number): Promise<Payment[]> {
    const records = await this.model
      .find({ merchantId })
      .sort({ createdAt: -1, paymentId: -1 })
      .limit(limit)
      .lean<PaymentRecord[]>()
      .exec();

    return records.map(toEntity);
  }
}
