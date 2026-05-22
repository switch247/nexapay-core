import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export const PROCESSED_EVENT_CLAIMED = 'CLAIMED';
export const PROCESSED_EVENT_COMPLETED = 'COMPLETED';

@Schema({
  collection: 'processed_events',
  versionKey: false,
  timestamps: false,
})
export class ProcessedEventRecord {
  @Prop({ type: String, required: true, unique: true, index: true })
  eventId!: string;

  @Prop({
    type: String,
    required: true,
    enum: [PROCESSED_EVENT_CLAIMED, PROCESSED_EVENT_COMPLETED],
  })
  status!: string;

  /** Lease expiry for an in-flight claim; absent once completed. */
  @Prop({ type: Date, required: false })
  claimedUntil?: Date;

  @Prop({ type: Date, required: false })
  completedAt?: Date;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}

export type ProcessedEventDocument = HydratedDocument<ProcessedEventRecord>;
export const ProcessedEventSchema =
  SchemaFactory.createForClass(ProcessedEventRecord);

ProcessedEventSchema.index({ status: 1, claimedUntil: 1 });
