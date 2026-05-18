import { AccountStatus } from '@nexapay/contracts';
import { ValidationError } from '../errors/domain-error';
import type { Email } from '../value-objects/email.vo';

export interface MerchantProps {
  readonly merchantId: string;
  readonly businessName: string;
  readonly email: string;
  readonly status: AccountStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const MIN_NAME = 2;
const MAX_NAME = 120;

export class Merchant {
  private constructor(private readonly props: MerchantProps) {}

  static create(input: {
    merchantId: string;
    businessName: string;
    email: Email;
    now: Date;
  }): Merchant {
    const businessName = input.businessName.trim();

    if (businessName.length < MIN_NAME || businessName.length > MAX_NAME) {
      throw new ValidationError(
        `Business name must be between ${MIN_NAME} and ${MAX_NAME} characters`,
      );
    }

    return new Merchant({
      merchantId: input.merchantId,
      businessName,
      email: input.email.value,
      status: AccountStatus.ACTIVE,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: MerchantProps): Merchant {
    return new Merchant(props);
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get businessName(): string {
    return this.props.businessName;
  }

  get email(): string {
    return this.props.email;
  }

  get status(): AccountStatus {
    return this.props.status;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  isActive(): boolean {
    return this.props.status === AccountStatus.ACTIVE;
  }

  toProps(): MerchantProps {
    return this.props;
  }
}
