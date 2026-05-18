import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { UnauthorizedError } from '../../domain/errors/domain-error';
import {
  getPrincipal,
  type ApiKeyPrincipal,
  type Principal,
  type UserPrincipal,
} from '../http/principal';

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal => {
    const principal = getPrincipal(
      context.switchToHttp().getRequest<Request>(),
    );

    if (principal === undefined) {
      throw new UnauthorizedError('Authentication required');
    }

    return principal;
  },
);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserPrincipal => {
    const principal = getPrincipal(
      context.switchToHttp().getRequest<Request>(),
    );

    if (principal === undefined || principal.kind !== 'user') {
      throw new UnauthorizedError('User authentication required');
    }

    return principal;
  },
);

export const CurrentApiKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ApiKeyPrincipal => {
    const principal = getPrincipal(
      context.switchToHttp().getRequest<Request>(),
    );

    if (principal === undefined || principal.kind !== 'apiKey') {
      throw new UnauthorizedError('API key authentication required');
    }

    return principal;
  },
);
