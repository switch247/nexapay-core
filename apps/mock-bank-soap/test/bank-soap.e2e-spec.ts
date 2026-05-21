import { get as httpGet, request as httpRequest } from 'node:http';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '@nexapay/common';
import { createClientAsync, type Client } from 'soap';
import request from 'supertest';

import { MockBankSoapModule } from '../src/mock-bank-soap.module';

jest.setTimeout(60_000);

const SOAP_URL = 'http://127.0.0.1:40110/bank/soap';

const TRANSFER = {
  transferId: 'e2e-payout-0001',
  debitAccount: '1000000001',
  creditAccount: '1000000002',
  amount: '25000',
  currency: 'USD',
  reference: 'Settlement payout',
} as const;

describe('mock bank SOAP (e2e)', () => {
  let app: NestExpressApplication;
  let client: Client;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockBankSoapModule],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();

    client = await createClientAsync(SOAP_URL);
    // The WSDL advertises the default sandbox port; this suite pins another.
    client.setEndpoint(SOAP_URL);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await request(app.getHttpServer())
      .post('/api/v1/mock-bank/reset')
      .expect(200);
  });

  async function configureChaos(
    mode: string,
    latencyMs?: number,
  ): Promise<void> {
    await request(app.getHttpServer())
      .put('/api/v1/mock-bank/chaos')
      .send({ mode, ...(latencyMs === undefined ? {} : { latencyMs }) })
      .expect(200);
  }

  it('serves the WSDL and describes the three operations', () => {
    const description = client.describe() as Record<string, unknown>;
    const bank = description.BankService as {
      BankPort: Record<string, unknown>;
    };

    expect(Object.keys(bank.BankPort)).toEqual(
      expect.arrayContaining([
        'GetAccount',
        'SubmitTransfer',
        'GetTransferStatus',
      ]),
    );
  });

  it('returns the WSDL over HTTP GET', async () => {
    const body = await readUrl(SOAP_URL);

    expect(body).toContain('<definitions');
    expect(body).toContain('urn:nexapay:bank:v1');
    expect(body).toContain('SubmitTransfer');
  });

  it('reads a seeded account with a string balance', async () => {
    const [account] = await client.GetAccountAsync({
      accountNumber: '1000000001',
    });

    expect(account).toMatchObject({
      accountNumber: '1000000001',
      accountName: 'NexaPay Settlement',
      currency: 'USD',
      balance: '100000000',
      status: 'ACTIVE',
    });
  });

  it('moves funds, records the transfer and replays it', async () => {
    const [transfer] = await client.SubmitTransferAsync({ ...TRANSFER });

    expect(transfer).toMatchObject({
      transferId: TRANSFER.transferId,
      status: 'COMPLETED',
      amount: '25000',
      currency: 'USD',
      replayed: false,
    });
    expect(transfer.bankReference).toMatch(/^BNK-[0-9A-F]{12}$/);

    const [replay] = await client.SubmitTransferAsync({ ...TRANSFER });
    expect(replay.replayed).toBe(true);
    expect(replay.bankReference).toBe(transfer.bankReference);

    const [debit] = await client.GetAccountAsync({
      accountNumber: '1000000001',
    });
    const [credit] = await client.GetAccountAsync({
      accountNumber: '1000000002',
    });

    expect(debit.balance).toBe('99975000');
    expect(credit.balance).toBe('525000');

    const [status] = await client.GetTransferStatusAsync({
      transferId: TRANSFER.transferId,
    });
    expect(status).toMatchObject({
      transferId: TRANSFER.transferId,
      status: 'COMPLETED',
    });
  });

  it('rejects the same transferId with a different payload', async () => {
    await client.SubmitTransferAsync({ ...TRANSFER });

    await expect(
      client.SubmitTransferAsync({ ...TRANSFER, amount: '25001' }),
    ).rejects.toThrow(/DUPLICATE_REFERENCE/);
  });

  it('rejects insufficient funds as a typed SOAP fault', async () => {
    await expect(
      client.SubmitTransferAsync({
        ...TRANSFER,
        transferId: 'e2e-payout-poor',
        debitAccount: '1000000002',
        creditAccount: '1000000001',
        amount: '500001',
      }),
    ).rejects.toThrow(/INSUFFICIENT_FUNDS/);
  });

  it('rejects a blocked account and an unknown transfer', async () => {
    await expect(
      client.SubmitTransferAsync({
        ...TRANSFER,
        transferId: 'e2e-payout-blocked',
        debitAccount: '1000000003',
      }),
    ).rejects.toThrow(/ACCOUNT_BLOCKED/);

    await expect(
      client.GetTransferStatusAsync({ transferId: 'missing-transfer' }),
    ).rejects.toThrow(/TRANSFER_NOT_FOUND/);
  });

  it('injects an upstream fault through the control API', async () => {
    await configureChaos('fault');

    await expect(
      client.GetAccountAsync({ accountNumber: '1000000001' }),
    ).rejects.toThrow(/UPSTREAM_FAULT/);
  });

  it('injects malformed XML through the control API', async () => {
    await configureChaos('malformed');

    const response = await postXml(SOAP_URL, '<GetAccountRequest/>');

    expect(response.body).toContain('</soap:Envelope></soap:Body>');
    expect(response.body).not.toContain('NexaPay Settlement');
  });

  it('lets the client deadline expire in timeout mode', async () => {
    await configureChaos('timeout');

    await expect(
      client.GetAccountAsync({ accountNumber: '1000000001' }, { timeout: 300 }),
    ).rejects.toThrow(/timeout/i);
  });

  it('delays the response in latency mode', async () => {
    await configureChaos('latency', 150);

    const startedAt = Date.now();
    const [account] = await client.GetAccountAsync({
      accountNumber: '1000000001',
    });

    expect(account.accountNumber).toBe('1000000001');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(140);
  });

  it('validates the chaos payload', async () => {
    await request(app.getHttpServer())
      .put('/api/v1/mock-bank/chaos')
      .send({ mode: 'explode' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/v1/mock-bank/chaos')
      .send({ mode: 'latency', latencyMs: -1 })
      .expect(400);
  });
});

function readUrl(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    httpGet(url, (response) => {
      const chunks: Buffer[] = [];

      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      response.on('error', reject);
    }).on('error', reject);
  });
}

function postXml(url: string, body: string): Promise<{ body: string }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'text/xml; charset=utf-8' },
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({ body: Buffer.concat(chunks).toString('utf8') }),
        );
        response.on('error', reject);
      },
    );

    request.on('error', reject);
    request.end(body);
  });
}
