import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ReconciliationStatus } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({
  collection: 'reconciliation_runs',
  versionKey: false,
  timestamps: false,
})
export class ReconciliationRunRecord {
  @Prop({ type: String, required: true })
  runId!: string;

  @Prop({ type: Date, required: true })
  startedAt!: Date;

  @Prop({ type: Date, required: false })
  completedAt?: Date;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(ReconciliationStatus),
  })
  status!: ReconciliationStatus;

  @Prop({ type: String, required: true })
  ledgerAccount!: string;

  @Prop({ type: String, required: true })
  bankAccount!: string;

  @Prop({ type: String, required: true })
  currency!: string;

  @Prop({ type: String, required: false })
  ledgerBalance?: string;

  @Prop({ type: String, required: false })
  bankBalance?: string;

  @Prop({ type: String, required: false })
  delta?: string;

  @Prop({ type: String, required: false })
  mismatchReason?: string;

  @Prop({ type: Number, required: true, default: 0 })
  settlementCount!: number;

  @Prop({ type: Number, required: true, default: 0 })
  matchedCount!: number;

  @Prop({ type: Number, required: true, default: 0 })
  unmatchedCount!: number;
}

export type ReconciliationRunDocument =
  HydratedDocument<ReconciliationRunRecord>;
export const ReconciliationRunSchema = SchemaFactory.createForClass(
  ReconciliationRunRecord,
);

ReconciliationRunSchema.index({ runId: 1 }, { unique: true });
ReconciliationRunSchema.index({ status: 1, startedAt: -1 });
