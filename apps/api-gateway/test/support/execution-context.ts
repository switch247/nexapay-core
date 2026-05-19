import type { ExecutionContext } from '@nestjs/common';

/**
 * Minimal ExecutionContext for guard unit tests: guards only switch to HTTP and
 * read the handler/class metadata.
 */
export function createExecutionContext(
  request: Record<string, unknown>,
  handler: object = function handler(): void {},
  controller: object = class Controller {},
  response: Record<string, unknown> = { setHeader: () => undefined },
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => controller,
    getArgs: () => [request],
    getArgByIndex: () => request,
    switchToHttp: () => ({
      getRequest: <T = Record<string, unknown>>() => request as T,
      getResponse: () => response,
      getNext: () => ({}),
    }),
    switchToRpc: () => ({
      getContext: () => ({}),
      getData: () => ({}),
    }),
    switchToWs: () => ({
      getClient: () => ({}),
      getData: () => ({}),
      getPattern: () => '',
    }),
  } as unknown as ExecutionContext;
}
