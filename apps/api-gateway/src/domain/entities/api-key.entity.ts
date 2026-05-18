import { type ApiKeyEnvironment, ApiKeyStatus } from '@nexapay/contracts';
import { ValidationError } from '../errors/domain-error';

export interface ApiKeyProps {
  readonly apiKeyId: string;
  readonly merchantId: string;
  readonly name: string;
  readonly environment: ApiKeyEnvironment;
  readonly keyPrefix: string;
  readonly lastFour: string;
  /** HMAC-SHA256 of the raw secret; the secret itself is never stored. */
  readonly keyHash: string;
  readonly scopes: readonly string[];
  readonly status: ApiKeyStatus;
  readonly createdAt: Date;
  readonly lastUsedAt?: Date;
  readonly revokedAt?: Date;
  readonly rotatedToApiKeyId?: string;
}

const MIN_NAME = 2;
const MAX_NAME = 80;

export class ApiKey {
  private constructor(private props: ApiKeyProps) {}

  static issue(input: {
    apiKeyId: string;
    merchantId: string;
    name: string;
    environment: ApiKeyEnvironment;
    keyPrefix: string;
    lastFour: string;
    keyHash: string;
    scopes: readonly string[];
    now: Date;
  }): ApiKey {
    const name = input.name.trim();

    if (name.length < MIN_NAME || name.length > MAX_NAME) {
      throw new ValidationError(
        `API key name must be between ${MIN_NAME} and ${MAX_NAME} characters`,
      );
    }

    return new ApiKey({
      apiKeyId: input.apiKeyId,
      merchantId: input.merchantId,
      name,
      environment: input.environment,
      keyPrefix: input.keyPrefix,
      lastFour: input.lastFour,
      keyHash: input.keyHash,
      scopes: input.scopes,
      status: ApiKeyStatus.ACTIVE,
      createdAt: input.now,
    });
  }

  static rehydrate(props: ApiKeyProps): ApiKey {
    return new ApiKey(props);
  }

  get apiKeyId(): string {
    return this.props.apiKeyId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get name(): string {
    return this.props.name;
  }

  get environment(): ApiKeyEnvironment {
    return this.props.environment;
  }

  get keyPrefix(): string {
    return this.props.keyPrefix;
  }

  get lastFour(): string {
    return this.props.lastFour;
  }

  get keyHash(): string {
    return this.props.keyHash;
  }

  get scopes(): readonly string[] {
    return this.props.scopes;
  }

  get status(): ApiKeyStatus {
    return this.props.status;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get lastUsedAt(): Date | undefined {
    return this.props.lastUsedAt;
  }

  get revokedAt(): Date | undefined {
    return this.props.revokedAt;
  }

  isActive(): boolean {
    return this.props.status === ApiKeyStatus.ACTIVE;
  }

  /** Display-safe representation; never includes the secret. */
  maskedValue(): string {
    return `${this.props.keyPrefix}…${this.props.lastFour}`;
  }

  touch(now: Date): void {
    if (this.props.lastUsedAt !== undefined) {
      const elapsedMs = now.getTime() - this.props.lastUsedAt.getTime();
      if (elapsedMs < 60_000) {
        return;
      }
    }

    this.props = { ...this.props, lastUsedAt: now };
  }

  revoke(now: Date): void {
    if (this.props.revokedAt !== undefined) {
      return;
    }

    this.props = {
      ...this.props,
      status: ApiKeyStatus.REVOKED,
      revokedAt: now,
    };
  }

  markRotated(now: Date, rotatedToApiKeyId: string): void {
    this.props = {
      ...this.props,
      status: ApiKeyStatus.ROTATED,
      revokedAt: now,
      rotatedToApiKeyId,
    };
  }

  toProps(): ApiKeyProps {
    return this.props;
  }
}

export type ApiKeyScope = 'payments:read' | 'payments:write';

export const DEFAULT_API_KEY_SCOPES: readonly ApiKeyScope[] = [
  'payments:read',
  'payments:write',
];
