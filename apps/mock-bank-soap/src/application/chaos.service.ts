import { Injectable } from '@nestjs/common';

import { ValidationError } from './validation.error';

export type ChaosMode = 'none' | 'fault' | 'malformed' | 'timeout' | 'latency';

export interface ChaosSettings {
  readonly mode: ChaosMode;
  /** Delay applied in `latency` mode; ignored by the other modes. */
  readonly latencyMs: number;
}

const MODES: readonly ChaosMode[] = [
  'none',
  'fault',
  'malformed',
  'timeout',
  'latency',
];

const MAX_LATENCY_MS = 60_000;

/**
 * Deterministic failure injection for the simulator. Tests (and demos) switch
 * modes through the mock bank's control API instead of waiting for a random
 * failure rate, so every scenario is reproducible.
 */
@Injectable()
export class ChaosService {
  private settings: ChaosSettings = { mode: 'none', latencyMs: 0 };

  configure(mode: ChaosMode, latencyMs = 0): ChaosSettings {
    if (!MODES.includes(mode)) {
      throw new ValidationError(`Unsupported chaos mode: ${String(mode)}`);
    }

    if (
      !Number.isInteger(latencyMs) ||
      latencyMs < 0 ||
      latencyMs > MAX_LATENCY_MS
    ) {
      throw new ValidationError(
        `latencyMs must be an integer between 0 and ${MAX_LATENCY_MS}`,
      );
    }

    this.settings = { mode, latencyMs };
    return this.settings;
  }

  snapshot(): ChaosSettings {
    return this.settings;
  }

  reset(): void {
    this.settings = { mode: 'none', latencyMs: 0 };
  }
}
