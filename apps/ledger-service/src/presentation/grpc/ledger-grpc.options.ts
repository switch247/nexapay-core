import { type GrpcOptions, Transport } from '@nestjs/microservices';

import {
  LEDGER_PROTO_PACKAGE,
  resolveLedgerProtoPath,
} from '@nexapay/contracts';

/**
 * Shared gRPC server options. `keepCase` preserves the snake_case wire names
 * declared in the proto, so the controller maps fields explicitly instead of
 * relying on a naming convention.
 */
export function ledgerGrpcOptions(url: string): GrpcOptions {
  return {
    transport: Transport.GRPC,
    options: {
      url,
      package: LEDGER_PROTO_PACKAGE,
      protoPath: resolveLedgerProtoPath(),
      loader: {
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true,
      },
    },
  };
}
