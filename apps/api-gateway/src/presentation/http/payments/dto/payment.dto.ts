import { Type } from 'class-transformer';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

const MINOR_UNITS = /^\d{1,19}$/;
const CURRENCY = /^[A-Z]{3}$/;

export class CreatePaymentDto {
  /** Integer minor units, e.g. "1050" for USD 10.50. */
  @Matches(MINOR_UNITS)
  amount!: string;

  @Matches(CURRENCY)
  currency!: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  customerReference?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, string>;
}

export class ListPaymentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;
}
