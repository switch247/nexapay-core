process.env.SERVICE_NAME = 'ledger-service';
process.env.NODE_ENV = 'test';

// Integration tests run against the disposable local MySQL container. Root is
// used only so the test database can be created automatically; application
// credentials never need CREATE DATABASE.
process.env.MYSQL_HOST = '127.0.0.1';
process.env.MYSQL_PORT = '3306';
process.env.MYSQL_USER = 'root';
process.env.MYSQL_PASSWORD = 'root';
process.env.MYSQL_DATABASE = 'nexapay_ledger_test';
process.env.MYSQL_AUTO_CREATE_DATABASE = 'true';
process.env.LEDGER_AUTO_MIGRATE = 'true';
