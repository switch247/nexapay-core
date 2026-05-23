import { decodeCursor, encodeCursor } from '@nexapay/contracts';

import { ValidationError } from '../../domain/errors/domain-error';
import type {
  Cursor,
  PageRequest,
  PageResult,
} from '../../domain/ports/pagination';

/**
 * Presentation-facing cursor codec. The opaque wire value is produced by the
 * shared contracts helper; malformed input becomes a typed 400 instead of a
 * 500 from deep inside a repository.
 */
export function parsePageRequest(limit?: number, cursor?: string): PageRequest {
  const bounded = Math.min(Math.max(limit ?? 20, 1), 100);
  const decoded = parseCursor(cursor);

  return {
    limit: bounded,
    ...(decoded !== null ? { cursor: decoded } : {}),
  };
}

export function pageResponse<T>(page: PageResult<T>): {
  readonly data: readonly T[];
  readonly nextCursor?: string;
} {
  const next = page.nextCursor;

  return {
    data: page.items,
    ...(next !== undefined
      ? {
          nextCursor: encodeCursor({
            createdAt: next.createdAt.toISOString(),
            id: next.id,
          }),
        }
      : {}),
  };
}

function parseCursor(value: string | undefined): Cursor | null {
  let decoded;

  try {
    decoded = decodeCursor(value);
  } catch {
    throw new ValidationError('cursor is malformed');
  }

  if (decoded === null) {
    return null;
  }

  return { createdAt: new Date(decoded.createdAt), id: decoded.id };
}
