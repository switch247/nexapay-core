import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { Role } from '@nexapay/contracts';

import {
  ForbiddenError,
  UnauthorizedError,
} from '../../domain/errors/domain-error';
import { ROLES_KEY } from '../decorators/auth.decorators';
import { getPrincipal } from '../http/principal';

/** Explicit role allow-list; the absence of `@Roles()` means "any authenticated". */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (requiredRoles === undefined || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const principal = getPrincipal(request);

    if (principal === undefined) {
      throw new UnauthorizedError('Authentication required');
    }

    if (principal.kind !== 'user') {
      throw new ForbiddenError('This operation requires a signed-in user');
    }

    if (!requiredRoles.includes(principal.role)) {
      throw new ForbiddenError();
    }

    return true;
  }
}
