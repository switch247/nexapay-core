interface MongoServerErrorLike {
  readonly code?: number;
  readonly keyPattern?: Record<string, unknown>;
}

export function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  return (error as MongoServerErrorLike).code === 11_000;
}

export function duplicateKeyField(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const keyPattern = (error as MongoServerErrorLike).keyPattern;
  return keyPattern === undefined ? undefined : Object.keys(keyPattern)[0];
}
