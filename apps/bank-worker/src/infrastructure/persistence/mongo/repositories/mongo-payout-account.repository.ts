import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import type { PayoutAccount } from '@nexapay/contracts';

import type {
  PayoutAccountRepository,
  UpsertPayoutAccountInput,
} from '../../../../domain/ports/settlement';
import { PayoutAccountRecord } from '../schemas/payout-account.schema';

function toAccount(record: PayoutAccountRecord): PayoutAccount {
  return {
    merchantId: record.merchantId,
    accountNumber: record.accountNumber,
    accountName: record.accountName,
    currency: record.currency,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

@Injectable()
export class MongoPayoutAccountRepository implements PayoutAccountRepository {
  constructor(
    @InjectModel(PayoutAccountRecord.name)
    private readonly model: Model<PayoutAccountRecord>,
  ) {}

  async upsert(input: UpsertPayoutAccountInput): Promise<PayoutAccount> {
    const record = await this.model
      .findOneAndUpdate(
        { merchantId: input.merchantId },
        {
          $set: {
            accountNumber: input.accountNumber,
            accountName: input.accountName,
            currency: input.currency,
            updatedAt: input.now,
          },
          $setOnInsert: { createdAt: input.now },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .lean<PayoutAccountRecord>()
      .exec();

    if (record === null) {
      throw new Error('Payout account upsert returned no document');
    }

    return toAccount(record);
  }

  async findByMerchantId(merchantId: string): Promise<PayoutAccount | null> {
    const record = await this.model
      .findOne({ merchantId })
      .lean<PayoutAccountRecord>()
      .exec();

    return record === null ? null : toAccount(record);
  }
}
