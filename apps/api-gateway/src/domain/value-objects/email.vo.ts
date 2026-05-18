import { ValidationError } from '../errors/domain-error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LENGTH = 254;

/** Normalised (trimmed, lower-cased) email address. */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Email {
    const normalized = raw.trim().toLowerCase();

    if (normalized.length === 0 || normalized.length > MAX_EMAIL_LENGTH) {
      throw new ValidationError('A valid email address is required');
    }

    if (!EMAIL_PATTERN.test(normalized)) {
      throw new ValidationError('A valid email address is required');
    }

    return new Email(normalized);
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
