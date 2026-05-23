/**
 * Opaque cursor pagination shared by the gateway and the worker. A cursor
 * points at the last item of the previous page: the creation timestamp plus a
 * stable business id, so rows created in the same millisecond still order
 * deterministically.
 */
export interface CursorPosition {
  /** ISO-8601 creation timestamp of the last item on the previous page. */
  readonly createdAt: string;
  /** Stable tie-breaker id (paymentId, apiKeyId, deliveryId, ...). */
  readonly id: string;
}

export interface CursorPage<T> {
  readonly data: readonly T[];
  readonly nextCursor?: string;
}

/** Browser-safe base64url JSON; never includes tenant ids or secrets. */
export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify(position), 'utf8').toString('base64url');
}

/**
 * Returns `null` for a missing cursor. A present but malformed cursor is a
 * client error, so callers can map the thrown error to a 400.
 */
export function decodeCursor(value: string | undefined): CursorPosition | null {
  if (value === undefined || value.trim().length === 0) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Malformed cursor');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Malformed cursor');
  }

  const candidate = parsed as Record<string, unknown>;
  const createdAt = candidate['createdAt'];
  const id = candidate['id'];

  if (
    typeof createdAt !== 'string' ||
    Number.isNaN(Date.parse(createdAt)) ||
    typeof id !== 'string' ||
    id.length === 0
  ) {
    throw new Error('Malformed cursor');
  }

  return { createdAt, id };
}
