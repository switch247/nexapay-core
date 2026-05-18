export function extractBearerToken(
  headerValue: string | undefined,
): string | undefined {
  if (headerValue === undefined) {
    return undefined;
  }

  const [scheme, ...rest] = headerValue.trim().split(/\s+/);

  if (scheme?.toLowerCase() !== 'bearer' || rest.length !== 1) {
    return undefined;
  }

  const token = rest[0];
  return token !== undefined && token.length > 0 ? token : undefined;
}
