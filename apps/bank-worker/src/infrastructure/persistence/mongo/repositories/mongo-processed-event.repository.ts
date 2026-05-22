import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import type {
  ProcessedEventClaim,
  ProcessedEventRepository,
} from '../../../../domain/ports/settlement';
import { isDuplicateKeyError } from '../mongo-errors';
import {
  PROCESSED_EVENT_CLAIMED,
  PROCESSED_EVENT_COMPLETED,
  ProcessedEventRecord,
} from '../schemas/processed-event.schema';

@Injectable()
export class MongoProcessedEventRepository implements ProcessedEventRepository {
  constructor(
    @InjectModel(ProcessedEventRecord.name)
    private readonly model: Model<ProcessedEventRecord>,
  ) {}

  async claim(
    eventId: string,
    now: Date,
    leaseMs: number,
  ): Promise<ProcessedEventClaim> {
    const claimedUntil = new Date(now.getTime() + leaseMs);

    try {
      await this.model.create({
        eventId,
        status: PROCESSED_EVENT_CLAIMED,
        claimedUntil,
        createdAt: now,
        updatedAt: now,
      });
      return 'claimed';
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }

    const existing = await this.model
      .findOne({ eventId })
      .lean<ProcessedEventRecord>()
      .exec();

    if (existing?.status === PROCESSED_EVENT_COMPLETED) {
      return 'completed';
    }

    const reclaimed = await this.model
      .findOneAndUpdate(
        {
          eventId,
          status: PROCESSED_EVENT_CLAIMED,
          $or: [
            { claimedUntil: { $lte: now } },
            { claimedUntil: { $exists: false } },
          ],
        },
        { $set: { claimedUntil, updatedAt: now } },
        { new: true },
      )
      .lean<ProcessedEventRecord>()
      .exec();

    return reclaimed === null ? 'busy' : 'claimed';
  }

  async complete(eventId: string, now: Date): Promise<void> {
    await this.model
      .updateOne(
        { eventId },
        {
          $set: {
            status: PROCESSED_EVENT_COMPLETED,
            completedAt: now,
            updatedAt: now,
          },
          $unset: { claimedUntil: 1 },
        },
      )
      .exec();
  }

  async release(eventId: string): Promise<void> {
    await this.model
      .deleteOne({ eventId, status: PROCESSED_EVENT_CLAIMED })
      .exec();
  }
}
