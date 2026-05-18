export interface ServiceHealth {
  readonly status: 'ok';
  readonly service: string;
  readonly environment: string;
  readonly uptimeSeconds: number;
  readonly timestamp: string;
}

export const HEALTH_ROUTE = 'health';
