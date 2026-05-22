import { createServer } from 'node:net';

import { configureApp } from '@nexapay/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { LedgerServiceModule } from '../../src/ledger-service.module';
import { ledgerGrpcOptions } from '../../src/presentation/grpc/ledger-grpc.options';

async function buildApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [LedgerServiceModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);

  return app;
}

/** Mirrors the production bootstrap so routing, validation and errors match. */
export async function createLedgerApp(): Promise<NestExpressApplication> {
  const app = await buildApp();
  await app.init();

  return app;
}

export interface LedgerTransportApp {
  readonly app: NestExpressApplication;
  readonly httpBaseUrl: string;
  readonly grpcUrl: string;
}

export interface LedgerTransportAppOptions {
  /** Pin the gRPC port when another process has to know it in advance. */
  readonly grpcPort?: number;
  /** Pin the HTTP port for a client whose URL is fixed by configuration. */
  readonly httpPort?: number;
}

/**
 * Boots the same hybrid process used in production: an HTTP listener on an
 * ephemeral port plus a gRPC microservice on a free (or pinned) port. The
 * transport e2e suite drives both from the gateway's real adapters.
 */
export async function createLedgerTransportApp(
  options: LedgerTransportAppOptions = {},
): Promise<LedgerTransportApp> {
  const app = await buildApp();
  const grpcPort = options.grpcPort ?? (await findFreePort());

  app.connectMicroservice(ledgerGrpcOptions(`127.0.0.1:${grpcPort}`));

  await app.listen(options.httpPort ?? 0);
  await app.startAllMicroservices();

  const url = new URL(await app.getUrl());
  const httpBaseUrl = `http://127.0.0.1:${url.port}`;

  return { app, httpBaseUrl, grpcUrl: `127.0.0.1:${grpcPort}` };
}

function findFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();

      if (address === null || typeof address === 'string') {
        server.close();
        reject(new Error('Unable to allocate a free TCP port'));
        return;
      }

      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}
