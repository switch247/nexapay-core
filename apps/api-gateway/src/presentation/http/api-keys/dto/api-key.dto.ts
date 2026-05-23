import { IsEnum, IsOptional, IsString, Length } from 'class-validator';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

import { ApiKeyEnvironment } from '@nexapay/contracts';

export class CreateApiKeyDto {
  @IsString()
  @Length(2, 80)
  name!: string;

  @IsEnum(ApiKeyEnvironment)
  environment!: ApiKeyEnvironment;
}

export class ListApiKeysQueryDto {
  @IsOptional()
  @IsEnum(ApiKeyEnvironment)
  environment?: ApiKeyEnvironment;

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
