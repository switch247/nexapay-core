import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @IsString()
  @Length(2, 120)
  businessName!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(72)
  password!: string;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /** Bounded to bcrypt's 72-byte input limit to avoid hashing abuse. */
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password!: string;
}

export class MfaVerifyDto {
  @IsString()
  @Length(20, 4096)
  challengeToken!: string;

  @Matches(/^\d{6}$/)
  code!: string;
}

export class MfaConfirmDto {
  @Matches(/^\d{6}$/)
  code!: string;
}

export class MfaDisableDto {
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password!: string;

  @Matches(/^\d{6}$/)
  code!: string;
}

export class ListMerchantsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
