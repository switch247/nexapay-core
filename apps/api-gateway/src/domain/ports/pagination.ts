/**
 * Keyset pagination contract used by the repositories. The presentation layer
 * encodes/decodes the opaque cursor; the domain only reasons about the last row
 * it returned.
 */
export interface Cursor {
  readonly createdAt: Date;
  readonly id: string;
}

export interface PageRequest {
  readonly limit: number;
  readonly cursor?: Cursor;
}

export interface PageResult<T> {
  readonly items: readonly T[];
  readonly nextCursor?: Cursor;
}
