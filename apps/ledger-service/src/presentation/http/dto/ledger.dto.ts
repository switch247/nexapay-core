import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { LedgerAccountType, type LedgerDirection } from '@nexapay/contracts';

const TENANT = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const ACCOUNT_ID = /^[a-z0-9][a-z0-9:_-]{2,63}$/;
const CURRENCY = /^[A-Z]{3}$/;
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,128}$/;
const MINOR_UNITS = /^\d+$/;

export class CreateAccountDto {
  @Matches(TENANT)
  merchantId!: string;

  @Matches(ACCOUNT_ID)
  accountId!: string;

  @Matches(CURRENCY)
  currency!: string;

  @IsEnum(LedgerAccountType)
  type!: LedgerAccountType;

  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;
}

export class LedgerEntryDto {
  @Matches(ACCOUNT_ID)
  accountId!: string;

  @IsIn(['DEBIT', 'CREDIT'])
  direction!: LedgerDirection;

  @Matches(MINOR_UNITS)
  amount!: string;

  @Matches(CURRENCY)
  currency!: string;
}

export class PostTransactionDto {
  @Matches(TENANT)
  merchantId!: string;

  @Matches(IDEMPOTENCY)
  idempotencyKey!: string;

  @IsString()
  @Length(1, 140)
  reference!: string;

  @Matches(CURRENCY)
  currency!: string;

  @ArrayMinSize(2)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => LedgerEntryDto)
  entries!: LedgerEntryDto[];

  @IsOptional()
  @IsObject()
  metadata?: Record<string, string>;
}

export class ListTransactionsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class BalanceQueryDto {
  @Matches(CURRENCY)
  currency!: string;
}
