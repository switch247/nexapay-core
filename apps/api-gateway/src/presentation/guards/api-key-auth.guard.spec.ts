import type { Reflector } from '@nestjs/core';
import { ApiKeyEnvironment } from '@nexapay/contracts';

import { ApiKey } from '../../domain/entities/api-key.entity';
import { UnauthorizedError } from '../../domain/errors/domain-error';
import type { ApiKeyHasher } from '../../domain/ports/security';
import type { ApiKeyRepository } from '../../domain/ports/repositories';
import { ApiKeySecret } from '../../domain/value-objects/api-key-secret.vo';
import { createExecutionContext } from '../../../test/support/execution-context';
import { ApiKeyAuthGuard } from './api-key-auth.guard';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const HASH = 'hashed-key';

function reflectorReturning(required: boolean | undefined): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(required),
  } as unknown as Reflector;
}

function createApiKey(environment: ApiKeyEnvironment): ApiKey {
  return ApiKey.issue({
    apiKeyId: 'key-1',
    merchantId: 'merchant-1',
    name: 'Test key',
    environment,
    keyPrefix: 'np_test_abcdef',
    lastFour: 'wxyz',
    keyHash: HASH,
    scopes: ['payments:read'],
    now: NOW,
  });
}

function createGuard(
  options: {
    required?: boolean;
    apiKey?: ApiKey | null;
  } = {},
) {
  const repository = {
    create: jest.fn(),
    findByHash: jest
      .fn()
      .mockResolvedValue(
        options.apiKey === undefined
          ? createApiKey(ApiKeyEnvironment.TEST)
          : options.apiKey,
      ),
    findById: jest.fn(),
    listByMerchant: jest.fn(),
    save: jest.fn().mockResolvedValue(undefined),
  } as unknown as ApiKeyRepository;

  const hasher: ApiKeyHasher = { hash: () => HASH };

  return new ApiKeyAuthGuard(
    reflectorReturning(options.required ?? true),
    repository,
    hasher,
    { now: () => NOW },
  );
}

function request(apiKey?: string): Record<string, unknown> {
  return { headers: apiKey === undefined ? {} : { 'x-api-key': apiKey } };
}

const TEST_SECRET = ApiKeySecret.generate(ApiKeyEnvironment.TEST).value;

describe('ApiKeyAuthGuard', () => {
  it('passes routes that do not opt into API-key authentication', async () => {
    const guard = createGuard({ required: false });

    await expect(
      guard.canActivate(createExecutionContext(request())),
    ).resolves.toBe(true);
  });

  it('rejects a missing key', async () => {
    const guard = createGuard();

    await expect(
      guard.canActivate(createExecutionContext(request())),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a malformed key before touching the repository', async () => {
    const guard = createGuard();

    await expect(
      guard.canActivate(createExecutionContext(request('not-a-key'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects an unknown key', async () => {
    const guard = createGuard({ apiKey: null });

    await expect(
      guard.canActivate(createExecutionContext(request(TEST_SECRET))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects revoked keys', async () => {
    const apiKey = createApiKey(ApiKeyEnvironment.TEST);
    apiKey.revoke(NOW);
    const guard = createGuard({ apiKey });

    await expect(
      guard.canActivate(createExecutionContext(request(TEST_SECRET))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a test key presented as a live key', async () => {
    const guard = createGuard();
    const liveSecret = ApiKeySecret.generate(ApiKeyEnvironment.LIVE).value;

    await expect(
      guard.canActivate(createExecutionContext(request(liveSecret))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('attaches an API-key principal and records usage', async () => {
    const apiKey = createApiKey(ApiKeyEnvironment.TEST);
    const guard = createGuard({ apiKey });
    const httpRequest = request(TEST_SECRET);

    await expect(
      guard.canActivate(createExecutionContext(httpRequest)),
    ).resolves.toBe(true);

    expect(httpRequest['auth']).toMatchObject({
      kind: 'apiKey',
      merchantId: 'merchant-1',
      apiKeyId: 'key-1',
      environment: ApiKeyEnvironment.TEST,
      scopes: ['payments:read'],
    });
    expect(apiKey.lastUsedAt).toEqual(NOW);
  });
});
