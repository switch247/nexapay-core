import type { ApiKeyEnvironment, Role } from '@nexapay/contracts';

import type { ApiKey } from '../entities/api-key.entity';
import type { Merchant } from '../entities/merchant.entity';
import type { Session } from '../entities/session.entity';
import type { User } from '../entities/user.entity';
import type { PageRequest, PageResult } from './pagination';

export interface MerchantRepository {
  create(merchant: Merchant): Promise<void>;
  deleteById(merchantId: string): Promise<void>;
  findByEmail(email: string): Promise<Merchant | null>;
  findById(merchantId: string): Promise<Merchant | null>;
  listAll(limit: number): Promise<Merchant[]>;
}

export interface UserRepository {
  create(user: User): Promise<void>;
  save(user: User): Promise<void>;
  findByEmail(email: string): Promise<User | null>;
  findById(userId: string): Promise<User | null>;
}

export interface SessionRepository {
  create(session: Session): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  findByFamily(familyId: string): Promise<Session[]>;
  save(session: Session): Promise<void>;
}

export interface ApiKeyRepository {
  create(apiKey: ApiKey): Promise<void>;
  findByHash(keyHash: string): Promise<ApiKey | null>;
  findById(apiKeyId: string): Promise<ApiKey | null>;
  listByMerchant(
    merchantId: string,
    environment: ApiKeyEnvironment | undefined,
    page: PageRequest,
  ): Promise<PageResult<ApiKey>>;
  save(apiKey: ApiKey): Promise<void>;
}

export interface UserRoleAssignment {
  readonly userId: string;
  readonly merchantId: string;
  readonly role: Role;
}
