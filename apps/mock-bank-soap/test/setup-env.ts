process.env.SERVICE_NAME = 'mock-bank-soap';
process.env.NODE_ENV = 'test';

// The SOAP listener is separate from the Nest health port. Pinned so the
// adapter in the worker's e2e suite can reach this process.
process.env.BANK_SOAP_PORT = '40110';
process.env.BANK_SOAP_URL = 'http://127.0.0.1:40110/bank/soap';
process.env.BANK_SOAP_TIMEOUT_MS = '500';
