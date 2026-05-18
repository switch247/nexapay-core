import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';

import type { Env } from '@nexapay/common';

import type { PasswordHasher } from '../../domain/ports/security';

@Injectable()
export class BcryptPasswordHasher implements PasswordHasher {
  private readonly rounds: number;
  private dummyHash?: Promise<string>;

  constructor(config: ConfigService<Env, true>) {
    this.rounds = config.get('BCRYPT_ROUNDS', { infer: true });
  }

  async hash(plain: string): Promise<string> {
    return hash(plain, this.rounds);
  }

  async verify(plain: string, passwordHash: string): Promise<boolean> {
    return compare(plain, passwordHash);
  }

  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= hash(randomUUID(), this.rounds);
    await compare(plain, await this.dummyHash);
  }
}
