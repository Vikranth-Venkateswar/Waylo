import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

/** Query string accepted by every list endpoint: `?limit=20&cursor=<opaque>`. */
export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(512).optional(),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

/** Shape of every list response. `nextCursor` is null on the last page. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function encodeCursor(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeCursor<T extends Record<string, unknown>>(cursor: string | undefined): T | undefined {
  if (!cursor) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (parsed && typeof parsed === 'object') return parsed as T;
  } catch {
    /* fall through */
  }
  throw new BadRequestException('Invalid cursor');
}

/**
 * Turns `limit + 1` fetched rows into a page. Fetch one extra row, pass them
 * all here with the same limit, and describe how to build the cursor from the
 * last row that is returned.
 */
export function toPage<Row, Out>(
  rows: Row[],
  limit: number,
  cursorOf: (row: Row) => Record<string, unknown>,
  map: (row: Row) => Out,
): Page<Out> {
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const last = slice[slice.length - 1];
  return { items: slice.map(map), nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null };
}

/**
 * Keyset pagination helper for the common "newest first by (createdAt, id)" ordering.
 * Use with `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]` and `take: limit + 1`.
 */
export function createdAtCursorWhere(cursor: string | undefined) {
  const c = decodeCursor<{ t: string; id: string }>(cursor);
  if (!c) return {};
  const t = new Date(c.t);
  if (Number.isNaN(t.getTime()) || typeof c.id !== 'string') throw new BadRequestException('Invalid cursor');
  return { OR: [{ createdAt: { lt: t } }, { createdAt: t, id: { lt: c.id } }] };
}

export const createdAtCursorOf = (row: { createdAt: Date; id: string }) => ({ t: row.createdAt.toISOString(), id: row.id });
