import { LedgerAccountType } from '@nexapay/contracts';

import {
  CurrencyMismatchError,
  InsufficientFundsError,
  InvalidLedgerRequestError,
} from '../errors/ledger-domain.error';
import { Money } from '../value-objects/money';
import { Account } from './account';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const MERCHANT = '11111111-1111-4111-8111-111111111111';

function createAccount(overrides: { allowNegative?: boolean } = {}): Account {
  return Account.create({
    merchantId: MERCHANT,
    accountId: 'merchant:payable',
    currency: 'USD',
    type: LedgerAccountType.LIABILITY,
    name: 'Merchant payable',
    allowNegative: overrides.allowNegative ?? false,
    now: NOW,
    zeroBalance: Money.zero('USD'),
  });
}

describe('Account', () => {
  it('starts at zero and increases on credit', () => {
    const account = createAccount().withMovement(
      'CREDIT',
      Money.parse('10000', 'USD'),
      NOW,
    );

    expect(account.balance.toMinorUnits()).toBe('10000');
  });

  it('decreases on debit', () => {
    const account = createAccount()
      .withMovement('CREDIT', Money.parse('10000', 'USD'), NOW)
      .withMovement('DEBIT', Money.parse('4000', 'USD'), NOW);

    expect(account.balance.toMinorUnits()).toBe('6000');
  });

  it('rejects a debit that would overdraw unless allowNegative is set', () => {
    expect(() =>
      createAccount().withMovement('DEBIT', Money.parse('1', 'USD'), NOW),
    ).toThrow(InsufficientFundsError);

    const clearing = createAccount({ allowNegative: true }).withMovement(
      'DEBIT',
      Money.parse('1', 'USD'),
      NOW,
    );
    expect(clearing.balance.toMinorUnits()).toBe('-1');
  });

  it('rejects movements in a different currency', () => {
    expect(() =>
      createAccount().withMovement('CREDIT', Money.parse('100', 'EUR'), NOW),
    ).toThrow(CurrencyMismatchError);
  });

  it('validates tenant, account id, currency and name', () => {
    const base = {
      merchantId: MERCHANT,
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Merchant payable',
      allowNegative: false,
      now: NOW,
      zeroBalance: Money.zero('USD'),
    };

    expect(() => Account.create({ ...base, accountId: 'Bad Id' })).toThrow(
      InvalidLedgerRequestError,
    );
    expect(() => Account.create({ ...base, merchantId: 'x' })).toThrow(
      InvalidLedgerRequestError,
    );
    expect(() => Account.create({ ...base, currency: 'usd' })).toThrow(
      InvalidLedgerRequestError,
    );
    expect(() => Account.create({ ...base, name: 'x' })).toThrow(
      InvalidLedgerRequestError,
    );
  });

  it('rejects a zero balance in another currency', () => {
    expect(() =>
      Account.create({
        merchantId: MERCHANT,
        accountId: 'merchant:payable',
        currency: 'USD',
        type: LedgerAccountType.LIABILITY,
        name: 'Merchant payable',
        allowNegative: false,
        now: NOW,
        zeroBalance: Money.zero('EUR'),
      }),
    ).toThrow(CurrencyMismatchError);
  });
});
