import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

import { Role } from '@nexapay/contracts';

import { ForbiddenError } from '../../domain/errors/domain-error';
import { getPrincipal } from '../http/principal';

/**
 * Defence in depth: even if a use-case forgot to scope by tenant, a token whose
 * merchant claim does not match the route parameter is rejected. Platform
 * admins are the only role allowed to cross tenants.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const principal = getPrincipal(request);

    if (principal === undefined) {
      return true;
    }

    const params: unknown = request.params;
    if (typeof params !== 'object' || params === null) {
      return true;
    }

    const routeMerchantId = (params as Record<string, unknown>)['merchantId'];
    if (typeof routeMerchantId !== 'string' || routeMerchantId.length === 0) {
      return true;
    }

    if (principal.kind === 'user' && principal.role === Role.ADMIN) {
      return true;
    }

    if (principal.merchantId !== routeMerchantId) {
      throw new ForbiddenError('Tenant mismatch');
    }

    return true;
  }
}
