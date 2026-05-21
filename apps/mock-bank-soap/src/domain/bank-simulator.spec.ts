import { BankAccountStatus, BankErrorCode } from '@nexapay/contracts';

import { BankSimulationError, BankSimulator } from './bank-simulator';

const TRANSFER = {
  transferId: 'payout-0001',
  debitAccount: '1000000001',
  creditAccount: '1000000002',
  amount: '25000',
  currency: 'USD',
  reference: 'Settlement payout',
} as const;

function expectCode(error: unknown, code: BankErrorCode): void {
  expect(error).toBeInstanceOf(BankSimulationError);
  expect((error as BankSimulationError).code).toBe(code);
}

describe('BankSimulator', () => {
  let bank: BankSimulator;

  beforeEach(() => {
    bank = new BankSimulator();
  });

  it('seeds deterministic accounts and restores them on reset', () => {
    expect(bank.getAccount('1000000001')).toMatchObject({
      accountName: 'NexaPay Settlement',
      currency: 'USD',
      balance: 100_000_000n,
      status: BankAccountStatus.ACTIVE,
    });
    expect(bank.getAccount('1000000003').status).toBe(
      BankAccountStatus.BLOCKED,
    );

    bank.submitTransfer(TRANSFER);
    bank.reset();

    expect(bank.getAccount('1000000001').balance).toBe(100_000_000n);
    expect(() => bank.getTransferStatus(TRANSFER.transferId)).toThrow(
      BankSimulationError,
    );
  });

  it('moves funds between accounts and records the transfer', () => {
    const { transfer, replayed } = bank.submitTransfer(TRANSFER);

    expect(replayed).toBe(false);
    expect(transfer).toMatchObject({
      transferId: TRANSFER.transferId,
      debitAccount: '1000000001',
      creditAccount: '1000000002',
      amount: 25_000n,
      currency: 'USD',
      status: 'COMPLETED',
    });
    expect(transfer.bankReference).toMatch(/^BNK-[0-9A-F]{12}$/);

    expect(bank.getAccount('1000000001').balance).toBe(100_000_000n - 25_000n);
    expect(bank.getAccount('1000000002').balance).toBe(500_000n + 25_000n);
    expect(bank.getTransferStatus(TRANSFER.transferId)).toEqual(transfer);
  });

  it('replays an identical transfer without moving money twice', () => {
    const first = bank.submitTransfer(TRANSFER);
    const replay = bank.submitTransfer(TRANSFER);

    expect(replay.replayed).toBe(true);
    expect(replay.transfer.bankReference).toBe(first.transfer.bankReference);
    expect(bank.getAccount('1000000001').balance).toBe(100_000_000n - 25_000n);
  });

  it('rejects a transferId reused with a different payload', () => {
    bank.submitTransfer(TRANSFER);

    expect(() => bank.submitTransfer({ ...TRANSFER, amount: '25001' })).toThrow(
      BankSimulationError,
    );

    try {
      bank.submitTransfer({ ...TRANSFER, amount: '25001' });
    } catch (error) {
      expectCode(error, BankErrorCode.DUPLICATE_REFERENCE);
    }

    expect(bank.getAccount('1000000001').balance).toBe(100_000_000n - 25_000n);
  });

  it('rejects insufficient funds without touching balances', () => {
    try {
      bank.submitTransfer({
        ...TRANSFER,
        debitAccount: '1000000002',
        creditAccount: '1000000001',
        amount: '500001',
      });
    } catch (error) {
      expectCode(error, BankErrorCode.INSUFFICIENT_FUNDS);
    }

    expect(bank.getAccount('1000000002').balance).toBe(500_000n);
    expect(bank.getAccount('1000000001').balance).toBe(100_000_000n);
  });

  it('rejects blocked accounts, unknown accounts and currency mismatches', () => {
    const blocked = () =>
      bank.submitTransfer({ ...TRANSFER, debitAccount: '1000000003' });
    const unknown = () =>
      bank.submitTransfer({ ...TRANSFER, creditAccount: '9999999999' });
    const mismatch = () =>
      bank.submitTransfer({ ...TRANSFER, currency: 'EUR' });

    try {
      blocked();
    } catch (error) {
      expectCode(error, BankErrorCode.ACCOUNT_BLOCKED);
    }
    try {
      unknown();
    } catch (error) {
      expectCode(error, BankErrorCode.INVALID_ACCOUNT);
    }
    try {
      mismatch();
    } catch (error) {
      expectCode(error, BankErrorCode.CURRENCY_MISMATCH);
    }
  });

  it('rejects a transfer to the same account', () => {
    try {
      bank.submitTransfer({
        ...TRANSFER,
        creditAccount: TRANSFER.debitAccount,
      });
    } catch (error) {
      expectCode(error, BankErrorCode.INVALID_REQUEST);
    }
  });

  it('validates identifiers, amounts and references', () => {
    const cases = [
      { ...TRANSFER, transferId: 'short' },
      { ...TRANSFER, amount: '0' },
      { ...TRANSFER, amount: '10.50' },
      { ...TRANSFER, amount: '-1' },
      { ...TRANSFER, currency: 'usd' },
      { ...TRANSFER, reference: '   ' },
    ];

    for (const input of cases) {
      try {
        bank.submitTransfer(input);
        throw new Error('expected a BankSimulationError');
      } catch (error) {
        expectCode(error, BankErrorCode.INVALID_REQUEST);
      }
    }
  });

  it('reports an unknown transfer', () => {
    try {
      bank.getTransferStatus('payout-missing');
    } catch (error) {
      expectCode(error, BankErrorCode.TRANSFER_NOT_FOUND);
    }
  });
});
