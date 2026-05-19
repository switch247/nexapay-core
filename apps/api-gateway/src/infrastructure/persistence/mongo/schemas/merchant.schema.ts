import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { AccountStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'merchants', versionKey: false, timestamps: false })
export class MerchantRecord {
  @Prop({ type: String, required: true, unique: true, index: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  businessName!: string;

  /**
   * Deterministic HMAC-SHA-256 blind index of the normalised email; backs the
   * unique constraint and equality lookups. Plaintext is never stored.
   */
  @Prop({ type: String, required: true })
  email!: string;

  /** AES-256-GCM envelope of the plaintext email (PII at rest). */
  @Prop({ type: String, required: true })
  emailEncrypted!: string;

  @Prop({ type: String, required: true, enum: Object.values(AccountStatus) })
  status!: AccountStatus;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type MerchantDocument = HydratedDocument<MerchantRecord>;
export const MerchantSchema = SchemaFactory.createForClass(MerchantRecord);

MerchantSchema.index({ email: 1 }, { unique: true });
MerchantSchema.index({ merchantId: 1, createdAt: -1 });
MerchantSchema.index({ status: 1, createdAt: -1 });
