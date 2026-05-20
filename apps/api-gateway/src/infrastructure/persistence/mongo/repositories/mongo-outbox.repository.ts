import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import type {
  OutboxEvent,
  OutboxRepository,
} from '../../../../domain/ports/payments';
import { OutboxEventRecord } from '../schemas/outbox-event.schema';

function toRecord(event: OutboxEvent): OutboxEventRecord {
  const record = new OutboxEventRecord();
  record.eventId = event.eventId;
  record.type = event.type;
  record.aggregateId = event.aggregateId;
  record.merchantId = event.merchantId;
  record.payload = { ...event.payload };
  record.createdAt = event.createdAt;
  record.attempts = 0;

  return record;
}

function toEvent(record: OutboxEventRecord): OutboxEvent {
  return {
    eventId: record.eventId,
    type: record.type,
    aggregateId: record.aggregateId,
    merchantId: record.merchantId,
    payload: record.payload,
    createdAt: record.createdAt,
  };
}

@Injectable()
export class MongoOutboxRepository implements OutboxRepository {
  constructor(
    @InjectModel(OutboxEventRecord.name)
    private readonly model: Model<OutboxEventRecord>,
  ) {}

  async append(event: OutboxEvent): Promise<void> {
    await this.model.create(toRecord(event));
  }

  async markPublished(eventId: string, publishedAt: Date): Promise<void> {
    await this.model
      .updateOne({ eventId }, { $set: { publishedAt }, $inc: { attempts: 1 } })
      .exec();
  }

  async listPending(limit: number): Promise<OutboxEvent[]> {
    const records = await this.model
      .find({ publishedAt: { $exists: false } })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean<OutboxEventRecord[]>()
      .exec();

    return records.map(toEvent);
  }
}
