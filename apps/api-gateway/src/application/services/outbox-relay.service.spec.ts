import type {
  OutboxEvent,
  OutboxRepository,
  PaymentEventPublisher,
} from '../../domain/ports/payments';
import type { Clock } from '../../domain/ports/tokens';
import { OutboxRelay, type OutboxRelayOptions } from './outbox-relay.service';

function event(eventId: string): OutboxEvent {
  return {
    eventId,
    type: 'payment.succeeded',
    aggregateId: `payment-${eventId}`,
    merchantId: 'merchant-1',
    payload: { amount: '1000' },
    createdAt: new Date('2026-05-22T10:00:00.000Z'),
  };
}

function build(options: Partial<OutboxRelayOptions> = {}) {
  const published: string[] = [];
  const marked: string[] = [];
  const pending = [event('event-1'), event('event-2')];
  let failOn: string | null = null;

  const outbox: OutboxRepository = {
    append: jest.fn(),
    markPublished: jest.fn(async (eventId: string) => {
      marked.push(eventId);
    }),
    listPending: jest.fn(async (limit: number) => pending.slice(0, limit)),
  };

  const publisher: PaymentEventPublisher = {
    publish: jest.fn(async (outboxEvent: OutboxEvent) => {
      if (outboxEvent.eventId === failOn) {
        throw new Error('broker down');
      }
      published.push(outboxEvent.eventId);
    }),
  };

  const clock: Clock = {
    now: () => new Date('2026-05-22T10:05:00.000Z'),
  };

  const relay = new OutboxRelay(outbox, publisher, clock, {
    enabled: false,
    intervalMs: 1_000,
    batchSize: 10,
    ...options,
  });

  return {
    relay,
    outbox,
    publisher,
    published,
    marked,
    pending,
    failOn: (eventId: string | null) => {
      failOn = eventId;
    },
  };
}

describe('OutboxRelay', () => {
  it('publishes pending events and marks each one', async () => {
    const { relay, published, marked } = build();

    await expect(relay.runOnce()).resolves.toBe(2);

    expect(published).toEqual(['event-1', 'event-2']);
    expect(marked).toEqual(['event-1', 'event-2']);
  });

  it('stops the batch when the broker fails and leaves the row pending', async () => {
    const { relay, published, marked, failOn } = build();
    failOn('event-1');

    await expect(relay.runOnce()).resolves.toBe(0);

    expect(published).toEqual([]);
    expect(marked).toEqual([]);
  });

  it('does not skip a failed event to publish later ones', async () => {
    const { relay, published, marked, failOn } = build();
    failOn('event-2');

    await expect(relay.runOnce()).resolves.toBe(1);

    expect(published).toEqual(['event-1']);
    expect(marked).toEqual(['event-1']);
  });

  it('never runs two batches concurrently', async () => {
    const { relay, outbox } = build();

    const [first, second] = await Promise.all([
      relay.runOnce(),
      relay.runOnce(),
    ]);

    expect(first + second).toBe(2);
    expect(outbox.listPending).toHaveBeenCalledTimes(1);
  });

  it('respects the batch size', async () => {
    const { relay, outbox } = build({ batchSize: 1 });

    await relay.runOnce();

    expect(outbox.listPending).toHaveBeenCalledWith(1);
  });
});
