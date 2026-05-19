import { createHash } from 'node:crypto';

import type { LedgerTransaction } from '../../domain/entities/ledger-transaction';

/**
 * Canonical fingerprint of a posting request. Line order and metadata key order
 * are irrelevant to the business meaning, so both are sorted before hashing;
 * retrying the same economic request therefore always matches, while changing
 * any amount/account/metadata under the same idempotency key is a conflict.
 */
export function hashTransactionRequest(transaction: LedgerTransaction): string {
  const entries = transaction.entries
    .map((entry) => ({
      accountId: entry.accountId,
      direction: entry.direction,
      amount: entry.amount.toMinorUnits(),
      currency: entry.amount.currency,
    }))
    .sort((left, right) =>
      `${left.accountId}:${left.direction}:${left.amount}`.localeCompare(
        `${right.accountId}:${right.direction}:${right.amount}`,
      ),
    );

  const metadata = Object.fromEntries(
    Object.entries(transaction.metadata).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );

  const canonical = JSON.stringify({
    merchantId: transaction.merchantId,
    idempotencyKey: transaction.idempotencyKey,
    reference: transaction.reference,
    currency: transaction.currency,
    entries,
    metadata,
  });

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
