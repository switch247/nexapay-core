import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'outbox_events', versionKey: false, timestamps: false })
export class OutboxEventRecord {
  @Prop({ type: String, required: true })
  eventId!: string;

  @Prop({ type: String, required: true })
  type!: string;

  @Prop({ type: String, required: true })
  aggregateId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  @Prop({ type: Object, required: true })
  payload!: Record<string, unknown>;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: false })
  publishedAt?: Date;

  @Prop({ type: Number, required: true, default: 0 })
  attempts!: number;
}

export type OutboxEventDocument = HydratedDocument<OutboxEventRecord>;
export const OutboxEventSchema =
  SchemaFactory.createForClass(OutboxEventRecord);

OutboxEventSchema.index({ eventId: 1 }, { unique: true });
OutboxEventSchema.index({ publishedAt: 1, createdAt: 1 });
