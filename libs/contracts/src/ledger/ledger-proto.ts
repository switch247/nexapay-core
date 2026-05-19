import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const LEDGER_PROTO_PACKAGE = 'nexapay.ledger.v1';
export const LEDGER_PROTO_FILE = 'ledger.proto';

/**
 * Locates the shared proto file in source checkouts and in the built tree.
 * `bun run build` copies it to `dist/libs/contracts/proto` so the compiled
 * services do not depend on the repository layout around them.
 */
export function resolveLedgerProtoPath(): string {
  const candidates = [
    join(process.cwd(), 'libs', 'contracts', 'proto', LEDGER_PROTO_FILE),
    join(__dirname, '..', '..', 'proto', LEDGER_PROTO_FILE),
    join(
      process.cwd(),
      'dist',
      'libs',
      'contracts',
      'proto',
      LEDGER_PROTO_FILE,
    ),
    join(process.cwd(), 'proto', LEDGER_PROTO_FILE),
  ];

  const found = candidates.find((candidate) => existsSync(candidate));

  if (found === undefined) {
    throw new Error(
      `Unable to locate ${LEDGER_PROTO_FILE}; looked in: ${candidates.join(', ')}`,
    );
  }

  return found;
}
