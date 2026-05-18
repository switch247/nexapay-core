import { Module } from '@nestjs/common';
import { CommonModule } from '@nexapay/common';

/**
 * Edge API: authentication, merchant developer portal, payment entry points,
 * webhook sandbox tooling. Layer folders are intentional placeholders that the
 * following milestones fill in:
 *   domain/         entities + ports (framework free)
 *   application/    use-cases
 *   infrastructure/ Mongo, Redis, crypto, transport adapters
 *   presentation/   HTTP controllers, guards, pipes
 */
@Module({
  imports: [CommonModule],
})
export class ApiGatewayModule {}
