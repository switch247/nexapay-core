import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

import type { ChaosMode } from '../../../application/chaos.service';

const CHAOS_MODES: readonly ChaosMode[] = [
  'none',
  'fault',
  'malformed',
  'timeout',
  'latency',
];

export class ConfigureChaosDto {
  @IsIn(CHAOS_MODES)
  mode!: ChaosMode;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60_000)
  latencyMs?: number;
}
