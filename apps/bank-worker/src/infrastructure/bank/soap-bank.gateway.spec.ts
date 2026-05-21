import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';
import {
  BankAccountStatus,
  BankErrorCode,
  BankGatewayError,
  BankTransferStatus,
} from '@nexapay/contracts';

import {
  SoapBankGateway,
  type SoapBankClient,
  type SoapBankClientFactory,
} from './soap-bank.gateway';

const ACCOUNT = {
  accountNumber: '1000000001',
  accountName: 'NexaPay Settlement',
  currency: 'USD',
  balance: '100000000',
  status: 'ACTIVE',
} as const;

const TRANSFER = {
  transferId: 'payout-0001',
  bankReference: 'BNK-0123456789AB',
  status: 'COMPLETED',
  amount: '25000',
  currency: 'USD',
  createdAt: '2026-11-20T10:00:00.000Z',
  replayed: false,
} as const;

function fakeClient(overrides: Partial<SoapBankClient> = {}): SoapBankClient {
  return {
    GetAccountAsync: jest.fn(async () => [{ ...ACCOUNT }]),
    SubmitTransferAsync: jest.fn(async () => [{ ...TRANSFER }]),
    GetTransferStatusAsync: jest.fn(async () => [{ ...TRANSFER }]),
    ...overrides,
  };
}

function build(factory: SoapBankClientFactory): SoapBankGateway {
  const config = new ConfigService<Env, true>({
    BANK_SOAP_URL: 'http://127.0.0.1:4011/bank/soap',
    BANK_SOAP_TIMEOUT_MS: 250,
  } as Env);

  return new SoapBankGateway(config, factory);
}

function faultError(
  faultcode: string,
  faultstring: string,
): Error & { root: unknown } {
  const error = new Error(`${faultcode}: ${faultstring}`) as Error & {
    root: unknown;
  };

  error.root = {
    Envelope: {
      Body: {
        Fault: {
          faultcode: { $value: faultcode },
          faultstring: { $value: faultstring },
        },
      },
    },
  };

  return error;
}

describe('SoapBankGateway', () => {
  it('reads an account and applies the configured deadline', async () => {
    const client = fakeClient();
    const gateway = build(async () => client);

    const account = await gateway.getAccount('1000000001');

    expect(account).toEqual({
      accountNumber: '1000000001',
      accountName: 'NexaPay Settlement',
      currency: 'USD',
      balance: '100000000',
      status: BankAccountStatus.ACTIVE,
    });
    expect(client.GetAccountAsync).toHaveBeenCalledWith(
      { accountNumber: '1000000001' },
      { timeout: 250 },
    );
  });

  it('sends the transfer exactly as the contract describes', async () => {
    const client = fakeClient();
    const gateway = build(async () => client);

    const transfer = await gateway.submitTransfer({
      transferId: 'payout-0001',
      debitAccount: '1000000001',
      creditAccount: '1000000002',
      amount: '25000',
      currency: 'USD',
      reference: 'Settlement payout',
    });

    expect(transfer).toMatchObject({
      transferId: 'payout-0001',
      status: BankTransferStatus.COMPLETED,
      amount: '25000',
      replayed: false,
    });
    expect(client.SubmitTransferAsync).toHaveBeenCalledWith(
      {
        transferId: 'payout-0001',
        debitAccount: '1000000001',
        creditAccount: '1000000002',
        amount: '25000',
        currency: 'USD',
        reference: 'Settlement payout',
      },
      { timeout: 250 },
    );
  });

  it('accepts an XML boolean rendered as a string', async () => {
    const client = fakeClient({
      GetTransferStatusAsync: jest.fn(async () => [
        { ...TRANSFER, replayed: 'true' },
      ]),
    });
    const gateway = build(async () => client);

    await expect(
      gateway.getTransferStatus('payout-0001'),
    ).resolves.toMatchObject({ replayed: true });
  });

  it('restores the fault code from the parsed envelope', async () => {
    const client = fakeClient({
      SubmitTransferAsync: jest.fn(async () => {
        throw faultError(
          BankErrorCode.INSUFFICIENT_FUNDS,
          'Account has insufficient funds',
        );
      }),
    });
    const gateway = build(async () => client);

    await expect(
      gateway.submitTransfer({
        transferId: 'payout-0001',
        debitAccount: '1000000002',
        creditAccount: '1000000001',
        amount: '999999999',
        currency: 'USD',
        reference: 'Too much',
      }),
    ).rejects.toMatchObject({
      name: 'BankGatewayError',
      code: BankErrorCode.INSUFFICIENT_FUNDS,
      message: 'Account has insufficient funds',
    });
  });

  it('falls back to the faultcode prefix in the error message', async () => {
    const client = fakeClient({
      GetAccountAsync: jest.fn(async () => {
        throw new Error(`${BankErrorCode.INVALID_ACCOUNT}: Account 42 is gone`);
      }),
    });
    const gateway = build(async () => client);

    await expect(gateway.getAccount('42')).rejects.toMatchObject({
      code: BankErrorCode.INVALID_ACCOUNT,
      message: 'Account 42 is gone',
    });
  });

  it('maps an unknown fault code to an upstream fault', async () => {
    const client = fakeClient({
      GetAccountAsync: jest.fn(async () => {
        throw faultError('SOMETHING_NEW', 'Unexpected');
      }),
    });
    const gateway = build(async () => client);

    await expect(gateway.getAccount('1000000001')).rejects.toMatchObject({
      code: BankErrorCode.UPSTREAM_FAULT,
    });
  });

  it('maps the client deadline to TIMEOUT', async () => {
    const timeout = Object.assign(new Error('timeout of 250ms exceeded'), {
      code: 'ECONNABORTED',
    });
    const client = fakeClient({
      GetAccountAsync: jest.fn(async () => {
        throw timeout;
      }),
    });
    const gateway = build(async () => client);

    await expect(gateway.getAccount('1000000001')).rejects.toMatchObject({
      code: BankErrorCode.TIMEOUT,
    });
  });

  it('maps an unreachable endpoint to UNAVAILABLE', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    });
    const gateway = build(async () => {
      throw refused;
    });

    await expect(gateway.getAccount('1000000001')).rejects.toMatchObject({
      code: BankErrorCode.UNAVAILABLE,
    });
  });

  it('maps invalid XML to MALFORMED_RESPONSE', async () => {
    const parseError = Object.assign(new Error('Unexpected close tag'), {
      body: '<soap:Envelope><soap:Body><broken>',
    });
    const client = fakeClient({
      GetAccountAsync: jest.fn(async () => {
        throw parseError;
      }),
    });
    const gateway = build(async () => client);

    await expect(gateway.getAccount('1000000001')).rejects.toMatchObject({
      code: BankErrorCode.MALFORMED_RESPONSE,
    });
  });

  it('rejects a well-formed but incomplete payload', async () => {
    const client = fakeClient({
      GetAccountAsync: jest.fn(async () => [
        { accountNumber: '1000000001', status: 'ACTIVE' },
      ]),
    });
    const gateway = build(async () => client);

    await expect(gateway.getAccount('1000000001')).rejects.toMatchObject({
      code: BankErrorCode.MALFORMED_RESPONSE,
    });
  });

  it('retries client creation after a failure', async () => {
    const client = fakeClient();
    const factory = jest
      .fn<Promise<SoapBankClient>, [string, number]>()
      .mockRejectedValueOnce(new Error('bank starting'))
      .mockResolvedValue(client);
    const gateway = build(factory);

    await expect(gateway.getAccount('1000000001')).rejects.toBeInstanceOf(
      BankGatewayError,
    );
    await expect(gateway.getAccount('1000000001')).resolves.toMatchObject({
      accountNumber: '1000000001',
    });

    expect(factory).toHaveBeenCalledTimes(2);
  });
});
