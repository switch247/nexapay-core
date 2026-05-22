/**
 * Broker-neutral payment event handler. The adapter owns transport details
 * (offsets, dead-letter publishing) and hands the raw payload to the
 * application, which validates and settles it.
 */
export type PaymentEventHandler = (raw: string) => Promise<void>;

export interface PaymentEventConsumer {
  start(handler: PaymentEventHandler): Promise<void>;
  stop(): Promise<void>;
}
