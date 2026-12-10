import { describe, expect, it, vi } from 'vitest';
import { createOutbox, type OutboxItem } from '../outbox';

class Retryable extends Error {}

function setup(send: (conversationId: string, item: OutboxItem) => Promise<{ id: string }>, extra: Partial<Parameters<typeof createOutbox>[0]> = {}) {
  const onSent = vi.fn();
  const onFailed = vi.fn();
  const outbox = createOutbox<{ id: string }>({
    send,
    isRetryable: (e) => e instanceof Retryable,
    onSent,
    onFailed,
    wait: async () => undefined,
    ...extra,
  } as Parameters<typeof createOutbox<{ id: string }>>[0]);
  return { outbox, onSent, onFailed };
}

describe('message outbox', () => {
  it('retries a failed send with the same clientId, so the server can de-duplicate', async () => {
    const seen: string[] = [];
    let calls = 0;
    const { outbox, onSent, onFailed } = setup(async (_c, item) => {
      seen.push(item.clientId);
      if (++calls < 3) throw new Retryable('offline');
      return { id: 'm1' };
    });
    await outbox.enqueue({ clientId: 'c-1', conversationId: 'conv', text: 'hi' });
    expect(seen).toEqual(['c-1', 'c-1', 'c-1']);
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(onSent.mock.calls[0][1]).toEqual({ id: 'm1' });
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('gives up after the attempt limit and reports the failure once', async () => {
    const send = vi.fn(async () => {
      throw new Retryable('offline');
    });
    const { outbox, onSent, onFailed } = setup(send, { maxAttempts: 3 });
    await outbox.enqueue({ clientId: 'c-2', conversationId: 'conv', text: 'hi' });
    expect(send).toHaveBeenCalledTimes(3);
    expect(onSent).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('does not retry an error the server will never accept (blocked, validation)', async () => {
    const send = vi.fn(async () => {
      throw new Error('blocked');
    });
    const { outbox, onFailed } = setup(send);
    await outbox.enqueue({ clientId: 'c-3', conversationId: 'conv', text: 'hi' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('a manual retry re-sends the same item with the same clientId', async () => {
    let fail = true;
    const seen: string[] = [];
    const { outbox, onSent, onFailed } = setup(async (_c, item) => {
      seen.push(item.clientId);
      if (fail) throw new Error('nope');
      return { id: 'm9' };
    });
    const item = { clientId: 'c-4', conversationId: 'conv', text: 'hi' };
    await outbox.enqueue(item);
    expect(onFailed).toHaveBeenCalledTimes(1);
    fail = false;
    await outbox.enqueue(item);
    expect(seen).toEqual(['c-4', 'c-4']);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('sends the messages of one conversation in the order they were written', async () => {
    const order: string[] = [];
    let first = true;
    const { outbox } = setup(async (_c, item) => {
      if (item.clientId === 'a' && first) {
        first = false;
        throw new Retryable('offline'); // "a" needs a retry; "b" must still wait behind it
      }
      order.push(item.clientId);
      return { id: item.clientId };
    });
    await Promise.all([outbox.enqueue({ clientId: 'a', conversationId: 'conv', text: '1' }), outbox.enqueue({ clientId: 'b', conversationId: 'conv', text: '2' })]);
    expect(order).toEqual(['a', 'b']);
  });

  it('creates the conversation behind a placeholder id before sending, and sends to the real one', async () => {
    const targets: string[] = [];
    const resolveConversation = vi.fn(async (id: string) => (id === 'pending:direct:u2' ? 'real-conv' : id));
    const { outbox, onSent } = setup(
      async (conversationId) => {
        targets.push(conversationId);
        return { id: 'm' };
      },
      { resolveConversation },
    );
    await outbox.enqueue({ clientId: 'c-5', conversationId: 'pending:direct:u2', text: 'hello' });
    expect(targets).toEqual(['real-conv']);
    expect(onSent.mock.calls[0][2]).toBe('real-conv');
  });
});
