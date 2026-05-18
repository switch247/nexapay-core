import type { AuthMethod } from '@nexapay/contracts';

export interface SessionProps {
  readonly sessionId: string;
  readonly userId: string;
  readonly merchantId: string;
  readonly familyId: string;
  /** SHA-256 of the opaque refresh token. The token itself is never stored. */
  readonly tokenHash: string;
  /** jti of the access token issued alongside this refresh session. */
  readonly accessTokenJti: string;
  /** Authentication methods carried across token rotations. */
  readonly amr: readonly AuthMethod[];
  readonly twoFactorVerifiedAt?: number;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  readonly revokedAt?: Date;
  readonly replacedBySessionId?: string;
}

/**
 * Refresh-token session. Rotation keeps the same `familyId`; presenting a
 * revoked token is treated as theft and revokes the whole family.
 */
export class Session {
  constructor(private props: SessionProps) {}

  static rehydrate(props: SessionProps): Session {
    return new Session(props);
  }

  get sessionId(): string {
    return this.props.sessionId;
  }

  get userId(): string {
    return this.props.userId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get familyId(): string {
    return this.props.familyId;
  }

  get tokenHash(): string {
    return this.props.tokenHash;
  }

  get accessTokenJti(): string {
    return this.props.accessTokenJti;
  }

  get amr(): readonly AuthMethod[] {
    return this.props.amr;
  }

  get twoFactorVerifiedAt(): number | undefined {
    return this.props.twoFactorVerifiedAt;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get revokedAt(): Date | undefined {
    return this.props.revokedAt;
  }

  get replacedBySessionId(): string | undefined {
    return this.props.replacedBySessionId;
  }

  isActive(now: Date): boolean {
    return this.props.revokedAt === undefined && this.props.expiresAt > now;
  }

  revoke(now: Date, replacedBySessionId?: string): void {
    if (this.props.revokedAt !== undefined) {
      return;
    }

    this.props = { ...this.props, revokedAt: now, replacedBySessionId };
  }

  toProps(): SessionProps {
    return this.props;
  }
}
