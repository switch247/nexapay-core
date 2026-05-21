process.env.SERVICE_NAME = 'bank-worker';
process.env.NODE_ENV = 'test';

// The worker's e2e suite boots the mock bank in-process. ConfigModule reads
// the environment at import time, so the URL and a short deadline are pinned
// here rather than in `beforeAll`.
process.env.BANK_SOAP_PORT = '40110';
process.env.BANK_SOAP_URL = 'http://127.0.0.1:40110/bank/soap';
process.env.BANK_SOAP_TIMEOUT_MS = '300';
