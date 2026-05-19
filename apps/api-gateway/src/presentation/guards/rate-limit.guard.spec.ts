import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';

import type { Env } from '@nexapay/common';

import type {
  RateLimitDecision,
  RateLimitRequest,
} from '../../domain/ports/security';
import { createExecutionContext } from '../../../test/support/execution-context';
import { RateLimitGuard } from './rate-limit.guard';

const POLICIES: Record<string, number> = {
  RATE_LIMIT_DEFAULT_POINTS: 300,
  RATE_LIMIT_DEFAULT_WINDOW_SECONDS: 60,
  RATE_LIMIT_AUTH_POINTS: 15,
  RATE_LIMIT_AUTH_WINDOW_SECONDS: 60,
  RATE_LIMIT_MACHINE_POINTS: 300,
  RATE_LIMIT_MACHINE_WINDOW_SECONDS: 60,
};

function reflectorReturning(
  metadata: { profile: 'default' | 'auth' | 'machine' } | false | undefined,
): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(metadata),
  } as unknown as Reflector;
}

function configService(): ConfigService<Env, true> {
  return {
    get: (key: string) => POLICIES[key],
  } as unknown as ConfigService<Env, true>;
}

function allowedDecision(
  overrides: Partial<RateLimitDecision> = {},
): RateLimitDecision {
  return {
    allowed: true,
    limit: 300,
    remaining: 299,
    resetAt: new Date(Date.now() + 60_000),
    retryAfterSeconds: 60,
    ...overrides,
  };
}

function setup(
  options: {
    metadata?: { profile: 'default' | 'auth' | 'machine' } | false;
    decision?: RateLimitDecision;
  } = {},
) {
  const decision = options.decision ?? allowedDecision();
  const consume = jest.fn(
    async (_request: RateLimitRequest): Promise<RateLimitDecision> => decision,
  );
  const response = { setHeader: jest.fn() };

  const guard = new RateLimitGuard(
    reflectorReturning(options.metadata),
    { consume },
    configService(),
  );

  return { guard, consume, response };
}

describe('RateLimitGuard', () => {
  it('skips routes that opt out', async () => {
    const { guard, consume } = setup({ metadata: false });

    await expect(guard.canActivate(createExecutionContext({}))).resolves.toBe(
      true,
    );
    expect(consume).not.toHaveBeenCalled();
  });

  it('applies the default profile and emits rate limit headers', async () => {
    const { guard, consume, response } = setup();

    const context = createExecutionContext(
      { ip: '127.0.0.1' },
      undefined,
      undefined,
      response,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(consume).toHaveBeenCalledWith(
      expect.objectContaining({ points: 300, windowSeconds: 60 }),
    );
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Limit', '300');
    expect(response.setHeader).toHaveBeenCalledWith(
      'RateLimit-Remaining',
      '299',
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'RateLimit-Reset',
      expect.any(String),
    );
  });

  it('resolves the auth profile thresholds', async () => {
    const { guard, consume } = setup({ metadata: { profile: 'auth' } });

    await guard.canActivate(createExecutionContext({ ip: '127.0.0.1' }));

    expect(consume).toHaveBeenCalledWith(
      expect.objectContaining({ points: 15, windowSeconds: 60 }),
    );
  });

  it('throws a typed 429 error and preserves headers when the bucket is full', async () => {
    const { guard, response } = setup({
      decision: allowedDecision({
        allowed: false,
        remaining: 0,
        retryAfterSeconds: 42,
      }),
    });

    await expect(
      guard.canActivate(
        createExecutionContext(
          { ip: '127.0.0.1' },
          undefined,
          undefined,
          response,
        ),
      ),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 42,
    });
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '0');
  });

  it('scopes buckets to the user, API key or client IP', async () => {
    const { guard, consume } = setup();

    await guard.canActivate(
      createExecutionContext({
        ip: '127.0.0.1',
        auth: { kind: 'user', userId: 'user-1' },
      }),
    );
    await guard.canActivate(
      createExecutionContext({
        ip: '127.0.0.1',
        auth: { kind: 'apiKey', apiKeyId: 'key-1' },
      }),
    );
    await guard.canActivate(createExecutionContext({ ip: '10.0.0.9' }));

    const keys = consume.mock.calls.map(([request]) => request.key);
    expect(keys[0]).toContain('user:user-1');
    expect(keys[1]).toContain('key:key-1');
    expect(keys[2]).toContain('ip:10.0.0.9');
  });

  it('fails open when the limiter is unavailable', async () => {
    const consume = jest.fn(
      async (_request: RateLimitRequest): Promise<RateLimitDecision> => {
        throw new Error('redis down');
      },
    );
    const guard = new RateLimitGuard(
      reflectorReturning(undefined),
      { consume },
      configService(),
    );

    await expect(
      guard.canActivate(createExecutionContext({ ip: '127.0.0.1' })),
    ).resolves.toBe(true);
  });
});
