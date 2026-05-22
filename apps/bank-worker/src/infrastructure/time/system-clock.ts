import { Injectable } from '@nestjs/common';

import type { Clock } from '../../domain/ports/tokens';

@Injectable()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
