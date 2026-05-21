import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { Server as SoapServer, WSDL, type IServices } from 'soap';

import type { Env } from '@nexapay/common';
import { BankErrorCode } from '@nexapay/contracts';

import { ChaosService } from '../../application/chaos.service';
import {
  BankSimulationError,
  BankSimulator,
  type SimulatedAccount,
  type SimulatedTransfer,
} from '../../domain/bank-simulator';
import { BANK_WSDL } from './bank.wsdl';

/** SOAP path shared by the WSDL, the client URL and the adapter. */
export const BANK_SOAP_PATH = '/bank/soap';

const MAX_BODY_BYTES = 1_000_000;

/**
 * The error shape `soap` serialises into a SOAP 1.1 fault. The `faultcode`
 * carries the stable `BankErrorCode`, which is how the adapter restores a
 * typed failure without parsing prose.
 */
class SoapFaultError extends Error {
  readonly Fault: {
    readonly faultcode: string;
    readonly faultstring: string;
    readonly statusCode: number;
  };

  constructor(code: BankErrorCode, message: string) {
    super(message);
    this.name = 'SoapFaultError';
    this.Fault = {
      faultcode: code,
      faultstring: message,
      statusCode: 500,
    };
  }
}

/**
 * Serves the legacy SOAP endpoint on its own listener, separate from the
 * Nest HTTP port that exposes health and the chaos control API.
 *
 * Requests are handled manually instead of through `soap.listen` so chaos can
 * emit malformed XML or never answer at all; normal traffic is delegated to
 * `SoapServer.processRequest`, which gives the same envelope handling as the
 * library's listener.
 */
@Injectable()
export class SoapBankServer implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SoapBankServer.name);
  private readonly port: number;
  private readonly pending = new Set<ServerResponse>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private server: Server | null = null;
  private soap: SoapServer | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly bank: BankSimulator,
    private readonly chaos: ChaosService,
  ) {
    this.port = config.get('BANK_SOAP_PORT', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    const wsdl = new WSDL(BANK_WSDL, '', {});
    this.soap = new SoapServer(
      null,
      BANK_SOAP_PATH,
      this.buildServices(),
      wsdl,
    );

    this.server = createServer((req, res) => {
      void this.handle(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      const server = this.server;

      if (server === null) {
        reject(new Error('SOAP server was not created'));
        return;
      }

      server.once('error', reject);
      server.listen(this.port, '0.0.0.0', () => {
        server.off('error', reject);
        resolve();
      });
    });

    this.logger.log(
      `Legacy bank SOAP endpoint listening on http://0.0.0.0:${this.port}${BANK_SOAP_PATH}`,
    );
  }

  async onApplicationShutdown(): Promise<void> {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();

    for (const response of this.pending) {
      response.destroy();
    }
    this.pending.clear();

    const server = this.server;
    this.server = null;
    this.soap = null;

    if (server === null) {
      return;
    }

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      // Chaos tests leave requests deliberately hanging; closing only the
      // listener would keep the process alive forever.
      server.closeAllConnections();
    });
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://bank.local');

    if (req.method === 'GET' && this.isWsdlRequest(url)) {
      res.writeHead(200, {
        'content-type': 'text/xml; charset=utf-8',
        'content-length': Buffer.byteLength(BANK_WSDL, 'utf8'),
      });
      res.end(BANK_WSDL);
      return;
    }

    if (url.pathname !== BANK_SOAP_PATH) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const chaos = this.chaos.snapshot();

    try {
      if (chaos.mode === 'latency' && chaos.latencyMs > 0) {
        await this.sleep(chaos.latencyMs);
      }

      if (chaos.mode === 'fault') {
        this.writeFault(
          res,
          BankErrorCode.UPSTREAM_FAULT,
          'Injected upstream fault',
        );
        return;
      }

      if (chaos.mode === 'malformed') {
        res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
        // Mismatched tags make the strict SAX parser fail, which is what the
        // adapter must translate into MALFORMED_RESPONSE.
        res.end(
          '<?xml version="1.0" encoding="utf-8"?>' +
            '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
            '<soap:Body></soap:Envelope></soap:Body>',
        );
        return;
      }

      if (chaos.mode === 'timeout') {
        // Leave the request open. The adapter's per-call deadline aborts it.
        this.track(res);
        return;
      }

      const body = await readBody(req);
      const result = await this.requireSoap().processRequest(body, {
        url: req.url,
        method: req.method,
        headers: req.headers,
      });

      res.writeHead(result.statusCode, {
        ...result.headers,
        'content-type': 'text/xml; charset=utf-8',
      });
      res.end(result.body);
    } catch (error) {
      this.logger.error(
        'Failed to process SOAP request',
        error instanceof Error ? error.stack : String(error),
      );

      if (!res.headersSent) {
        this.writeFault(res, BankErrorCode.INTERNAL, 'Unexpected bank failure');
      } else {
        res.destroy();
      }
    }
  }

  private isWsdlRequest(url: URL): boolean {
    return (
      url.pathname === BANK_SOAP_PATH ||
      url.pathname === `${BANK_SOAP_PATH}/wsdl` ||
      url.searchParams.has('wsdl')
    );
  }

  private writeFault(
    res: ServerResponse,
    code: BankErrorCode,
    message: string,
  ): void {
    const body =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
      '<soap:Body><soap:Fault>' +
      `<faultcode>${code}</faultcode>` +
      `<faultstring>${escapeXml(message)}</faultstring>` +
      '</soap:Fault></soap:Body></soap:Envelope>';

    res.writeHead(500, { 'content-type': 'text/xml; charset=utf-8' });
    res.end(body);
  }

  private track(res: ServerResponse): void {
    this.pending.add(res);
    res.once('close', () => this.pending.delete(res));
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        resolve();
      }, ms);

      this.timers.add(timer);
    });
  }

  private requireSoap(): SoapServer {
    if (this.soap === null) {
      throw new Error('SOAP server is not initialised');
    }

    return this.soap;
  }

  private buildServices(): IServices {
    const bank = this.bank;

    return {
      BankService: {
        BankPort: {
          GetAccount: async (args: unknown) => {
            try {
              const account = bank.getAccount(
                readArgument(args, 'accountNumber'),
              );
              return toAccountResponse(account);
            } catch (error) {
              throw toFault(error);
            }
          },
          SubmitTransfer: async (args: unknown) => {
            try {
              const result = bank.submitTransfer({
                transferId: readArgument(args, 'transferId'),
                debitAccount: readArgument(args, 'debitAccount'),
                creditAccount: readArgument(args, 'creditAccount'),
                amount: readArgument(args, 'amount'),
                currency: readArgument(args, 'currency'),
                reference: readArgument(args, 'reference'),
              });

              return toTransferResponse(result.transfer, result.replayed);
            } catch (error) {
              throw toFault(error);
            }
          },
          GetTransferStatus: async (args: unknown) => {
            try {
              const transfer = bank.getTransferStatus(
                readArgument(args, 'transferId'),
              );
              return toTransferResponse(transfer, false);
            } catch (error) {
              throw toFault(error);
            }
          },
        },
      },
    };
  }
}

function toAccountResponse(account: SimulatedAccount): {
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  readonly balance: string;
  readonly status: string;
} {
  return {
    accountNumber: account.accountNumber,
    accountName: account.accountName,
    currency: account.currency,
    balance: account.balance.toString(),
    status: account.status,
  };
}

function toTransferResponse(
  transfer: SimulatedTransfer,
  replayed: boolean,
): {
  readonly transferId: string;
  readonly bankReference: string;
  readonly status: string;
  readonly amount: string;
  readonly currency: string;
  readonly createdAt: string;
  readonly replayed: boolean;
} {
  return {
    transferId: transfer.transferId,
    bankReference: transfer.bankReference,
    status: transfer.status,
    amount: transfer.amount.toString(),
    currency: transfer.currency,
    createdAt: transfer.createdAt,
    replayed,
  };
}

function toFault(error: unknown): SoapFaultError {
  if (error instanceof BankSimulationError) {
    return new SoapFaultError(error.code, error.message);
  }

  return new SoapFaultError(BankErrorCode.INTERNAL, 'Unexpected bank failure');
}

function readArgument(args: unknown, key: string): string {
  if (typeof args !== 'object' || args === null) {
    return '';
  }

  const value = (args as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;

      if (size > MAX_BODY_BYTES) {
        reject(new Error('SOAP request body is too large'));
        req.destroy();
        return;
      }

      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
