// Runs before any test module is imported, so ConfigModule (evaluated at import
// time) sees the service identity it would normally receive from the container.
process.env.SERVICE_NAME = 'api-gateway';
process.env.NODE_ENV = 'test';

// Integration tests must never touch the development database. Redis uses db 1
// so a running dev server keeps its sessions and denylist entries.
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/nexapay_test';
process.env.REDIS_URL = 'redis://127.0.0.1:6379/1';

// Keep password hashing cheap in tests; production defaults stay at 10+.
process.env.BCRYPT_ROUNDS = '8';
process.env.COOKIE_SECURE = 'false';

// CORS allow-list used by the hardening e2e suite.
process.env.CORS_ORIGINS = 'http://localhost:5173,https://portal.example.test';

// Payments e2e boots a real ledger in-process. ConfigModule reads the
// environment at import time, so the transport target and the ledger's own
// MySQL schema are pinned here rather than inside the suite.
process.env.MYSQL_HOST = '127.0.0.1';
process.env.MYSQL_PORT = '3306';
process.env.MYSQL_USER = 'root';
process.env.MYSQL_PASSWORD = 'root';
process.env.MYSQL_DATABASE = 'nexapay_payments_test';
process.env.MYSQL_AUTO_CREATE_DATABASE = 'true';
process.env.LEDGER_AUTO_MIGRATE = 'true';
process.env.LEDGER_GRPC_PORT = '50151';
process.env.LEDGER_GRPC_URL = '127.0.0.1:50151';

// The outbox relay e2e drives `runOnce` explicitly; the timer must not race it.
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.OUTBOX_RELAY_BATCH_SIZE = '2';
