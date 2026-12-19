import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { partnerSite } from './partner-site.js';

describe('partner website hosting', () => {
  const dir = mkdtempSync(join(tmpdir(), 'partners-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Partners</title>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const app = express();
  app.use('/partners', partnerSite(dir)!);

  it('is skipped when the site has not been built', () => {
    expect(partnerSite(join(dir, 'missing'))).toBeNull();
  });

  it('serves index.html for client-side routes, uncached, with its own CSP', async () => {
    const res = await request(app).get('/partners/bookings/123').expect(200);
    expect(res.text).toContain('<title>Partners</title>');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toContain("img-src 'self' data: blob: https:");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows photos from a plain-http media store (local development) without loosening anything else', async () => {
    const local = express();
    local.use('/partners', partnerSite(dir, ['http://localhost:9100', 'https://cdn.example.com', undefined, 'not a url'])!);
    const res = await request(local).get('/partners/').expect(200);
    expect(res.headers['content-security-policy']).toContain("img-src 'self' data: blob: https: http://localhost:9100;");
    expect(res.headers['content-security-policy']).toContain("connect-src 'self';");
  });

  it('serves hashed assets as immutable, and 404s a missing asset instead of returning the page', async () => {
    const res = await request(app).get('/partners/assets/app-abc123.js').expect(200);
    expect(res.headers['cache-control']).toContain('immutable');
    await request(app).get('/partners/assets/missing.js').expect(404);
  });
});
