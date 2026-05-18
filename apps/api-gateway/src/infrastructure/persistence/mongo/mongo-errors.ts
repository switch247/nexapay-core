interface MongoServerErrorLike {
  readonly code?: number;
  readonly keyPattern?: Record<string, unknown>;
}

export function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as MongoServerErrorLike;
  return candidate.code === 11_000;
}

export function duplicateKeyField(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const candidate = error as MongoServerErrorLike;
  const keys = candidate.keyPattern ? Object.keys(candidate.keyPattern) : [];
  return keys[0];
}
