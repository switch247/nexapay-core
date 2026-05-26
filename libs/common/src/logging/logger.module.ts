import { Injectable, Logger as NestLogger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import type { LogLevel } from './levels';
import { Logger } from './logger';

/**
 * NestJS injectable wrapper around the structured JSON logger. The log level
 * is driven by `LOG_LEVEL` (default `info`); production refuses dev-level
 * verbosity.
 */
@Injectable()
export class NexaLogger implements OnModuleInit {
  private readonly logger: Logger;
  private readonly nestLogger = new NestLogger(NexaLogger.name);

  constructor(private readonly config: ConfigService<Env, true>) {
    const service = this.config.get('SERVICE_NAME', { infer: true });
    this.logger = new Logger(service);
  }

  onModuleInit(): void {
    const level = this.config.get('LOG_LEVEL', { infer: true }) as LogLevel;
    this.logger.setLevel(level);
    this.nestLogger.log(`Structured logging enabled at level: ${level}`);
  }

  getLogger(): Logger {
    return this.logger;
  }

  debug(message: string, extra?: Record<string, unknown>): void {
    this.logger.debug(message, extra);
  }

  info(message: string, extra?: Record<string, unknown>): void {
    this.logger.info(message, extra);
  }

  warn(message: string, extra?: Record<string, unknown>): void {
    this.logger.warn(message, extra);
  }

  error(message: string, extra?: Record<string, unknown>): void {
    this.logger.error(message, extra);
  }
}
