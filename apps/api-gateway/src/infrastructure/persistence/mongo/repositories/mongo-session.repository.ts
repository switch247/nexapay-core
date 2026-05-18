import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { Session } from '../../../../domain/entities/session.entity';
import type { SessionRepository } from '../../../../domain/ports/repositories';
import { SessionRecord } from '../schemas/session.schema';

function toEntity(record: SessionRecord): Session {
  const revokedAt = record.revokedAt ?? undefined;
  const replacedBySessionId = record.replacedBySessionId ?? undefined;
  const twoFactorVerifiedAt = record.twoFactorVerifiedAt ?? undefined;

  return Session.rehydrate({
    sessionId: record.sessionId,
    userId: record.userId,
    merchantId: record.merchantId,
    familyId: record.familyId,
    tokenHash: record.tokenHash,
    accessTokenJti: record.accessTokenJti,
    amr: record.amr as readonly ('pwd' | 'totp')[],
    ...(twoFactorVerifiedAt !== undefined ? { twoFactorVerifiedAt } : {}),
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    ...(revokedAt !== undefined ? { revokedAt } : {}),
    ...(replacedBySessionId !== undefined ? { replacedBySessionId } : {}),
  });
}

@Injectable()
export class MongoSessionRepository implements SessionRepository {
  constructor(
    @InjectModel(SessionRecord.name)
    private readonly model: Model<SessionRecord>,
  ) {}

  async create(session: Session): Promise<void> {
    await this.model.create(session.toProps());
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    const record = await this.model
      .findOne({ tokenHash })
      .lean<SessionRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async findByFamily(familyId: string): Promise<Session[]> {
    const records = await this.model
      .find({ familyId })
      .sort({ createdAt: 1 })
      .lean<SessionRecord[]>()
      .exec();

    return records.map(toEntity);
  }

  async save(session: Session): Promise<void> {
    const props = session.toProps();

    await this.model
      .updateOne(
        { sessionId: props.sessionId },
        {
          $set: {
            revokedAt: props.revokedAt ?? null,
            replacedBySessionId: props.replacedBySessionId ?? null,
          },
        },
      )
      .exec();
  }
}
