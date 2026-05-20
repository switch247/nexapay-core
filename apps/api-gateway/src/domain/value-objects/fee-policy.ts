import { ValidationError } from '../errors/domain-error';
import { Money } from './money';

const BASIS_POINTS = 10_000n;

/**
 * Platform pricing: a proportional component in basis points plus a fixed
 * component in minor units. Arithmetic stays in `bigint` and rounds the
 * proportional part down, i.e. never charges more than the advertised rate.
 */
export class FeePolicy {
  constructor(
    readonly basisPoints: number,
    readonly fixedMinor: bigint,
  ) {
    if (
      !Number.isInteger(basisPoints) ||
      basisPoints < 0 ||
      basisPoints > Number(BASIS_POINTS)
    ) {
      throw new ValidationError('Fee rate must be between 0 and 10000 bps');
    }

    if (fixedMinor < 0n) {
      throw new ValidationError('Fixed fee must not be negative');
    }
  }

  calculate(amount: Money): Money {
    const proportional =
      (amount.amount * BigInt(this.basisPoints)) / BASIS_POINTS;
    const fee = proportional + this.fixedMinor;

    if (fee >= amount.amount) {
      throw new ValidationError('amount must be greater than the platform fee');
    }

    return Money.fromMinor(fee, amount.currency);
  }
}
