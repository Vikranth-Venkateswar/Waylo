import { BadRequestException } from '@nestjs/common';
import { decodeCursor, encodeCursor } from '../../common/http/pagination.js';

/** Splits `limit + 1` fetched rows into the page slice and the next cursor. */
export function slicePage<Row>(rows: Row[], limit: number, cursorOf: (row: Row) => Record<string, unknown>): { slice: Row[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const last = slice[slice.length - 1];
  return { slice, nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null };
}

/** Decodes a `{ t: ISO date, id }` keyset cursor. */
export function timeIdCursor(cursor: string | undefined): { t: Date; id: string } | undefined {
  const c = decodeCursor<{ t: string; id: string }>(cursor);
  if (!c) return undefined;
  const t = new Date(c.t);
  if (Number.isNaN(t.getTime()) || typeof c.id !== 'string') throw new BadRequestException('Invalid cursor');
  return { t, id: c.id };
}

/** Decodes an `{ o: offset }` cursor (used where ordering is by a score, not a key). */
export function offsetCursor(cursor: string | undefined): number {
  const c = decodeCursor<{ o: number }>(cursor);
  if (!c) return 0;
  if (!Number.isInteger(c.o) || c.o < 0 || c.o > 100_000) throw new BadRequestException('Invalid cursor');
  return c.o;
}
