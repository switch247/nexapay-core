import { validateEnv } from './env.schema';

describe('validateEnv', () => {
  it('applies safe local defaults for a bare environment', () => {
    const env = validateEnv({});

    expect(env.NODE_ENV).toBe('development');
    expect(env.TRANSPORT_MODE).toBe('grpc');
    expect(env.MYSQL_PORT).toBe(3306);
    expect(env.REDIS_URL).toBe('redis://127.0.0.1:6379');
  });

  it('coerces numeric ports and keeps explicit values', () => {
    const env = validateEnv({ PORT: '4010', MYSQL_PORT: '3307' });

    expect(env.PORT).toBe(4010);
    expect(env.MYSQL_PORT).toBe(3307);
  });

  it('fails fast on an unsupported transport mode', () => {
    expect(() => validateEnv({ TRANSPORT_MODE: 'carrier-pigeon' })).toThrow(
      /TRANSPORT_MODE/,
    );
  });

  it('rejects an out-of-range port', () => {
    expect(() => validateEnv({ PORT: '70000' })).toThrow(/PORT/);
  });
});
