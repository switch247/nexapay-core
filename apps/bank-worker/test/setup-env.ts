process.env.SERVICE_NAME = 'bank-worker';
process.env.NODE_ENV = 'test';

// The worker's e2e suite boots the mock bank in-process. ConfigModule reads
// the environment at import time, so the URL and a short deadline are pinned
// here rather than in `beforeAll`.
process.env.BANK_SOAP_PORT = '40110';
process.env.BANK_SOAP_URL = 'http://127.0.0.1:40110/bank/soap';
process.env.BANK_SOAP_TIMEOUT_MS = '300';

// Settlement needs a real ledger (pinned HTTP port) and its own database.
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/nexapay_worker_test';
process.env.MYSQL_HOST = '127.0.0.1';
process.env.MYSQL_PORT = '3306';
process.env.MYSQL_USER = 'root';
process.env.MYSQL_PASSWORD = 'root';
process.env.MYSQL_DATABASE = 'nexapay_payments_test';
process.env.MYSQL_AUTO_CREATE_DATABASE = 'true';
process.env.LEDGER_AUTO_MIGRATE = 'true';
process.env.LEDGER_HTTP_URL = 'http://127.0.0.1:30151';
process.env.LEDGER_TIMEOUT_MS = '2000';

// The broker is optional; the internal ingest endpoint drives the same path.
process.env.KAFKA_ENABLED = 'false';

process.env.SETTLEMENT_BANK_ACCOUNT = '1000000001';
process.env.SETTLEMENT_LEDGER_ACCOUNT = 'platform:bank';

// Short, deterministic webhook retries keep the suite fast.
process.env.WEBHOOK_SIGNING_SECRET =
  'test-webhook-signing-secret-please-change-0123456789';
process.env.WEBHOOK_TIMEOUT_MS = '1000';
process.env.WEBHOOK_MAX_ATTEMPTS = '2';
process.env.WEBHOOK_BASE_BACKOFF_MS = '10';
process.env.WEBHOOK_MAX_BACKOFF_MS = '50';
process.env.WEBHOOK_DISPATCH_INTERVAL_MS = '25';
process.env.WEBHOOK_DISPATCH_BATCH_SIZE = '10';
process.env.WEBHOOK_DISPATCH_ENABLED = 'true';
