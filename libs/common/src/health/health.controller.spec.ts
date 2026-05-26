import type { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { HealthController } from './health.controller';
import { HealthCheckRegistry } from './registry';

describe('HealthController', () => {
  it('reports the service identity from configuration', async () => {
    const values: Record<string, string> = {
      SERVICE_NAME: 'ledger-service',
      NODE_ENV: 'test',
    };
    const configService = {
      get: (key: string): string => values[key] ?? '',
    } as unknown as ConfigService<Env, true>;

    const registry = new HealthCheckRegistry();
    const health = new HealthController(configService, registry);

    const result = await health.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('ledger-service');
    expect(result.environment).toBe('test');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
    expect(result.checks).toHaveLength(0);
  });
});
