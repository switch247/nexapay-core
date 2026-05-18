import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { User } from '../../../../domain/entities/user.entity';
import { ConflictError } from '../../../../domain/errors/domain-error';
import type { UserRepository } from '../../../../domain/ports/repositories';
import { isDuplicateKeyError } from '../mongo-errors';
import { UserRecord } from '../schemas/user.schema';

function toEntity(record: UserRecord): User {
  const secretEncrypted = record.twoFactor.secretEncrypted ?? undefined;
  const confirmedAt = record.twoFactor.confirmedAt ?? undefined;
  const lastLoginAt = record.lastLoginAt ?? undefined;

  return User.rehydrate({
    userId: record.userId,
    merchantId: record.merchantId,
    email: record.email,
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

@Injectable()
export class MongoUserRepository implements UserRepository {
  constructor(
    @InjectModel(UserRecord.name)
    private readonly model: Model<UserRecord>,
  ) {}

  async create(user: User): Promise<void> {
    try {
      await this.model.create(user.toProps());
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
      .findOne({ email })
      .lean<UserRecord>()
      .exec();
    return record ? toEntity(record) : null;
  }

  async findById(userId: string): Promise<User | null> {
    const record = await this.model
      .findOne({ userId })
      .lean<UserRecord>()
      .exec();
    return record ? toEntity(record) : null;
  }
}
