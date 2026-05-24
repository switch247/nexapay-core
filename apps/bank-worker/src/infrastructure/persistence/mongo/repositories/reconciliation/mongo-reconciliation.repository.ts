import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { ReconciliationRun } from '../../../../../domain/entities/reconciliation-run.entity';
import { ReconciliationStatus } from '@nexapay/contracts';

import type { ReconciliationRepository } from '../../../../../domain/ports/reconciliation/reconciliation';
import { ReconciliationRunRecord } from '../../schemas/reconciliation-run.schema';

function toEntity(record: ReconciliationRunRecord): ReconciliationRun {
  return ReconciliationRun.rehydrate({
    runId: record.runId,
    startedAt: record.startedAt,
    ...(record.completedAt !== undefined
      ? { completedAt: record.completedAt }
      : {}),
    status: record.status,
    ledgerAccount: record.ledgerAccount,
    bankAccount: record.bankAccount,
    currency: record.currency,
    ...(record.ledgerBalance !== undefined
      ? { ledgerBalance: record.ledgerBalance }
      : {}),
    ...(record.bankBalance !== undefined
      ? { bankBalance: record.bankBalance }
      : {}),
    ...(record.delta !== undefined ? { delta: record.delta } : {}),
    ...(record.mismatchReason !== undefined
      ? { mismatchReason: record.mismatchReason }
      : {}),
    settlementCount: record.settlementCount,
    matchedCount: record.matchedCount,
    unmatchedCount: record.unmatchedCount,
  });
}

@Injectable()
export class MongoReconciliationRepository implements ReconciliationRepository {
  constructor(
    @InjectModel(ReconciliationRunRecord.name)
    private readonly model: Model<ReconciliationRunRecord>,
  ) {}

  async create(input: {
    readonly runId: string;
    readonly startedAt: Date;
    readonly ledgerAccount: string;
    readonly bankAccount: string;
    readonly currency: string;
    readonly settlementCount: number;
  }): Promise<ReconciliationRun> {
    const record = await this.model.create({
      runId: input.runId,
      startedAt: input.startedAt,
      status: 'ERROR',
      ledgerAccount: input.ledgerAccount,
      bankAccount: input.bankAccount,
      currency: input.currency,
      settlementCount: input.settlementCount,
      matchedCount: 0,
      unmatchedCount: 0,
    });

    return toEntity(record);
  }

  async complete(input: {
    readonly runId: string;
    readonly completedAt: Date;
    readonly status: ReconciliationStatus;
    readonly ledgerBalance: string;
    readonly bankBalance: string;
    readonly delta: string;
    readonly mismatchReason?: string;
    readonly matchedCount: number;
    readonly unmatchedCount: number;
  }): Promise<ReconciliationRun> {
    await this.model
      .updateOne(
        { runId: input.runId },
        {
          $set: {
            completedAt: input.completedAt,
            status: input.status,
            ledgerBalance: input.ledgerBalance,
            bankBalance: input.bankBalance,
            delta: input.delta,
            ...(input.mismatchReason !== undefined
              ? { mismatchReason: input.mismatchReason }
              : {}),
            matchedCount: input.matchedCount,
            unmatchedCount: input.unmatchedCount,
          },
        },
      )
      .exec();

    const record = await this.model
      .findOne({ runId: input.runId })
      .lean<ReconciliationRunRecord>()
      .exec();

    if (record === null) {
      throw new Error(`Reconciliation run ${input.runId} not found`);
    }

    return toEntity(record);
  }

  async findById(runId: string): Promise<ReconciliationRun | null> {
    const record = await this.model
      .findOne({ runId })
      .lean<ReconciliationRunRecord>()
      .exec();

    return record === null ? null : toEntity(record);
  }

  async list(limit: number): Promise<readonly ReconciliationRun[]> {
    const records = await this.model
      .find()
      .sort({ startedAt: -1 })
      .limit(limit)
      .lean<ReconciliationRunRecord[]>()
      .exec();

    return records.map(toEntity);
  }

  async listByStatus(
    status: string,
    limit: number,
  ): Promise<readonly ReconciliationRun[]> {
    const records = await this.model
      .find({ status })
      .sort({ startedAt: -1 })
      .limit(limit)
      .lean<ReconciliationRunRecord[]>()
      .exec();

    return records.map(toEntity);
  }
}
