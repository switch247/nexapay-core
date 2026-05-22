import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { Settlement } from '../../../../domain/entities/settlement.entity';
import type { SettlementRepository } from '../../../../domain/ports/settlement';
import { isDuplicateKeyError } from '../mongo-errors';
import { SettlementRecord } from '../schemas/settlement.schema';

function toRecord(settlement: Settlement): SettlementRecord {
  return { ...settlement.toProps() } as SettlementRecord;
}

function toEntity(record: SettlementRecord): Settlement {
  return Settlement.rehydrate({
    settlementId: record.settlementId,
    paymentId: record.paymentId,
    merchantId: record.merchantId,
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    ...(record.ledgerTransactionId !== undefined
      ? { ledgerTransactionId: record.ledgerTransactionId }
      : {}),
    ...(record.bankTransferId !== undefined
      ? { bankTransferId: record.bankTransferId }
      : {}),
    ...(record.bankReference !== undefined
      ? { bankReference: record.bankReference }
      : {}),
    ...(record.failureCode !== undefined
      ? { failureCode: record.failureCode }
      : {}),
    ...(record.failureReason !== undefined
      ? { failureReason: record.failureReason }
      : {}),
    attempts: record.attempts,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

@Injectable()
export class MongoSettlementRepository implements SettlementRepository {
  constructor(
    @InjectModel(SettlementRecord.name)
    private readonly model: Model<SettlementRecord>,
  ) {}

  async createIfAbsent(settlement: Settlement): Promise<Settlement> {
    try {
      await this.model.create(toRecord(settlement));
      return settlement;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existing = await this.findByPaymentId(
          settlement.merchantId,
          settlement.paymentId,
        );

        if (existing !== null) {
          return existing;
        }
      }

      throw error;
    }
  }

  async save(settlement: Settlement): Promise<void> {
    const props = settlement.toProps();

    await this.model
      .updateOne(
        { settlementId: props.settlementId },
        {
          $set: {
            ...props,
            ledgerTransactionId: props.ledgerTransactionId ?? null,
            bankTransferId: props.bankTransferId ?? null,
            bankReference: props.bankReference ?? null,
            failureCode: props.failureCode ?? null,
            failureReason: props.failureReason ?? null,
          },
        },
      )
      .exec();
  }

  async findByPaymentId(
    merchantId: string,
    paymentId: string,
  ): Promise<Settlement | null> {
    const record = await this.model
      .findOne({ merchantId, paymentId })
      .lean<SettlementRecord>()
      .exec();

    return record === null ? null : toEntity(record);
  }

  async listByMerchant(
    merchantId: string,
    limit: number,
  ): Promise<Settlement[]> {
    const records = await this.model
      .find({ merchantId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<SettlementRecord[]>()
      .exec();

    return records.map(toEntity);
  }
}
