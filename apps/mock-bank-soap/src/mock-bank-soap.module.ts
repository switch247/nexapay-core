import { Module } from '@nestjs/common';
import { CommonModule } from '@nexapay/common';

/**
 * Standalone simulation of a legacy Ethiopian bank SOAP endpoint: XML
 * envelopes, configurable chaos (timeouts, latency, malformed XML, delayed
 * callbacks). Never part of the production payment path.
 */
@Module({
  imports: [CommonModule],
})
export class MockBankSoapModule {}
