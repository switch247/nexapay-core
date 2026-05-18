import { ValidationError } from '../errors/domain-error';

const MIN_LENGTH = 12;
/** bcrypt only consumes the first 72 bytes; refuse longer input explicitly. */
const MAX_BYTES = 72;
const CHARACTER_CLASSES = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/];

export class PlainPassword {
  private constructor(readonly value: string) {}

  static create(raw: string): PlainPassword {
    if (raw.length < MIN_LENGTH) {
      throw new ValidationError(
        `Password must be at least ${MIN_LENGTH} characters long`,
      );
    }

    if (Buffer.byteLength(raw, 'utf8') > MAX_BYTES) {
      throw new ValidationError(
        'Password must be at most 72 bytes long (bcrypt limit)',
      );
    }

    const usedClasses = CHARACTER_CLASSES.filter((pattern) =>
      pattern.test(raw),
    ).length;

    if (usedClasses < 3) {
      throw new ValidationError(
        'Password must combine at least three of: lowercase, uppercase, digit, symbol',
      );
    }

    return new PlainPassword(raw);
  }
}
