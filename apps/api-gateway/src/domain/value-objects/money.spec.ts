import { ValidationError } from '../errors/domain-error';
import { Money } from './money';

describe('gateway Money', () => {
  it('parses integer minor units exactly', () => {
    const money = Money.positive('9223372036854775807', 'USD');

    expect(money.toMinorUnits()).toBe('9223372036854775807');
  });

  it('rejects floats, signs and zero', () => {
    for (const value of ['10.50', '-1', '0', '1,000', ' 10', '']) {
      expect(() => Money.positive(value, 'USD')).toThrow(ValidationError);
    }
  });

  it('adds and subtracts within one currency', () => {
    const ten = Money.positive('1000', 'USD');
    const five = Money.positive('500', 'USD');

    expect(ten.add(five).toMinorUnits()).toBe('1500');
    expect(ten.subtract(five).toMinorUnits()).toBe('500');
    expect(ten.subtract(ten).isZero()).toBe(true);
  });

  it('refuses cross-currency arithmetic and negative results', () => {
    expect(() =>
      Money.positive('100', 'USD').add(Money.positive('100', 'EUR')),
    ).toThrow(ValidationError);
    expect(() =>
      Money.positive('100', 'USD').subtract(Money.positive('200', 'USD')),
    ).toThrow(ValidationError);
  });
});
