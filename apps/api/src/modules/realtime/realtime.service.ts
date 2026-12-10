import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Namespace, Socket } from 'socket.io';
import type { z } from 'zod';
import { REDIS } from '../../common/redis/redis.module.js';

/** Who sent a socket message. */
export interface RtContext {
  userId: string;
  socket: Socket;
}

export type RtResult = Record<string, unknown> | void;
type Handler = { schema: z.ZodType; fn: (ctx: RtContext, payload: any) => Promise<RtResult> | RtResult };

/** Error whose `code` is sent back to the client in the acknowledgement. */
export class RtError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export const userRoom = (userId: string) => `user:${userId}`;
/** One room per (group, member): lets a broadcast skip recipients individually. */
export const groupUserRoom = (groupId: string, userId: string) => `group:${groupId}:u:${userId}`;

/**
 * The server side of the `/rt` Socket.IO namespace as the rest of the API
 * sees it: emit to a user or to chosen members of a group, and register
 * handlers for client events. Feature services register their handlers in
 * `onModuleInit`; the gateway binds them to every socket.
 *
 * Works across API instances (Redis adapter). Before the gateway is up (unit
 * tests, CLI scripts) every emit is a silent no-op.
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private nsp?: Namespace;
  readonly handlers = new Map<string, Handler>();
  private readonly disconnectListeners: ((ctx: RtContext) => void | Promise<void>)[] = [];

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Called by the gateway once the namespace exists. */
  attach(nsp: Namespace): void {
    this.nsp = nsp;
  }

  /** Registers the handler for a client → server event. The payload is validated with `schema` first. */
  handle<S extends z.ZodType>(event: string, schema: S, fn: (ctx: RtContext, payload: z.infer<S>) => Promise<RtResult> | RtResult): void {
    this.handlers.set(event, { schema, fn });
  }

  onDisconnect(fn: (ctx: RtContext) => void | Promise<void>): void {
    this.disconnectListeners.push(fn);
  }

  async runDisconnect(ctx: RtContext): Promise<void> {
    for (const fn of this.disconnectListeners) {
      try {
        await fn(ctx);
      } catch (e) {
        this.logger.warn(`disconnect listener failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** Sends an event to every socket of one user. */
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.nsp?.to(userRoom(userId)).emit(event, payload);
  }

  emitToUsers(userIds: Iterable<string>, event: string, payload: unknown): void {
    const rooms = [...new Set(userIds)].map(userRoom);
    if (rooms.length) this.nsp?.to(rooms).emit(event, payload);
  }

  /**
   * Sends an event to the given members of a group, but only to their sockets
   * that have joined that group's live view (`group:join`).
   */
  emitToGroup(groupId: string, userIds: Iterable<string>, event: string, payload: unknown): void {
    const rooms = [...new Set(userIds)].map((u) => groupUserRoom(groupId, u));
    if (rooms.length) this.nsp?.to(rooms).emit(event, payload);
  }

  /** Removes all of a user's sockets from a group's live view (left, removed, ride over). */
  removeFromGroup(groupId: string, userId: string): void {
    this.nsp?.in(groupUserRoom(groupId, userId)).socketsLeave(groupUserRoom(groupId, userId));
  }

  /* ───────────── Generic rooms (live sessions) ───────────── */

  /** Sends an event to every socket in a named room. */
  emitToRoom(room: string, event: string, payload: unknown): void {
    this.nsp?.to(room).emit(event, payload);
  }

  /** Takes all of one user's sockets (on every instance) out of a room. */
  removeUserFromRoom(room: string, userId: string): void {
    this.nsp?.in(userRoom(userId)).socketsLeave(room);
  }

  /** Empties a room (the session it belongs to is over). */
  closeRoom(room: string): void {
    this.nsp?.in(room).socketsLeave(room);
  }

  /** Ends every socket of a user (account deactivated, deleted or suspended). */
  disconnectUser(userId: string, reason = 'account_inactive'): void {
    if (!this.nsp) return;
    this.nsp.to(userRoom(userId)).emit('auth:expired', { reason });
    this.nsp.in(userRoom(userId)).disconnectSockets(true);
  }

  /* ───────────── "Which conversation is this user looking at?" ───────────── */

  private focusKey(userId: string, conversationId: string): string {
    return `rt:focus:${userId}:${conversationId}`;
  }

  async setFocus(userId: string, conversationId: string, focused: boolean): Promise<void> {
    try {
      if (focused) await this.redis.set(this.focusKey(userId, conversationId), '1', 'EX', 300);
      else await this.redis.del(this.focusKey(userId, conversationId));
    } catch {
      /* presence is best-effort */
    }
  }

  async isFocused(userId: string, conversationId: string): Promise<boolean> {
    try {
      return (await this.redis.exists(this.focusKey(userId, conversationId))) === 1;
    } catch {
      return false;
    }
  }
}
