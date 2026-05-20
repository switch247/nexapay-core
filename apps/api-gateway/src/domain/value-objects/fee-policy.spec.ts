import { ValidationError } from '../errors/domain-error';
import { FeePolicy } from './fee-policy';
import { Money } from './money';

describe('FeePolicy', () => {
  it('charges basis points plus the fixed component, rounding down', () => {
    const policy = new FeePolicy(290, 30n);

    expect(
      policy.calculate(Money.positive('10000', 'USD')).toMinorUnits(),
    ).toBe('320');
    // 2.9% of 105 = 3.045 -> 3, plus 30.
    expect(policy.calculate(Money.positive('105', 'USD')).toMinorUnits()).toBe(
      '33',
    );
  });

  it('supports a zero-fee policy', () => {
    const policy = new FeePolicy(0, 0n);

    expect(policy.calculate(Money.positive('5000', 'USD')).isZero()).toBe(true);
  });

  it('rejects a fee that would consume the whole payment', () => {
    const policy = new FeePolicy(0, 30n);

    expect(() => policy.calculate(Money.positive('30', 'USD'))).toThrow(
      ValidationError,
    );
    expect(() => policy.calculate(Money.positive('10', 'USD'))).toThrow(
      ValidationError,
    );
  });

  it('rejects invalid rates', () => {
    expect(() => new FeePolicy(-1, 0n)).toThrow(ValidationError);
    expect(() => new FeePolicy(10_001, 0n)).toThrow(ValidationError);
    expect(() => new FeePolicy(1.5, 0n)).toThrow(ValidationError);
    expect(() => new FeePolicy(100, -1n)).toThrow(ValidationError);
  });
});
