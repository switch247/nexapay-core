import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import { UpstreamUnavailableError } from '../../domain/errors/domain-error';
import type { SandboxSimulator } from '../../domain/ports/sandbox';

/**
 * HTTP implementation of `SandboxSimulator`. Calls the mock bank simulator's
 * reset endpoint to re-seed accounts and clear chaos. Only usable in sandbox
 * (TEST) mode.
 */
@Injectable()
export class MockBankSimulatorClient implements SandboxSimulator {
  private readonly logger = new Logger(MockBankSimulatorClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrl = config
      .get('BANK_SOAP_URL', { infer: true })
      .replace(/\/bank\/soap$/, '');
    this.timeoutMs = config.get('BANK_SOAP_TIMEOUT_MS', { infer: true });
  }

  async reset(): Promise<void> {
    try {
      const response = await globalThis.fetch(
        `${this.baseUrl.replace(/\/+$/, '')}/api/v1/mock-bank/reset`,
        {
          method: 'POST',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new UpstreamUnavailableError(
          `Simulator reset failed: ${response.status} ${text}`,
        );
      }
    } catch (error) {
      if (error instanceof UpstreamUnavailableError) {
        throw error;
      }

      this.logger.error(
        'Sandbox simulator reset failed',
        error instanceof Error ? error.stack : String(error),
      );

      throw new UpstreamUnavailableError('Sandbox simulator reset failed');
    }
  }
}
