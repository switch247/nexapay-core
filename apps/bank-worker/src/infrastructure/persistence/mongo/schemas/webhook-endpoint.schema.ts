import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({
  collection: 'webhook_endpoints',
  versionKey: false,
  timestamps: false,
})
export class WebhookEndpointRecord {
  @Prop({ type: String, required: true, unique: true, index: true })
  webhookId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  url!: string;

  @Prop({ type: String, required: false })
  description?: string;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 1 })
  secretVersion!: number;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type WebhookEndpointDocument = HydratedDocument<WebhookEndpointRecord>;
export const WebhookEndpointSchema = SchemaFactory.createForClass(
  WebhookEndpointRecord,
);

WebhookEndpointSchema.index({ merchantId: 1, active: 1 });
