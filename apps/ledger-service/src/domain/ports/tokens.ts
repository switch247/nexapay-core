export const LEDGER_REPOSITORY = Symbol('LEDGER_REPOSITORY');
export const CLOCK = Symbol('CLOCK');

export interface Clock {
  now(): Date;
}
