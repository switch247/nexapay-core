import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { AccountStatus, Role } from '@nexapay/contracts';
import type { HydratedDocument } from 'mongoose';

@Schema({ _id: false, versionKey: false })
export class TwoFactorRecord {
  @Prop({ type: Boolean, required: true, default: false })
  enabled!: boolean;

  @Prop({ type: String, required: false })
  secretEncrypted?: string;

  @Prop({ type: Date, required: false })
  confirmedAt?: Date;
}

export const TwoFactorSchema = SchemaFactory.createForClass(TwoFactorRecord);

@Schema({ collection: 'users', versionKey: false, timestamps: false })
export class UserRecord {
  @Prop({ type: String, required: true })
  userId!: string;

  @Prop({ type: String, required: true })
  merchantId!: string;

  /**
   * Deterministic HMAC-SHA-256 blind index of the normalised email. It backs the
   * unique constraint and equality lookups; the plaintext is never stored.
   */
  @Prop({ type: String, required: true })
  email!: string;

  /** AES-256-GCM envelope of the plaintext email (PII at rest). */
  @Prop({ type: String, required: true })
  emailEncrypted!: string;

  @Prop({ type: String, required: true })
  passwordHash!: string;

  @Prop({ type: String, required: true, enum: Object.values(Role) })
  role!: Role;

  @Prop({ type: String, required: true, enum: Object.values(AccountStatus) })
  status!: AccountStatus;

  @Prop({ type: TwoFactorSchema, required: true })
  twoFactor!: TwoFactorRecord;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;

  @Prop({ type: Date, required: false })
  lastLoginAt?: Date;
}

export type UserDocument = HydratedDocument<UserRecord>;
export const UserSchema = SchemaFactory.createForClass(UserRecord);

UserSchema.index({ userId: 1 }, { unique: true });
UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ merchantId: 1, role: 1 });
UserSchema.index({ merchantId: 1, createdAt: -1 });
