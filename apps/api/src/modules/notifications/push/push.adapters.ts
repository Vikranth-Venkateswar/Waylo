import { createPrivateKey, type KeyObject, sign } from 'node:crypto';
import http2 from 'node:http2';
import { Logger } from '@nestjs/common';
import { env } from '../../../config/env.js';

export interface PushMessage {
  title: string;
  body: string;
  /** String key/values delivered to the app (which screen to open). */
  data: Record<string, string>;
  /** Unread badge for iOS. */
  badge?: number;
}

export interface PushResult {
  sent: number;
  /** Tokens the provider says are dead: the caller deletes them. */
  invalidTokens: string[];
}

/** One push provider. `configured` is false until the owner supplies its credentials. */
export interface PushAdapter {
  readonly provider: 'FCM' | 'APNS' | 'EXPO';
  readonly configured: boolean;
  send(tokens: string[], message: PushMessage): Promise<PushResult>;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/* ───────────── Firebase Cloud Messaging (Android, and iOS when routed through Firebase) ───────────── */

export class FcmAdapter implements PushAdapter {
  readonly provider = 'FCM' as const;
  private readonly logger = new Logger('FcmAdapter');
  private messaging?: { sendEachForMulticast(m: unknown): Promise<{ responses: { success: boolean; error?: { code?: string } }[] }> };

  get configured(): boolean {
    return !!env.FCM_SERVICE_ACCOUNT_BASE64;
  }

  private async client() {
    if (this.messaging) return this.messaging;
    // Loaded only when configured: firebase-admin is large and needs credentials.
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');
    const json = JSON.parse(Buffer.from(env.FCM_SERVICE_ACCOUNT_BASE64!, 'base64').toString('utf8')) as Record<string, string>;
    const app = getApps().find((a) => a.name === 'waylo-push') ?? initializeApp({ credential: cert(json as never) }, 'waylo-push');
    this.messaging = getMessaging(app) as never;
    return this.messaging!;
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (!this.configured || tokens.length === 0) return { sent: 0, invalidTokens: [] };
    const messaging = await this.client();
    const invalidTokens: string[] = [];
    let sent = 0;
    for (let i = 0; i < tokens.length; i += 500) {
      const chunk = tokens.slice(i, i + 500);
      const res = await messaging.sendEachForMulticast({
        tokens: chunk,
        notification: { title: message.title, body: message.body },
        data: message.data,
        android: { priority: 'high' },
        apns: { payload: { aps: { sound: 'default', ...(message.badge !== undefined ? { badge: message.badge } : {}) } } },
      });
      res.responses.forEach((r, idx) => {
        if (r.success) sent++;
        else if (r.error?.code === 'messaging/registration-token-not-registered' || r.error?.code === 'messaging/invalid-registration-token') invalidTokens.push(chunk[idx]!);
      });
    }
    this.logger.log(`fcm sent=${sent} invalid=${invalidTokens.length}`);
    return { sent, invalidTokens };
  }
}

/* ───────────── Apple Push Notification service (direct, token-based auth) ───────────── */

export class ApnsAdapter implements PushAdapter {
  readonly provider = 'APNS' as const;
  private readonly logger = new Logger('ApnsAdapter');
  private key?: KeyObject;
  private jwt?: { value: string; issuedAt: number };

  get configured(): boolean {
    return !!(env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_KEY_BASE64 && env.APNS_BUNDLE_ID);
  }

  /** Provider token (ES256). Apple accepts one for up to an hour; we renew every 40 minutes. */
  providerToken(now = Date.now()): string {
    if (this.jwt && now - this.jwt.issuedAt < 40 * 60_000) return this.jwt.value;
    this.key ??= createPrivateKey(Buffer.from(env.APNS_KEY_BASE64!, 'base64').toString('utf8'));
    const header = b64url(JSON.stringify({ alg: 'ES256', kid: env.APNS_KEY_ID }));
    const claims = b64url(JSON.stringify({ iss: env.APNS_TEAM_ID, iat: Math.floor(now / 1000) }));
    const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: this.key, dsaEncoding: 'ieee-p1363' });
    this.jwt = { value: `${header}.${claims}.${b64url(signature)}`, issuedAt: now };
    return this.jwt.value;
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (!this.configured || tokens.length === 0) return { sent: 0, invalidTokens: [] };
    const host = env.APNS_PRODUCTION ? 'https://api.push.apple.com' : 'https://api.sandbox.push.apple.com';
    const session = http2.connect(host);
    session.on('error', () => undefined);
    const invalidTokens: string[] = [];
    let sent = 0;
    const payload = JSON.stringify({
      aps: { alert: { title: message.title, body: message.body }, sound: 'default', ...(message.badge !== undefined ? { badge: message.badge } : {}) },
      ...message.data,
    });
    try {
      const jwt = this.providerToken();
      await Promise.all(
        tokens.map(
          (token) =>
            new Promise<void>((resolve) => {
              const req = session.request({
                ':method': 'POST',
                ':path': `/3/device/${token}`,
                authorization: `bearer ${jwt}`,
                'apns-topic': env.APNS_BUNDLE_ID!,
                'apns-push-type': 'alert',
                'apns-priority': '10',
                'content-type': 'application/json',
              });
              let status = 0;
              let body = '';
              req.setTimeout(10_000, () => req.close());
              req.on('response', (headers) => (status = Number(headers[':status'])));
              req.on('data', (c: Buffer) => (body += c.toString()));
              req.on('error', () => resolve());
              req.on('close', () => {
                if (status === 200) sent++;
                else if (status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(body)) invalidTokens.push(token);
                resolve();
              });
              req.end(payload);
            }),
        ),
      );
    } finally {
      session.close();
    }
    this.logger.log(`apns sent=${sent} invalid=${invalidTokens.length}`);
    return { sent, invalidTokens };
  }
}

/* ───────────── Expo push service (Expo Go and development builds using Expo tokens) ───────────── */

export class ExpoAdapter implements PushAdapter {
  readonly provider = 'EXPO' as const;
  private readonly logger = new Logger('ExpoAdapter');
  /** Replaceable in tests. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);
  /** Expo's push service needs no credentials unless the project enabled enhanced security. */
  readonly configured = true;

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { sent: 0, invalidTokens: [] };
    const invalidTokens: string[] = [];
    let sent = 0;
    for (let i = 0; i < tokens.length; i += 100) {
      const chunk = tokens.slice(i, i + 100);
      try {
        const res = await this.fetchImpl('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
          },
          body: JSON.stringify(chunk.map((to) => ({ to, title: message.title, body: message.body, data: message.data, sound: 'default', badge: message.badge }))),
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await res.json().catch(() => null)) as { data?: { status: string; details?: { error?: string } }[] } | null;
        (json?.data ?? []).forEach((ticket, idx) => {
          if (ticket.status === 'ok') sent++;
          else if (ticket.details?.error === 'DeviceNotRegistered') invalidTokens.push(chunk[idx]!);
        });
      } catch (e) {
        this.logger.warn(`expo push failed: ${e instanceof Error ? e.name : 'error'}`);
      }
    }
    this.logger.log(`expo sent=${sent} invalid=${invalidTokens.length}`);
    return { sent, invalidTokens };
  }
}
