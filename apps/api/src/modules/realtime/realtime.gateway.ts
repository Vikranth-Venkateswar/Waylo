import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { JwtVerifier } from '@nestjs/authentication';
import { OnEvent } from '@nestjs/event-emitter';
import { type OnGatewayConnection, type OnGatewayDisconnect, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { RealtimeService, RtError, userRoom } from './realtime.service.js';

interface SocketData {
  userId: string;
  /** Access-token expiry (epoch seconds). */
  exp: number;
  /** Conversations this socket has focused, to clear on disconnect. */
  focused: Set<string>;
}

/** Seconds a socket may outlive its access token before it must present a fresh one. */
const TOKEN_GRACE_SEC = 90;
const USER_RECHECK_MS = 20_000;

/**
 * The `/rt` namespace: authentication at the handshake, per-message
 * re-validation, and dispatch to the handlers feature services registered on
 * RealtimeService.
 *
 * Client events are bound directly on the socket (no `@SubscribeMessage`), so
 * the HTTP-only global guards and pipes are not involved; every payload is
 * validated with the handler's Zod schema instead.
 *
 * Handshake: `io(url + '/rt', { auth: { token: <access token> } })` (an
 * `Authorization: Bearer` header is accepted too). A connection without a
 * valid token is refused with `connect_error` "unauthorized".
 */
@WebSocketGateway({ namespace: '/rt' })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly verifier = new JwtVerifier({ key: env.JWT_ACCESS_SECRET, issuer: 'waylo' });
  private nsp?: Namespace;
  private sweep?: NodeJS.Timeout;
  private readonly activeCache = new Map<string, { ok: boolean; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(nsp: Namespace): void {
    this.nsp = nsp;
    this.realtime.attach(nsp);
    nsp.use((socket, next) => {
      this.authenticate(socket)
        .then((ok) => next(ok ? undefined : new Error('unauthorized')))
        .catch(() => next(new Error('unauthorized')));
    });
    // Sockets whose token ran out, or whose account is no longer active, are closed.
    this.sweep = setInterval(() => void this.sweepSockets(), 30_000);
    this.sweep.unref();
  }

  onModuleDestroy(): void {
    if (this.sweep) clearInterval(this.sweep);
  }

  private tokenOf(socket: Socket): string | undefined {
    const auth = socket.handshake.auth as { token?: unknown } | undefined;
    if (typeof auth?.token === 'string' && auth.token) return auth.token.replace(/^Bearer /i, '');
    const header = socket.handshake.headers.authorization;
    if (typeof header === 'string' && /^Bearer /i.test(header)) return header.slice(7);
    return undefined;
  }

  private async verify(token: string): Promise<{ userId: string; exp: number } | null> {
    try {
      const claims = await this.verifier.verify(token);
      if (!claims.sub || !claims.exp) return null;
      if (!(await this.isActive(claims.sub, true))) return null;
      return { userId: claims.sub, exp: claims.exp };
    } catch {
      return null;
    }
  }

  private async authenticate(socket: Socket): Promise<boolean> {
    const token = this.tokenOf(socket);
    if (!token) return false;
    const result = await this.verify(token);
    if (!result) return false;
    const data = socket.data as SocketData;
    data.userId = result.userId;
    data.exp = result.exp;
    data.focused = new Set();
    return true;
  }

  private async isActive(userId: string, fresh = false): Promise<boolean> {
    const hit = this.activeCache.get(userId);
    if (!fresh && hit && Date.now() - hit.at < USER_RECHECK_MS) return hit.ok;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } });
    const ok = user?.status === 'ACTIVE';
    this.activeCache.set(userId, { ok, at: Date.now() });
    if (this.activeCache.size > 5000) this.activeCache.clear();
    return ok;
  }

  private expired(data: SocketData): boolean {
    return Date.now() / 1000 > data.exp + TOKEN_GRACE_SEC;
  }

  async handleConnection(socket: Socket): Promise<void> {
    const data = socket.data as SocketData;
    if (!data?.userId) {
      socket.disconnect(true);
      return;
    }
    await socket.join(userRoom(data.userId));

    // A client keeps a long-lived socket by presenting each new access token.
    socket.on('auth:refresh', (payload: unknown, ack?: (r: unknown) => void) => {
      void (async () => {
        const parsed = z.object({ token: z.string().min(1).max(4096) }).safeParse(payload);
        const result = parsed.success ? await this.verify(parsed.data.token) : null;
        if (!result || result.userId !== data.userId) {
          ack?.({ ok: false, error: 'unauthorized' });
          return;
        }
        data.exp = result.exp;
        ack?.({ ok: true });
      })();
    });

    for (const [event, handler] of this.realtime.handlers) {
      socket.on(event, (payload: unknown, ack?: (r: unknown) => void) => {
        void (async () => {
          const reply = typeof ack === 'function' ? ack : () => undefined;
          try {
            if (this.expired(data)) {
              socket.emit('auth:expired', { reason: 'token_expired' });
              reply({ ok: false, error: 'token_expired' });
              socket.disconnect(true);
              return;
            }
            if (!(await this.isActive(data.userId))) {
              reply({ ok: false, error: 'unauthorized' });
              socket.disconnect(true);
              return;
            }
            const parsed = handler.schema.safeParse(payload);
            if (!parsed.success) {
              reply({ ok: false, error: 'invalid_payload' });
              return;
            }
            const result = await handler.fn({ userId: data.userId, socket }, parsed.data);
            reply({ ok: true, ...(result ?? {}) });
          } catch (e) {
            if (e instanceof RtError) reply({ ok: false, error: e.code });
            else {
              this.logger.error(`handler ${event} failed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
              reply({ ok: false, error: 'internal_error' });
            }
          }
        })();
      });
    }
    socket.emit('ready', { userId: data.userId, serverTime: new Date().toISOString() });
  }

  async handleDisconnect(socket: Socket): Promise<void> {
    const data = socket.data as SocketData;
    if (!data?.userId) return;
    for (const conversationId of data.focused ?? []) await this.realtime.setFocus(data.userId, conversationId, false);
    await this.realtime.runDisconnect({ userId: data.userId, socket });
  }

  private async sweepSockets(): Promise<void> {
    if (!this.nsp) return;
    for (const socket of this.nsp.sockets.values()) {
      const data = socket.data as SocketData;
      if (!data?.userId) continue;
      if (this.expired(data)) {
        socket.emit('auth:expired', { reason: 'token_expired' });
        socket.disconnect(true);
      } else if (!(await this.isActive(data.userId).catch(() => true))) {
        socket.disconnect(true);
      }
    }
  }

  @OnEvent('account.deactivated')
  @OnEvent('account.deleted')
  onAccountEnded(event: { userId: string }): void {
    this.activeCache.delete(event.userId);
    this.realtime.disconnectUser(event.userId);
  }
}
