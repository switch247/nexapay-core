import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { User } from '../../../../domain/entities/user.entity';
import { ConflictError } from '../../../../domain/errors/domain-error';
import type { PiiProtector } from '../../../../domain/ports/security';
import type { UserRepository } from '../../../../domain/ports/repositories';
import { PII_PROTECTOR } from '../../../../domain/ports/tokens';
import { isDuplicateKeyError } from '../mongo-errors';
import { UserRecord } from '../schemas/user.schema';

@Injectable()
export class MongoUserRepository implements UserRepository {
  constructor(
    @InjectModel(UserRecord.name)
    private readonly model: Model<UserRecord>,
    @Inject(PII_PROTECTOR) private readonly pii: PiiProtector,
  ) {}

  async create(user: User): Promise<void> {
    const props = user.toProps();

    try {
      await this.model.create({
        userId: props.userId,
        merchantId: props.merchantId,
        email: this.blindIndex(props.email),
        emailEncrypted: this.pii.encrypt(props.email),
        passwordHash: props.passwordHash,
        role: props.role,
        status: props.status,
        twoFactor: props.twoFactor,
        createdAt: props.createdAt,
        updatedAt: props.updatedAt,
        ...(props.lastLoginAt !== undefined
          ? { lastLoginAt: props.lastLoginAt }
          : {}),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('Email is already registered');
      }
      throw error;
    }
  }

  async save(user: User): Promise<void> {
    const props = user.toProps();

    await this.model
      .updateOne(
        { userId: props.userId },
        {
          $set: {
            passwordHash: props.passwordHash,
            status: props.status,
            twoFactor: props.twoFactor,
            updatedAt: props.updatedAt,
            ...(props.lastLoginAt !== undefined
              ? { lastLoginAt: props.lastLoginAt }
              : {}),
          },
        },
      )
      .exec();
  }

  async findByEmail(email: string): Promise<User | null> {
    const record = await this.model
      .findOne({ email: this.blindIndex(email) })
      .lean<UserRecord>()
      .exec();

    return record ? this.toEntity(record) : null;
  }

  async findById(userId: string): Promise<User | null> {
    const record = await this.model
      .findOne({ userId })
      .lean<UserRecord>()
      .exec();

    return record ? this.toEntity(record) : null;
  }

  private blindIndex(email: string): string {
    return this.pii.blindIndex(email.trim().toLowerCase());
  }

  private toEntity(record: UserRecord): User {
    const secretEncrypted = record.twoFactor.secretEncrypted ?? undefined;
    const confirmedAt = record.twoFactor.confirmedAt ?? undefined;
    const lastLoginAt = record.lastLoginAt ?? undefined;

    return User.rehydrate({
      userId: record.userId,
      merchantId: record.merchantId,
      email: this.pii.decrypt(record.emailEncrypted),
      passwordHash: record.passwordHash,
      role: record.role,
      status: record.status,
      twoFactor: {
        enabled: record.twoFactor.enabled,
        ...(secretEncrypted !== undefined ? { secretEncrypted } : {}),
        ...(confirmedAt !== undefined ? { confirmedAt } : {}),
      },
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(lastLoginAt !== undefined ? { lastLoginAt } : {}),
    });
  }
}
