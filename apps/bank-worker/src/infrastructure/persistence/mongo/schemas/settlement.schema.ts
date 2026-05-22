import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SettlementStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'settlements', versionKey: false, timestamps: false })
export class SettlementRecord {
  @Prop({ type: String, required: true })
  settlementId!: string;

  @Prop({ type: String, required: true })
  paymentId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  /** Integer minor units, stored as a string to preserve BIGINT precision. */
  @Prop({ type: String, required: true })
  amount!: string;

  @Prop({ type: String, required: true })
  currency!: string;

  @Prop({ type: String, required: true, enum: Object.values(SettlementStatus) })
  status!: SettlementStatus;

  @Prop({ type: String, required: false })
  ledgerTransactionId?: string;

  @Prop({ type: String, required: false })
  bankTransferId?: string;

  @Prop({ type: String, required: false })
  bankReference?: string;

  @Prop({ type: String, required: false })
  failureCode?: string;

  @Prop({ type: String, required: false })
  failureReason?: string;

  @Prop({ type: Number, required: true, default: 0 })
  attempts!: number;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type SettlementDocument = HydratedDocument<SettlementRecord>;
export const SettlementSchema = SchemaFactory.createForClass(SettlementRecord);

SettlementSchema.index({ settlementId: 1 }, { unique: true });
SettlementSchema.index({ merchantId: 1, paymentId: 1 }, { unique: true });
SettlementSchema.index({ merchantId: 1, createdAt: -1 });
