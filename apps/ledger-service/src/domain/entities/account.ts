import {
  type LedgerAccountType,
  type LedgerDirection,
} from '@nexapay/contracts';

import {
  AccountNotFoundError,
  InsufficientFundsError,
  InvalidLedgerRequestError,
  CurrencyMismatchError,
} from '../errors/ledger-domain.error';
import type { Money } from '../value-objects/money';

const TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9:_-]{2,63}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MIN_NAME = 2;
const MAX_NAME = 120;

export interface AccountProps {
  readonly merchantId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly type: LedgerAccountType;
  readonly name: string;
  /** Credit-positive balance; credits increase, debits decrease. */
  readonly balance: Money;
  readonly allowNegative: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * Ledger account. Accounts are created at zero and only ever change through a
 * balanced journal transaction, so no endpoint can mint money directly.
 */
export class Account {
  private constructor(private readonly props: AccountProps) {}

  static create(input: {
    merchantId: string;
    accountId: string;
    currency: string;
    type: LedgerAccountType;
    name: string;
    allowNegative: boolean;
    now: Date;
    zeroBalance: Money;
  }): Account {
    if (!TENANT_PATTERN.test(input.merchantId)) {
      throw new InvalidLedgerRequestError('Invalid merchantId');
    }

    if (!ACCOUNT_ID_PATTERN.test(input.accountId)) {
      throw new InvalidLedgerRequestError(
        'accountId must be a lower-case slug (3-64 chars, [a-z0-9:_-])',
      );
    }

    if (!CURRENCY_PATTERN.test(input.currency)) {
      throw new InvalidLedgerRequestError('Invalid currency code');
    }

    const name = input.name.trim();
    if (name.length < MIN_NAME || name.length > MAX_NAME) {
      throw new InvalidLedgerRequestError(
        `Account name must be between ${MIN_NAME} and ${MAX_NAME} characters`,
      );
    }

    if (input.zeroBalance.currency !== input.currency) {
      throw new CurrencyMismatchError(
        input.currency,
        input.zeroBalance.currency,
      );
    }

    return new Account({
      merchantId: input.merchantId,
      accountId: input.accountId,
      currency: input.currency,
      type: input.type,
      name,
      balance: input.zeroBalance,
      allowNegative: input.allowNegative,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: AccountProps): Account {
    return new Account(props);
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get accountId(): string {
    return this.props.accountId;
  }

  get currency(): string {
    return this.props.currency;
  }

  get type(): LedgerAccountType {
    return this.props.type;
  }

  get name(): string {
    return this.props.name;
  }

  get balance(): Money {
    return this.props.balance;
  }

  get allowNegative(): boolean {
    return this.props.allowNegative;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  /**
   * Applies one journal line. A debit of a merchant liability reduces what the
   * platform owes, so it is rejected once the balance would go negative unless
   * the account explicitly allows it (clearing/funding accounts).
   */
  withMovement(direction: LedgerDirection, amount: Money, now: Date): Account {
    if (amount.currency !== this.props.currency) {
      throw new CurrencyMismatchError(this.props.currency, amount.currency);
    }

    const delta = direction === 'CREDIT' ? amount : amount.negate();
    const next = this.props.balance.add(delta);

    if (!this.props.allowNegative && next.isNegative()) {
      throw new InsufficientFundsError(this.props.accountId);
    }

    return new Account({
      ...this.props,
      balance: next,
      updatedAt: now,
    });
  }

  /** Defensive guard used when a repository lookup returns nothing. */
  static assertFound(account: Account | null, accountId: string): Account {
    if (account === null) {
      throw new AccountNotFoundError(accountId);
    }

    return account;
  }
}
