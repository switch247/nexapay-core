import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { Merchant } from '../../../../domain/entities/merchant.entity';
import { ConflictError } from '../../../../domain/errors/domain-error';
import type { MerchantRepository } from '../../../../domain/ports/repositories';
import { isDuplicateKeyError } from '../mongo-errors';
import { MerchantRecord } from '../schemas/merchant.schema';

function toEntity(record: MerchantRecord): Merchant {
  return Merchant.rehydrate({
    merchantId: record.merchantId,
    businessName: record.businessName,
    email: record.email,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

@Injectable()
export class MongoMerchantRepository implements MerchantRepository {
  constructor(
    @InjectModel(MerchantRecord.name)
    private readonly model: Model<MerchantRecord>,
  ) {}

  async create(merchant: Merchant): Promise<void> {
    try {
      await this.model.create(merchant.toProps());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('Merchant already exists');
      }
      throw error;
    }
  }

  async deleteById(merchantId: string): Promise<void> {
    await this.model.deleteOne({ merchantId }).exec();
  }

  async findByEmail(email: string): Promise<Merchant | null> {
    const record = await this.model
      .findOne({ email })
      .lean<MerchantRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async findById(merchantId: string): Promise<Merchant | null> {
    const record = await this.model
      .findOne({ merchantId })
      .lean<MerchantRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async listAll(limit: number): Promise<Merchant[]> {
    const records = await this.model
      .find()
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 200))
      .lean<MerchantRecord[]>()
      .exec();

    return records.map(toEntity);
  }
}
