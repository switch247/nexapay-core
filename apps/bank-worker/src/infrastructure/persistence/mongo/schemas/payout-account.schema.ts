import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'payout_accounts', versionKey: false, timestamps: false })
export class PayoutAccountRecord {
  @Prop({ type: String, required: true, unique: true, index: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  accountNumber!: string;

  @Prop({ type: String, required: true })
  accountName!: string;

  @Prop({ type: String, required: true })
  currency!: string;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type PayoutAccountDocument = HydratedDocument<PayoutAccountRecord>;
export const PayoutAccountSchema =
  SchemaFactory.createForClass(PayoutAccountRecord);
