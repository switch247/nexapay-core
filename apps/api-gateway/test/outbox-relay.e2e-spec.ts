import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

import { createLedgerTransportApp } from '../../ledger-service/test/support/create-ledger-app';
import { resetLedgerState } from '../../ledger-service/test/support/ledger-state';
import { OutboxRelay } from '../src/application/services/outbox-relay.service';
import { createGatewayApp } from './support/create-app';
import { resetTestState } from './support/test-state';

jest.setTimeout(120_000);

describe('outbox relay (e2e)', () => {
  let gateway: Awaited<ReturnType<typeof createGatewayApp>>;
  let ledger: Awaited<ReturnType<typeof createLedgerTransportApp>>;

  beforeAll(async () => {
    ledger = await createLedgerTransportApp({ grpcPort: 50_153 });
    gateway = await createGatewayApp();
    await resetTestState(gateway);
    await resetLedgerState(ledger.app);
  });

  afterAll(async () => {
    await gateway.close();
    await ledger.app.close();
  });

  beforeEach(async () => {
    await resetTestState(gateway);
  });

  function connection(): Connection {
    return gateway.get<Connection>(getConnectionToken());
  }

  async function insertPending(eventId: string): Promise<void> {
    const db = connection().db;

    if (db === undefined) {
      throw new Error('Mongo connection is not ready');
    }

    await db.collection('outbox_events').insertOne({
      eventId,
      type: 'payment.succeeded',
      aggregateId: `payment-${eventId}`,
      merchantId: 'merchant-1',
      payload: { amount: '1000', currency: 'USD' },
      createdAt: new Date(),
      attempts: 0,
    });
  }

  it('publishes pending rows in batches and marks them once', async () => {
    await insertPending('event-outbox-1');
    await insertPending('event-outbox-2');
    await insertPending('event-outbox-3');

    const relay = gateway.get(OutboxRelay);

    await expect(relay.runOnce()).resolves.toBe(2);
    await expect(relay.runOnce()).resolves.toBe(1);
    await expect(relay.runOnce()).resolves.toBe(0);

    const db = connection().db;

    if (db === undefined) {
      throw new Error('Mongo connection is not ready');
    }

    const rows = await db
      .collection('outbox_events')
      .find({})
      .sort({ eventId: 1 })
      .toArray();

    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row['eventId'])).toEqual([
      'event-outbox-1',
      'event-outbox-2',
      'event-outbox-3',
    ]);

    for (const row of rows) {
      expect(row['publishedAt']).toBeInstanceOf(Date);
      expect(row['attempts']).toBe(1);
    }
  });
});
