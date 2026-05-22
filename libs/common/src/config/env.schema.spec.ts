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

  it('parses the CORS allow-list and hardening defaults', () => {
    const env = validateEnv({
      CORS_ORIGINS: ' https://a.example , https://b.example , ',
    });

    expect(env.CORS_ORIGINS).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.BODY_LIMIT).toBe('128kb');
    expect(env.RATE_LIMIT_AUTH_POINTS).toBe(15);
    expect(env.RATE_LIMIT_DEFAULT_WINDOW_SECONDS).toBe(60);
  });

  it('coerces rate-limit overrides', () => {
    const env = validateEnv({
      RATE_LIMIT_AUTH_POINTS: '5',
      RATE_LIMIT_MACHINE_WINDOW_SECONDS: '120',
    });

    expect(env.RATE_LIMIT_AUTH_POINTS).toBe(5);
    expect(env.RATE_LIMIT_MACHINE_WINDOW_SECONDS).toBe(120);
  });

  it('keeps ledger bootstrap conservative by default', () => {
    const env = validateEnv({});

    expect(env.MYSQL_AUTO_CREATE_DATABASE).toBe(false);
    expect(env.LEDGER_AUTO_MIGRATE).toBe(true);
    expect(env.LEDGER_MAX_ENTRIES_PER_TRANSACTION).toBe(100);
  });

  it('defaults to the gRPC ledger transport with a bounded deadline', () => {
    const env = validateEnv({});

    expect(env.TRANSPORT_MODE).toBe('grpc');
    expect(env.LEDGER_GRPC_URL).toBe('127.0.0.1:50051');
    expect(env.LEDGER_GRPC_PORT).toBe(50_051);
    expect(env.LEDGER_TIMEOUT_MS).toBe(5_000);

    const override = validateEnv({
      TRANSPORT_MODE: 'rest',
      LEDGER_GRPC_PORT: '50052',
      LEDGER_TIMEOUT_MS: '750',
    });

    expect(override.TRANSPORT_MODE).toBe('rest');
    expect(override.LEDGER_GRPC_PORT).toBe(50_052);
    expect(override.LEDGER_TIMEOUT_MS).toBe(750);
  });

  it('keeps Kafka producers opt-in with safe fee defaults', () => {
    const env = validateEnv({});

    expect(env.KAFKA_ENABLED).toBe(false);
    expect(env.KAFKA_BROKERS).toBe('127.0.0.1:9092');
    expect(env.KAFKA_PAYMENT_TOPIC).toBe('nexapay.payments.v1');
    expect(env.KAFKA_CONSUMER_GROUP).toBe('nexapay-bank-worker');
    expect(env.KAFKA_DLQ_TOPIC).toBe('nexapay.payments.v1.dlq');
    expect(env.PAYMENT_FEE_BPS).toBe(290);
    expect(env.PAYMENT_FEE_FIXED_MINOR).toBe(30);
  });

  it('defaults the outbox relay, settlement and webhook pipeline', () => {
    const env = validateEnv({});

    expect(env.OUTBOX_RELAY_ENABLED).toBe(true);
    expect(env.OUTBOX_RELAY_INTERVAL_MS).toBe(5_000);
    expect(env.OUTBOX_RELAY_BATCH_SIZE).toBe(50);
    expect(env.SETTLEMENT_BANK_ACCOUNT).toBe('1000000001');
    expect(env.SETTLEMENT_LEDGER_ACCOUNT).toBe('platform:bank');
    expect(env.WEBHOOK_MAX_ATTEMPTS).toBe(5);
    expect(env.WEBHOOK_DISPATCH_INTERVAL_MS).toBe(1_000);
    expect(env.WEBHOOK_TIMEOUT_MS).toBe(5_000);

    const override = validateEnv({
      OUTBOX_RELAY_ENABLED: 'false',
      SETTLEMENT_BANK_ACCOUNT: '2000000001',
      WEBHOOK_MAX_ATTEMPTS: '3',
    });

    expect(override.OUTBOX_RELAY_ENABLED).toBe(false);
    expect(override.SETTLEMENT_BANK_ACCOUNT).toBe('2000000001');
    expect(override.WEBHOOK_MAX_ATTEMPTS).toBe(3);
  });

  it('rejects a settlement account that is not a bank account number', () => {
    expect(() =>
      validateEnv({ SETTLEMENT_BANK_ACCOUNT: 'settlement' }),
    ).toThrow(/SETTLEMENT_BANK_ACCOUNT/);
  });

  it('rejects an impossible fee rate', () => {
    expect(() => validateEnv({ PAYMENT_FEE_BPS: '10001' })).toThrow(
      /PAYMENT_FEE_BPS/,
    );
  });

  it('defaults the legacy bank to the local SOAP simulator', () => {
    const env = validateEnv({});

    expect(env.BANK_SOAP_PORT).toBe(4_011);
    expect(env.BANK_SOAP_URL).toBe('http://127.0.0.1:4011/bank/soap');
    expect(env.BANK_SOAP_TIMEOUT_MS).toBe(5_000);

    const override = validateEnv({
      BANK_SOAP_PORT: '40110',
      BANK_SOAP_URL: 'http://bank.internal:8080/bank/soap',
      BANK_SOAP_TIMEOUT_MS: '1200',
    });

    expect(override.BANK_SOAP_PORT).toBe(40_110);
    expect(override.BANK_SOAP_URL).toBe('http://bank.internal:8080/bank/soap');
    expect(override.BANK_SOAP_TIMEOUT_MS).toBe(1_200);
  });

  it('rejects a bank URL that is not absolute', () => {
    expect(() => validateEnv({ BANK_SOAP_URL: 'bank/soap' })).toThrow(
      /BANK_SOAP_URL/,
    );
  });

  it('refuses to boot in production with missing or development secrets', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /development defaults/,
    );
  });

  it('rejects a production secret equal to a shipped default', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'a'.repeat(40),
        API_KEY_HMAC_SECRET: 'b'.repeat(40),
        PII_ENCRYPTION_KEY: '2'.repeat(64),
        PII_INDEX_SECRET: 'c'.repeat(40),
        // TOTP_ENCRYPTION_KEY omitted -> schema default used -> rejected.
      }),
    ).toThrow(/TOTP_ENCRYPTION_KEY/);
  });

  it('accepts explicit production secrets', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'a'.repeat(40),
      API_KEY_HMAC_SECRET: 'b'.repeat(40),
      TOTP_ENCRYPTION_KEY: '1'.repeat(64),
      PII_ENCRYPTION_KEY: '2'.repeat(64),
      PII_INDEX_SECRET: 'c'.repeat(40),
      WEBHOOK_SIGNING_SECRET: 'd'.repeat(40),
    });

    expect(env.NODE_ENV).toBe('production');
  });
});
