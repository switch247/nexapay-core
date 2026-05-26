import { Injectable } from '@nestjs/common';

import type { HealthCheckResult, HealthStatus } from './health.types';

/**
 * Registry of readiness checks. Each service registers the checks relevant
 * to it (Mongo, Redis, MySQL, Kafka). The health controller aggregates the
 * results into a single response.
 *
 * A check function returns `ok` when the dependency is reachable, `degraded`
 * when it's slow but working, and `down` when unreachable.
 */
export type HealthCheck = () => Promise<HealthCheckResult>;

@Injectable()
export class HealthCheckRegistry {
  private readonly checks = new Map<string, HealthCheck>();

  register(name: string, check: HealthCheck): void {
    this.checks.set(name, check);
  }

  unregister(name: string): void {
    this.checks.delete(name);
  }

  async runAll(): Promise<HealthCheckResult[]> {
    const results: HealthCheckResult[] = [];

    for (const [name, check] of this.checks.entries()) {
      const start = Date.now();
      let result: HealthCheckResult;

      try {
        result = await check();
        results.push({
          ...result,
          latencyMs: result.latencyMs ?? Date.now() - start,
        });
      } catch (error) {
        results.push({
          name,
          status: 'down' as const,
          latencyMs: Date.now() - start,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

  aggregate(results: readonly HealthCheckResult[]): HealthStatus {
    if (results.length === 0) {
      return 'ok';
    }

    if (results.some((r) => r.status === 'down')) {
      return 'down';
    }

    if (results.some((r) => r.status === 'degraded')) {
      return 'degraded';
    }

    return 'ok';
  }
}
