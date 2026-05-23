import { Inject, Injectable } from '@nestjs/common';

import { SANDBOX_SIMULATOR } from '../../../domain/ports/tokens';
import type { SandboxSimulator } from '../../../domain/ports/sandbox';

/**
 * Resets the sandbox simulator (re-seeds accounts, clears chaos). Only callable
 * in sandbox mode and only by merchants with TEST keys.
 */
@Injectable()
export class ResetSandboxUseCase {
  constructor(
    @Inject(SANDBOX_SIMULATOR)
    private readonly simulator: SandboxSimulator,
  ) {}

  async execute(): Promise<void> {
    await this.simulator.reset();
  }
}
