import { AccountStatus, type Role } from '@nexapay/contracts';

export interface TwoFactorState {
  readonly enabled: boolean;
  readonly secretEncrypted?: string;
  readonly confirmedAt?: Date;
}

export interface UserProps {
  readonly userId: string;
  readonly merchantId: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly role: Role;
  readonly status: AccountStatus;
  readonly twoFactor: TwoFactorState;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly lastLoginAt?: Date;
}

export class User {
  constructor(private props: UserProps) {}

  static rehydrate(props: UserProps): User {
    return new User(props);
  }

  get userId(): string {
    return this.props.userId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get email(): string {
    return this.props.email;
  }

  get passwordHash(): string {
    return this.props.passwordHash;
  }

  get role(): Role {
    return this.props.role;
  }

  get status(): AccountStatus {
    return this.props.status;
  }

  get twoFactor(): TwoFactorState {
    return this.props.twoFactor;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get lastLoginAt(): Date | undefined {
    return this.props.lastLoginAt;
  }

  isActive(): boolean {
    return this.props.status === AccountStatus.ACTIVE;
  }

  hasTwoFactorEnabled(): boolean {
    return this.props.twoFactor.enabled;
  }

  markLoggedIn(now: Date): void {
    this.props = { ...this.props, lastLoginAt: now, updatedAt: now };
  }

  enableTwoFactor(secretEncrypted: string, now: Date): void {
    this.props = {
      ...this.props,
      twoFactor: { enabled: true, secretEncrypted, confirmedAt: now },
      updatedAt: now,
    };
  }

  disableTwoFactor(now: Date): void {
    this.props = {
      ...this.props,
      twoFactor: { enabled: false },
      updatedAt: now,
    };
  }

  /** Stores a not-yet-confirmed TOTP seed (setup step). */
  stageTwoFactorSecret(secretEncrypted: string, now: Date): void {
    this.props = {
      ...this.props,
      twoFactor: { enabled: false, secretEncrypted },
      updatedAt: now,
    };
  }

  toProps(): UserProps {
    return this.props;
  }
}
