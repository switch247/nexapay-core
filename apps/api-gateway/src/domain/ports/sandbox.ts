/**
 * Sandbox control-plane port. The gateway decides what sandbox data to clear;
 * the adapter only knows how to reset the legacy bank simulator.
 */
export interface SandboxSimulator {
  reset(): Promise<void>;
}
