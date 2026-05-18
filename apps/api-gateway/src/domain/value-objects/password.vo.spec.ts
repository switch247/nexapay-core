import { ValidationError } from '../errors/domain-error';
import { PlainPassword } from './password.vo';

describe('PlainPassword', () => {
  it('accepts a password with three character classes', () => {
    expect(() => PlainPassword.create('Str0ng-Passw0rd!')).not.toThrow();
  });

  it('rejects short passwords', () => {
    expect(() => PlainPassword.create('Ab1!')).toThrow(ValidationError);
  });

  it('rejects passwords that only use one or two character classes', () => {
    expect(() => PlainPassword.create('onlylowercase')).toThrow(
      ValidationError,
    );
    expect(() => PlainPassword.create('lowercase12345')).toThrow(
      ValidationError,
    );
  });

  it('rejects input beyond bcrypt 72-byte limit', () => {
    expect(() => PlainPassword.create(`${'a'.repeat(70)}A1!`)).toThrow(
      /72 bytes/,
    );
  });
});
