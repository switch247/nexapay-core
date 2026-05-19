import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { Merchant } from '../../../../domain/entities/merchant.entity';
import { ConflictError } from '../../../../domain/errors/domain-error';
import type { PiiProtector } from '../../../../domain/ports/security';
import type { MerchantRepository } from '../../../../domain/ports/repositories';
import { PII_PROTECTOR } from '../../../../domain/ports/tokens';
import { isDuplicateKeyError } from '../mongo-errors';
import { MerchantRecord } from '../schemas/merchant.schema';

@Injectable()
export class MongoMerchantRepository implements MerchantRepository {
  constructor(
    @InjectModel(MerchantRecord.name)
    private readonly model: Model<MerchantRecord>,
    @Inject(PII_PROTECTOR) private readonly pii: PiiProtector,
  ) {}

  async create(merchant: Merchant): Promise<void> {
    const props = merchant.toProps();

    try {
      await this.model.create({
        merchantId: props.merchantId,
        businessName: props.businessName,
        email: this.blindIndex(props.email),
        emailEncrypted: this.pii.encrypt(props.email),
        status: props.status,
        createdAt: props.createdAt,
        updatedAt: props.updatedAt,
      });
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
      .findOne({ email: this.blindIndex(email) })
      .lean<MerchantRecord>()
      .exec();

    return record ? this.toEntity(record) : null;
  }

  async findById(merchantId: string): Promise<Merchant | null> {
    const record = await this.model
      .findOne({ merchantId })
      .lean<MerchantRecord>()
      .exec();

    return record ? this.toEntity(record) : null;
  }

  async listAll(limit: number): Promise<Merchant[]> {
    const records = await this.model
      .find()
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 200))
      .lean<MerchantRecord[]>()
      .exec();

    return records.map((record) => this.toEntity(record));
  }

  private blindIndex(email: string): string {
    return this.pii.blindIndex(email.trim().toLowerCase());
  }

  private toEntity(record: MerchantRecord): Merchant {
    return Merchant.rehydrate({
      merchantId: record.merchantId,
      businessName: record.businessName,
      email: this.pii.decrypt(record.emailEncrypted),
      status: record.status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }
}
