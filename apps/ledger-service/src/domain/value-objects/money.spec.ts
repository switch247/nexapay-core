import {
  CurrencyMismatchError,
  InvalidAmountError,
} from '../errors/ledger-domain.error';
import { Money } from './money';

describe('Money', () => {
  it('parses integer minor units without floating point', () => {
    const money = Money.parse('9223372036854775807', 'USD');

    expect(money.toMinorUnits()).toBe('9223372036854775807');
    expect(money.amount).toBe(9223372036854775807n);
  });

  it('rejects floats, separators and blank values', () => {
    for (const value of ['10.50', '1,000', '1e3', '', ' 10']) {
      expect(() => Money.parse(value, 'USD')).toThrow(InvalidAmountError);
    }
  });

  it('requires a three-letter upper-case currency', () => {
    expect(() => Money.zero('usd')).toThrow(InvalidAmountError);
    expect(() => Money.zero('US')).toThrow(InvalidAmountError);
  });

  it('adds, subtracts and negates exactly', () => {
    const ten = Money.parse('1000', 'USD');
    const five = Money.parse('500', 'USD');

    expect(ten.add(five).toMinorUnits()).toBe('1500');
    expect(ten.subtract(five).toMinorUnits()).toBe('500');
    expect(ten.subtract(Money.parse('2500', 'USD')).toMinorUnits()).toBe(
      '-1500',
    );
    expect(ten.negate().toMinorUnits()).toBe('-1000');
  });

  it('refuses arithmetic across currencies', () => {
    expect(() =>
      Money.parse('100', 'USD').add(Money.parse('100', 'EUR')),
    ).toThrow(CurrencyMismatchError);
  });

  it('enforces strictly positive entry amounts', () => {
    expect(() => Money.positive('0', 'USD')).toThrow(InvalidAmountError);
    expect(() => Money.positive('-1', 'USD')).toThrow(InvalidAmountError);
    expect(Money.positive('1', 'USD').isPositive()).toBe(true);
  });
});
