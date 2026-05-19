/**
 * Sandbox schema bootstrap. Every statement is idempotent so a fresh container
 * and an existing volume converge without a separate migration tool. Production
 * would replace this with versioned migrations (recorded in M16).
 */
export const LEDGER_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS ledger_accounts (
    merchant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    currency CHAR(3) NOT NULL,
    account_type ENUM('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE') NOT NULL,
    name VARCHAR(120) NOT NULL,
    allow_negative TINYINT(1) NOT NULL DEFAULT 0,
    balance_minor BIGINT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (merchant_id, account_id),
    KEY idx_ledger_accounts_currency (merchant_id, currency)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,

  `CREATE TABLE IF NOT EXISTS ledger_transactions (
    transaction_id CHAR(36) NOT NULL,
    merchant_id VARCHAR(64) NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    reference VARCHAR(140) NOT NULL,
    currency CHAR(3) NOT NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (transaction_id),
    UNIQUE KEY uq_ledger_tx_idempotency (merchant_id, idempotency_key),
    KEY idx_ledger_tx_merchant_created (merchant_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,

  `CREATE TABLE IF NOT EXISTS ledger_entries (
    entry_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    transaction_id CHAR(36) NOT NULL,
    merchant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    direction ENUM('DEBIT','CREDIT') NOT NULL,
    amount_minor BIGINT NOT NULL,
    currency CHAR(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (entry_id),
    KEY idx_ledger_entries_tx (transaction_id),
    KEY idx_ledger_entries_account (merchant_id, account_id, created_at),
    CONSTRAINT fk_ledger_entries_transaction
      FOREIGN KEY (transaction_id) REFERENCES ledger_transactions (transaction_id),
    CONSTRAINT chk_ledger_entries_positive CHECK (amount_minor > 0)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
];
