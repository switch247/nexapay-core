import { createHash } from 'node:crypto';

import {
  BankAccountStatus,
  BankErrorCode,
  BankTransferStatus,
} from '@nexapay/contracts';

const ACCOUNT_PATTERN = /^\d{6,20}$/;
const TRANSFER_ID_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const AMOUNT_PATTERN = /^[1-9]\d{0,18}$/;
const MAX_REFERENCE = 140;

export interface SimulatedAccount {
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  balance: bigint;
  status: BankAccountStatus;
}

export interface SimulatedTransfer {
  readonly transferId: string;
  readonly bankReference: string;
  readonly debitAccount: string;
  readonly creditAccount: string;
  readonly amount: bigint;
  readonly currency: string;
  readonly reference: string;
  readonly fingerprint: string;
  readonly status: BankTransferStatus;
  readonly createdAt: string;
}

export interface SubmitTransferInput {
  readonly transferId: string;
  readonly debitAccount: string;
  readonly creditAccount: string;
  readonly amount: string;
  readonly currency: string;
  readonly reference: string;
}

export class BankSimulationError extends Error {
  constructor(
    readonly code: BankErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'BankSimulationError';
  }
}

interface SeedAccount {
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  readonly balance: bigint;
  readonly status: BankAccountStatus;
}

const SEED_ACCOUNTS: readonly SeedAccount[] = [
  {
    accountNumber: '1000000001',
    accountName: 'NexaPay Settlement',
    currency: 'USD',
    balance: 100_000_000n,
    status: BankAccountStatus.ACTIVE,
  },
  {
    accountNumber: '1000000002',
    accountName: 'Legacy Merchant',
    currency: 'USD',
    balance: 500_000n,
    status: BankAccountStatus.ACTIVE,
  },
  {
    accountNumber: '1000000003',
    accountName: 'Blocked Merchant',
    currency: 'USD',
    balance: 0n,
    status: BankAccountStatus.BLOCKED,
  },
  {
    accountNumber: '2000000001',
    accountName: 'Euro Settlement',
    currency: 'EUR',
    balance: 250_000n,
    status: BankAccountStatus.ACTIVE,
  },
];

/**
 * In-memory legacy bank. Single-threaded, so a debit/credit pair is atomic by
 * construction; the only persistence is process memory, which is exactly what
 * a simulator should have.
 */
export class BankSimulator {
  private accounts = new Map<string, SimulatedAccount>();
  private transfers = new Map<string, SimulatedTransfer>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.accounts = new Map(
      SEED_ACCOUNTS.map((seed) => [seed.accountNumber, { ...seed }]),
    );
    this.transfers = new Map();
  }

  getAccount(accountNumber: string): SimulatedAccount {
    return this.requireAccount(accountNumber);
  }

  submitTransfer(input: SubmitTransferInput): {
    readonly transfer: SimulatedTransfer;
    readonly replayed: boolean;
  } {
    const transferId = requirePattern(
      input.transferId,
      TRANSFER_ID_PATTERN,
      'transferId must be 8-64 characters of [A-Za-z0-9._:-]',
    );
    const currency = requirePattern(
      input.currency,
      CURRENCY_PATTERN,
      'currency must be a 3-letter ISO code',
    );
    const amount = parseAmount(input.amount);
    const reference = requireReference(input.reference);
    const fingerprint = fingerprintOf({
      debitAccount: input.debitAccount,
      creditAccount: input.creditAccount,
      amount: input.amount,
      currency,
      reference,
    });

    // Replays are answered before any balance check: the transfer already
    // happened, so the caller must see the original result even if the
    // accounts have moved on.
    const existing = this.transfers.get(transferId);

    if (existing !== undefined) {
      if (existing.fingerprint !== fingerprint) {
        throw new BankSimulationError(
          BankErrorCode.DUPLICATE_REFERENCE,
          `transferId ${transferId} was already used with a different payload`,
        );
      }

      return { transfer: existing, replayed: true };
    }

    if (input.debitAccount === input.creditAccount) {
      throw new BankSimulationError(
        BankErrorCode.INVALID_REQUEST,
        'debitAccount and creditAccount must differ',
      );
    }

    const debit = this.requireAccount(input.debitAccount);
    const credit = this.requireAccount(input.creditAccount);

    if (debit.status !== BankAccountStatus.ACTIVE) {
      throw new BankSimulationError(
        BankErrorCode.ACCOUNT_BLOCKED,
        `Account ${debit.accountNumber} is blocked`,
      );
    }

    if (credit.status !== BankAccountStatus.ACTIVE) {
      throw new BankSimulationError(
        BankErrorCode.ACCOUNT_BLOCKED,
        `Account ${credit.accountNumber} is blocked`,
      );
    }

    if (debit.currency !== currency || credit.currency !== currency) {
      throw new BankSimulationError(
        BankErrorCode.CURRENCY_MISMATCH,
        `Transfer currency ${currency} does not match the account currency`,
      );
    }

    if (debit.balance < amount) {
      throw new BankSimulationError(
        BankErrorCode.INSUFFICIENT_FUNDS,
        `Account ${debit.accountNumber} has insufficient funds`,
      );
    }

    debit.balance -= amount;
    credit.balance += amount;

    const transfer: SimulatedTransfer = {
      transferId,
      bankReference: bankReferenceFor(transferId),
      debitAccount: debit.accountNumber,
      creditAccount: credit.accountNumber,
      amount,
      currency,
      reference,
      fingerprint,
      status: BankTransferStatus.COMPLETED,
      createdAt: new Date().toISOString(),
    };

    this.transfers.set(transferId, transfer);

    return { transfer, replayed: false };
  }

  getTransferStatus(transferId: string): SimulatedTransfer {
    const transfer = this.transfers.get(transferId);

    if (transfer === undefined) {
      throw new BankSimulationError(
        BankErrorCode.TRANSFER_NOT_FOUND,
        `Transfer ${transferId} was not found`,
      );
    }

    return transfer;
  }

  private requireAccount(accountNumber: string): SimulatedAccount {
    const normalized = requirePattern(
      accountNumber,
      ACCOUNT_PATTERN,
      'accountNumber must be 6-20 digits',
    );
    const account = this.accounts.get(normalized);

    if (account === undefined) {
      throw new BankSimulationError(
        BankErrorCode.INVALID_ACCOUNT,
        `Account ${normalized} does not exist`,
      );
    }

    return account;
  }
}

function requirePattern(
  value: string,
  pattern: RegExp,
  message: string,
): string {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new BankSimulationError(BankErrorCode.INVALID_REQUEST, message);
  }

  return value;
}

function requireReference(value: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';

  if (trimmed.length === 0 || trimmed.length > MAX_REFERENCE) {
    throw new BankSimulationError(
      BankErrorCode.INVALID_REQUEST,
      `reference must be 1-${MAX_REFERENCE} characters`,
    );
  }

  return trimmed;
}

function parseAmount(value: string): bigint {
  if (typeof value !== 'string' || !AMOUNT_PATTERN.test(value)) {
    throw new BankSimulationError(
      BankErrorCode.INVALID_REQUEST,
      'amount must be a positive integer string of minor units',
    );
  }

  return BigInt(value);
}

function fingerprintOf(input: {
  readonly debitAccount: string;
  readonly creditAccount: string;
  readonly amount: string;
  readonly currency: string;
  readonly reference: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        debitAccount: input.debitAccount,
        creditAccount: input.creditAccount,
        amount: input.amount,
        currency: input.currency,
        reference: input.reference,
      }),
      'utf8',
    )
    .digest('hex');
}

function bankReferenceFor(transferId: string): string {
  const digest = createHash('sha256')
    .update(transferId, 'utf8')
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();

  return `BNK-${digest}`;
}
