/**
 * Outgoing messages in live mode. Pure TypeScript (unit-tested).
 *
 * Every message gets a `clientId` once, on the device. A send that fails for a
 * reason worth retrying (offline, timeout, 5xx) is retried with the SAME
 * clientId, so the server stores it once however many times it arrives.
 * Messages of one conversation are sent in the order they were written.
 */

export interface OutboxItem<TAttachment = unknown> {
  clientId: string;
  /** May be a placeholder id that `resolveConversation` turns into a real one. */
  conversationId: string;
  text?: string;
  attachment?: TAttachment;
}

export interface OutboxConfig<TMessage, TAttachment = unknown> {
  send(conversationId: string, item: OutboxItem<TAttachment>): Promise<TMessage>;
  /** Maps a placeholder conversation id to the real one (creating the thread if needed). */
  resolveConversation?(conversationId: string): Promise<string>;
  isRetryable(error: unknown): boolean;
  onSent(item: OutboxItem<TAttachment>, message: TMessage, conversationId: string): void;
  onFailed(item: OutboxItem<TAttachment>, error: unknown): void;
  /** Waits before attempt n (1-based retry count). */
  wait?(attempt: number): Promise<void>;
  maxAttempts?: number;
}

const DELAYS_MS = [1500, 4000, 10_000];

export function createOutbox<TMessage, TAttachment = unknown>(config: OutboxConfig<TMessage, TAttachment>) {
  const maxAttempts = config.maxAttempts ?? 4;
  const wait = config.wait ?? ((n: number) => new Promise<void>((r) => setTimeout(r, DELAYS_MS[Math.min(n - 1, DELAYS_MS.length - 1)])));
  /** One chain per conversation keeps the order. */
  const chains = new Map<string, Promise<void>>();

  async function deliver(item: OutboxItem<TAttachment>): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        const conversationId = config.resolveConversation ? await config.resolveConversation(item.conversationId) : item.conversationId;
        const message = await config.send(conversationId, item);
        config.onSent(item, message, conversationId);
        return;
      } catch (e) {
        if (attempt >= maxAttempts || !config.isRetryable(e)) {
          config.onFailed(item, e);
          return;
        }
        await wait(attempt);
      }
    }
  }

  return {
    /** Queues a message (first send, or a manual retry of a failed one: pass the same item). */
    enqueue(item: OutboxItem<TAttachment>): Promise<void> {
      const prev = chains.get(item.conversationId) ?? Promise.resolve();
      const next = prev.then(() => deliver(item));
      chains.set(item.conversationId, next);
      void next.finally(() => {
        if (chains.get(item.conversationId) === next) chains.delete(item.conversationId);
      });
      return next;
    },
  };
}
