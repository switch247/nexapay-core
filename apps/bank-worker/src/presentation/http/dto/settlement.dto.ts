import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export const MERCHANT_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
export const PAYMENT_ID = /^[A-Za-z0-9._:-]{8,64}$/;
export const WEBHOOK_ID = /^[A-Za-z0-9._:-]{8,64}$/;
export const DELIVERY_ID = /^[A-Za-z0-9._:-]{8,64}$/;
const ACCOUNT_NUMBER = /^\d{6,20}$/;
const CURRENCY = /^[A-Z]{3}$/;

export class MerchantParamDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;
}

export class SettlementParamDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @Matches(PAYMENT_ID)
  paymentId!: string;
}

export class ListMerchantQueryDto {
  @Matches(MERCHANT_ID)
  merchantId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class RegisterPayoutAccountDto {
  @Matches(ACCOUNT_NUMBER)
  accountNumber!: string;

  @IsString()
  @Length(1, 140)
  accountName!: string;

  @Matches(CURRENCY)
  currency!: string;
}
