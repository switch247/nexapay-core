import type { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports the service identity from configuration', () => {
    const values: Record<string, string> = {
      SERVICE_NAME: 'ledger-service',
      NODE_ENV: 'test',
    };
    const configService = {
      get: (key: string): string => values[key] ?? '',
    } as unknown as ConfigService<Env, true>;

    const health = new HealthController(configService).getHealth();

    expect(health.status).toBe('ok');
    expect(health.service).toBe('ledger-service');
    expect(health.environment).toBe('test');
    expect(health.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(health.timestamp))).toBe(false);
  });
});
