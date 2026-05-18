import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({ collection: 'sessions', versionKey: false, timestamps: false })
export class SessionRecord {
  @Prop({ type: String, required: true })
  sessionId!: string;

  @Prop({ type: String, required: true })
  userId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  @Prop({ type: String, required: true })
  familyId!: string;

  @Prop({ type: String, required: true })
  tokenHash!: string;

  @Prop({ type: String, required: true })
  accessTokenJti!: string;

  @Prop({ type: [String], required: true, default: [] })
  amr!: string[];

  @Prop({ type: Number, required: false })
  twoFactorVerifiedAt?: number;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: false })
  revokedAt?: Date;

  @Prop({ type: String, required: false })
  replacedBySessionId?: string;
}

export type SessionDocument = HydratedDocument<SessionRecord>;
export const SessionSchema = SchemaFactory.createForClass(SessionRecord);

SessionSchema.index({ sessionId: 1 }, { unique: true });
SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ merchantId: 1, userId: 1, createdAt: -1 });
SessionSchema.index({ familyId: 1 });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
