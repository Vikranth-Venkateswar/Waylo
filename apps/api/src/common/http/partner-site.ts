import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';

/**
 * Serves the partner website (built from `apps/partners` into
 * `public/partners`) at `/partners`, with an index.html fallback so its
 * client-side routes work on reload. Registered before helmet: these pages
 * send their own security headers, which also allow listing photos from the
 * media bucket (`img-src https:`).
 */
export const PARTNER_SITE_PATH = '/partners';

const csp = (imageOrigins: string[]) => [
  "default-src 'self'",
  ["img-src 'self' data: blob: https:", ...imageOrigins].join(' '),
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Origin of a URL, or null. Lets a plain-http media store (local development) show photos. */
const originOf = (url: string | undefined): string | null => {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

export function partnerSiteDir(): string {
  // src/common/http → ../../../public, and the same from dist/common/http.
  return join(import.meta.dirname, '..', '..', '..', 'public', 'partners');
}

/** Returns null when the site has not been built (the API runs fine without it). */
export function partnerSite(dir = partnerSiteDir(), mediaUrls: (string | undefined)[] = []): express.Router | null {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) return null;

  const policy = csp([...new Set(mediaUrls.map(originOf).filter((o): o is string => !!o && o.startsWith('http:')))]);
  const router = express.Router();
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  // Hashed build assets never change; index.html must always be fresh.
  router.use('/assets', express.static(join(dir, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }));
  router.use(express.static(dir, { index: false, maxAge: '1h' }));
  router.get(/.*/, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
  return router;
}
