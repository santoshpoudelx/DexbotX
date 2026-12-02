import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeStore } from '@/store';
import { api } from '@/store/api';
import { connect } from './realtime';

describe('realtime connection lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reuses the guild connection after navigating away and closes it after the grace period', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const fetchTicket = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'wss://example.test/ws' }),
    });
    vi.stubGlobal('fetch', fetchTicket);
    vi.stubGlobal('WebSocket', class {
      addEventListener() {}
      close() {}
      send() {}
    });

    const dispatch = makeStore().dispatch;
    const releaseFirst = connect('12345678901234567', dispatch);
    await Promise.resolve();
    await Promise.resolve();
    releaseFirst();

    const releaseSecond = connect('12345678901234567', dispatch);
    expect(fetchTicket).toHaveBeenCalledTimes(1);
    releaseSecond();

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const releaseThird = connect('12345678901234567', dispatch);
    expect(fetchTicket).toHaveBeenCalledTimes(2);
    releaseThird();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
  });

  it('invalidates guild settings when a settings revision arrives over the socket', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'wss://example.test/ws' }),
    }));
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    vi.stubGlobal('WebSocket', class {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        listeners.set(type, listener);
      }
      close() {}
      send() {}
    });

    const guildId = '12345678901234567';
    const store = makeStore();
    const dispatch = vi.spyOn(store, 'dispatch');
    const release = connect(guildId, store.dispatch);
    await Promise.resolve();
    await Promise.resolve();

    const message = listeners.get('message');
    if (typeof message === 'function') {
      message(new MessageEvent('message', {
        data: JSON.stringify({ type: 'updated', guildId, kind: 'settings', data: {}, rev: 1 }),
      }));
    }

    expect(dispatch).toHaveBeenCalledWith(api.util.invalidateTags([{ type: 'Guild', id: guildId }]));
    release();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
  });

  it('invalidates Economy status and items when an Economy update arrives over the socket', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'wss://example.test/ws' }),
    }));
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    vi.stubGlobal('WebSocket', class {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        listeners.set(type, listener);
      }
      close() {}
      send() {}
    });

    const guildId = '12345678901234567';
    const store = makeStore();
    const dispatch = vi.spyOn(store, 'dispatch');
    const release = connect(guildId, store.dispatch);
    await Promise.resolve();
    await Promise.resolve();

    const message = listeners.get('message');
    if (typeof message === 'function') {
      message(new MessageEvent('message', {
        data: JSON.stringify({ type: 'updated', guildId, kind: 'economy', data: {}, rev: 1 }),
      }));
    }

    expect(dispatch).toHaveBeenCalledWith(api.util.invalidateTags([
      { type: 'Economy', id: guildId },
      { type: 'Economy', id: `${guildId}:items` },
    ]));
    release();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
  });

  it('invalidates roles and guild membership when roles or installed events arrive', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'wss://example.test/ws' }),
    }));
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    vi.stubGlobal('WebSocket', class {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        listeners.set(type, listener);
      }
      close() {}
      send() {}
    });

    const guildId = '12345678901234568';
    const store = makeStore();
    const dispatch = vi.spyOn(store, 'dispatch');
    const release = connect(guildId, store.dispatch);
    await Promise.resolve();
    await Promise.resolve();

    const message = listeners.get('message');
    if (typeof message === 'function') {
      message(new MessageEvent('message', {
        data: JSON.stringify({ type: 'updated', guildId, kind: 'roles', data: { roleId: '12345678901234569' }, rev: 2 }),
      }));
      message(new MessageEvent('message', {
        data: JSON.stringify({ type: 'left', guildId, kind: 'installed', data: {}, rev: 3 }),
      }));
    }

    expect(dispatch).toHaveBeenCalledWith(api.util.invalidateTags([
      { type: 'Roles', id: guildId },
      { type: 'Guild', id: guildId },
    ]));
    expect(dispatch).toHaveBeenCalledWith(api.util.invalidateTags([
      'Guilds',
      { type: 'Guild', id: guildId },
    ]));
    release();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
  });

  it('does not reconnect when closed with 4401 unauthorized', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const fetchTicket = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'wss://example.test/ws' }),
    });
    vi.stubGlobal('fetch', fetchTicket);
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    vi.stubGlobal('WebSocket', class {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        listeners.set(type, listener);
      }
      close() {}
      send() {}
    });

    const release = connect('12345678901234569', makeStore().dispatch);
    await Promise.resolve();
    await Promise.resolve();

    const close = listeners.get('close');
    if (typeof close === 'function') {
      close({ code: 4401 } as CloseEvent);
    }

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchTicket).toHaveBeenCalledTimes(1);
    release();
  });
});
