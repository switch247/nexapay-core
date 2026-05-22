import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { WebhookDeliveryStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({
  collection: 'webhook_deliveries',
  versionKey: false,
  timestamps: false,
})
export class WebhookDeliveryRecord {
  @Prop({ type: String, required: true, unique: true, index: true })
  deliveryId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  webhookId!: string;

  @Prop({ type: String, required: true })
  eventId!: string;

  @Prop({ type: String, required: true })
  eventType!: string;

  @Prop({ type: String, required: true })
  url!: string;

  /** Serialised exactly as signed and sent; never re-encoded on retry. */
  @Prop({ type: String, required: true })
  payload!: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(WebhookDeliveryStatus),
  })
  status!: WebhookDeliveryStatus;

  @Prop({ type: Number, required: true, default: 0 })
  attempts!: number;

  @Prop({ type: Date, required: true })
  nextAttemptAt!: Date;

  @Prop({ type: Number, required: false })
  lastStatusCode?: number;

  @Prop({ type: String, required: false })
  lastError?: string;

  /** Set while a dispatcher instance is sending; expired leases are reclaimable. */
  @Prop({ type: Date, required: false })
  lockedUntil?: Date;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type WebhookDeliveryDocument = HydratedDocument<WebhookDeliveryRecord>;
export const WebhookDeliverySchema = SchemaFactory.createForClass(
  WebhookDeliveryRecord,
);

WebhookDeliverySchema.index({ eventId: 1, webhookId: 1 }, { unique: true });
WebhookDeliverySchema.index({ status: 1, nextAttemptAt: 1 });
WebhookDeliverySchema.index({ merchantId: 1, createdAt: -1 });
