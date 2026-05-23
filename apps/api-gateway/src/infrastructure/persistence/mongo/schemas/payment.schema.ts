import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ApiKeyEnvironment, PaymentStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'payments', versionKey: false, timestamps: false })
export class PaymentRecord {
  @Prop({ type: String, required: true })
  paymentId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  /** TEST for sandbox keys, LIVE for production keys. */
  @Prop({
    type: String,
    required: true,
    enum: Object.values(ApiKeyEnvironment),
    default: ApiKeyEnvironment.LIVE,
  })
  environment!: ApiKeyEnvironment;

  /** Integer minor units, stored as a string to preserve BIGINT precision. */
  @Prop({ type: String, required: true })
  amount!: string;

  @Prop({ type: String, required: true })
  fee!: string;

  @Prop({ type: String, required: true })
  net!: string;

  @Prop({ type: String, required: true })
  currency!: string;

  @Prop({ type: String, required: true, enum: Object.values(PaymentStatus) })
  status!: PaymentStatus;

  @Prop({ type: String, required: true })
  idempotencyKey!: string;

  @Prop({ type: String, required: true })
  requestHash!: string;

  @Prop({ type: String, required: true })
  ledgerTransactionId!: string;

  @Prop({ type: String, required: false })
  description?: string;

  @Prop({ type: String, required: false })
  customerReference?: string;

  @Prop({ type: Object, required: true, default: {} })
  metadata!: Record<string, string>;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type PaymentDocument = HydratedDocument<PaymentRecord>;
export const PaymentSchema = SchemaFactory.createForClass(PaymentRecord);

PaymentSchema.index({ paymentId: 1 }, { unique: true });
PaymentSchema.index(
  { merchantId: 1, environment: 1, idempotencyKey: 1 },
  { unique: true },
);
PaymentSchema.index({ merchantId: 1, environment: 1, createdAt: -1 });
