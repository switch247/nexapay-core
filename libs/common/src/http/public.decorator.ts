import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:isPublic';

/**
 * Opts a route out of the default-deny authentication guard. It lives in the
 * shared library because infrastructure controllers (health) need the marker
 * without depending on an application's presentation layer.
 */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true);
