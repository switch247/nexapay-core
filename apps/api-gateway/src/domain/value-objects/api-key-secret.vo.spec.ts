import { ApiKeyEnvironment } from '@nexapay/contracts';

import { ValidationError } from '../errors/domain-error';
import { ApiKeySecret } from './api-key-secret.vo';

describe('ApiKeySecret', () => {
  it('generates a test key with the public prefix and last four characters', () => {
    const secret = ApiKeySecret.generate(ApiKeyEnvironment.TEST);
    const parsed = ApiKeySecret.parse(secret.value);

    expect(secret.value.startsWith('np_test_')).toBe(true);
    expect(secret.prefix.startsWith('np_test_')).toBe(true);
    expect(secret.lastFour).toBe(secret.value.slice(-4));
    expect(parsed.environment).toBe(ApiKeyEnvironment.TEST);
    expect(parsed.raw).toBe(secret.value);
  });

  it('generates a live key with the live prefix', () => {
    const secret = ApiKeySecret.generate(ApiKeyEnvironment.LIVE);

    expect(secret.value.startsWith('np_live_')).toBe(true);
    expect(ApiKeySecret.parse(secret.value).environment).toBe(
      ApiKeyEnvironment.LIVE,
    );
  });

  it('generates distinct secrets', () => {
    const first = ApiKeySecret.generate(ApiKeyEnvironment.TEST);
    const second = ApiKeySecret.generate(ApiKeyEnvironment.TEST);

    expect(first.value).not.toBe(second.value);
  });

  it('trims input while parsing', () => {
    const secret = ApiKeySecret.generate(ApiKeyEnvironment.TEST);

    expect(ApiKeySecret.parse(`  ${secret.value}  `).raw).toBe(secret.value);
  });

  it.each([
    '',
    'np_test_',
    'pk_test_abcdefghijklmnopqrstuvwx',
    'np_uat_abcdefghijklmnopqrstuvwx',
  ])('rejects malformed value %p', (value) => {
    expect(() => ApiKeySecret.parse(value)).toThrow(ValidationError);
  });
});
