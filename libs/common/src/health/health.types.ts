export type HealthStatus = 'ok' | 'degraded' | 'down';

export interface HealthCheckResult {
  readonly name: string;
  readonly status: HealthStatus;
  readonly latencyMs?: number;
  readonly error?: string;
}
export interface ServiceHealth {
  readonly status: HealthStatus;
  readonly service: string;
  readonly environment: string;
  readonly uptimeSeconds: number;
  readonly timestamp: string;
  readonly checks: readonly HealthCheckResult[];
}

export const HEALTH_ROUTE = 'health';
