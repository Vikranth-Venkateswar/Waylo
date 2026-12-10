import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { env, isProduction } from '../../config/env.js';

/**
 * Encryption at rest for PAN and bank account numbers (AES-256-GCM, a fresh
 * nonce per value). Stored form: `v1:<iv>:<tag>:<ciphertext>`, all base64.
 *
 * Outside production a fixed development key is used when PII_ENCRYPTION_KEY
 * is not set, so the flows can be tried locally. In production there is no
 * fallback: without the key nothing is stored.
 */
const DEV_KEY = Buffer.from('waylo-development-only-pii-key!!', 'utf8'); // 32 bytes, not a secret
let warned = false;

function key(): Buffer {
  if (env.PII_ENCRYPTION_KEY) return Buffer.from(env.PII_ENCRYPTION_KEY, 'base64');
  if (isProduction) throw new ServiceUnavailableException('Identity verification is not available yet');
  if (!warned) {
    warned = true;
    new Logger('PII').warn('PII_ENCRYPTION_KEY is not set: using the built-in development key. Never do this with real data.');
  }
  return DEV_KEY;
}

/** Throws 503 in production when no key is configured. */
export function assertPiiKeyAvailable(): void {
  key();
}

export function encryptPii(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptPii(stored: string): string {
  const [version, iv, tag, ct] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || !ct) throw new Error('Unreadable encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

export const last4 = (value: string) => value.slice(-4);

/**
 * A GSTIN contains the holder's whole PAN (characters 3–12), so it is stored
 * encrypted like the PAN and shown as state code + last three characters.
 */
export function maskGstin(stored: string | null): string | undefined {
  if (!stored) return undefined;
  try {
    const g = stored.startsWith('v1:') ? decryptPii(stored) : stored;
    return `${g.slice(0, 2)}••••••••••${g.slice(-3)}`;
  } catch {
    return undefined;
  }
}
