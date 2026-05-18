import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ApiKeyEnvironment, ApiKeyStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'api_keys', versionKey: false, timestamps: false })
export class ApiKeyRecord {
  @Prop({ type: String, required: true })
  apiKeyId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(ApiKeyEnvironment),
  })
  environment!: ApiKeyEnvironment;

  @Prop({ type: String, required: true })
  keyPrefix!: string;

  @Prop({ type: String, required: true })
  lastFour!: string;

  @Prop({ type: String, required: true })
  keyHash!: string;

  @Prop({ type: [String], required: true, default: [] })
  scopes!: string[];

  @Prop({ type: String, required: true, enum: Object.values(ApiKeyStatus) })
  status!: ApiKeyStatus;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: false })
  lastUsedAt?: Date;

  @Prop({ type: Date, required: false })
  revokedAt?: Date;

  @Prop({ type: String, required: false })
  rotatedToApiKeyId?: string;
}

export type ApiKeyDocument = HydratedDocument<ApiKeyRecord>;
export const ApiKeySchema = SchemaFactory.createForClass(ApiKeyRecord);

ApiKeySchema.index({ apiKeyId: 1 }, { unique: true });
ApiKeySchema.index({ keyHash: 1 }, { unique: true });
ApiKeySchema.index({ merchantId: 1, environment: 1, status: 1 });
ApiKeySchema.index({ merchantId: 1, createdAt: -1 });
