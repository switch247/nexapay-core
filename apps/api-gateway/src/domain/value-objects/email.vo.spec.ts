import { ValidationError } from '../errors/domain-error';
import { Email } from './email.vo';

describe('Email', () => {
  it('trims and lower-cases the address', () => {
    const email = Email.create('  Merchant.Owner@Example.COM  ');

    expect(email.value).toBe('merchant.owner@example.com');
    expect(email.toString()).toBe('merchant.owner@example.com');
  });

  it.each([
    '',
    '   ',
    'not-an-email',
    'a@b',
    'a b@example.com',
    '@example.com',
  ])('rejects %p', (candidate) => {
    expect(() => Email.create(candidate)).toThrow(ValidationError);
  });

  it('rejects addresses longer than 254 characters', () => {
    const local = 'a'.repeat(250);
    expect(() => Email.create(`${local}@example.com`)).toThrow(ValidationError);
  });
});
