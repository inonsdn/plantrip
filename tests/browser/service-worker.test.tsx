import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The service worker, registered for real.
 *
 * This is the half of offline support that IndexedDB cannot provide: the
 * documents and build files a cold start needs before any of this project's
 * JavaScript is running. If the worker does not take control and does not keep
 * what it is handed, a downloaded trip opens to nothing — and that failure
 * only shows up on a device with no network, which is the worst place to find
 * it.
 *
 * Nothing here is skippable. An early return on "no worker" would turn the
 * one check that matters into a test that passes by not running, which is
 * exactly the shape of green this file exists to rule out.
 */

const ALICE = 'sw-test-alice';
const BOB = 'sw-test-bob';

let registration: ServiceWorkerRegistration | null = null;

function ask<T>(message: unknown, timeoutMs = 8000): Promise<T | null> {
  const worker = navigator.serviceWorker.controller;
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data as T);
    };
    worker.postMessage(message, [channel.port2]);
  });
}

beforeAll(async () => {
  if (!('serviceWorker' in navigator)) return;
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    // `clients.claim()` runs on activate, but the page it claims is told
    // asynchronously; without this the first message has nowhere to go.
    for (let wait = 0; wait < 50 && !navigator.serviceWorker.controller; wait += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (error) {
    throw new Error(`ลงทะเบียน service worker ไม่สำเร็จ: ${String(error)}`);
  }
}, 30_000);

afterAll(async () => {
  await ask({ type: 'forget-account', accountId: ALICE });
  await ask({ type: 'forget-account', accountId: BOB });
  await registration?.unregister();
});

const controlling = () => Boolean(navigator.serviceWorker?.controller);

describe('the worker that serves a downloaded trip', () => {
  it('takes control of the page', () => {
    expect(registration).not.toBeNull();
    expect(controlling()).toBe(true);
  });

  it('keeps what it is asked to keep, and says so afterwards', async () => {
    await ask({ type: 'use-account', accountId: ALICE });

    const url = new URL('/sw.js', window.location.origin).href;
    const stored = await ask<{ ok: boolean; failed: string[] }>({
      type: 'cache-urls',
      urls: [url],
    });
    expect(stored?.ok).toBe(true);

    const found = await ask<{ cached: string[] }>({ type: 'cached-urls', urls: [url] });
    expect(found?.cached).toEqual([url]);
  });

  it('puts one account’s pages where another account cannot be served them', async () => {
    const url = new URL('/sw.js', window.location.origin).href;

    await ask({ type: 'use-account', accountId: ALICE });
    await ask({ type: 'cache-urls', urls: [url] });

    // Signing in as somebody else: the worker now reads a different cache, so
    // the previous account's server-rendered pages are not reachable.
    await ask({ type: 'use-account', accountId: BOB });
    const found = await ask<{ cached: string[] }>({ type: 'cached-urls', urls: [url] });
    expect(found?.cached).toEqual([]);

    await ask({ type: 'use-account', accountId: ALICE });
    const again = await ask<{ cached: string[] }>({ type: 'cached-urls', urls: [url] });
    expect(again?.cached).toEqual([url]);
  });

  it('survives one bad URL instead of abandoning the whole trip', async () => {
    await ask({ type: 'use-account', accountId: ALICE });

    const good = new URL('/sw.js', window.location.origin).href;
    const gone = new URL('/_next/static/chunks/not-a-real-chunk.js', window.location.origin).href;

    const stored = await ask<{ ok: boolean; failed: string[] }>({
      type: 'cache-urls',
      urls: [good, gone],
    });
    expect(stored?.ok).toBe(false);
    expect(stored?.failed).toEqual([gone]);

    // The one that could be fetched is still kept.
    const found = await ask<{ cached: string[] }>({ type: 'cached-urls', urls: [good] });
    expect(found?.cached).toEqual([good]);
  });

  it('forgets an account completely when it signs out', async () => {
    const url = new URL('/sw.js', window.location.origin).href;

    await ask({ type: 'use-account', accountId: ALICE });
    await ask({ type: 'cache-urls', urls: [url] });
    await ask({ type: 'forget-account', accountId: ALICE });

    await ask({ type: 'use-account', accountId: ALICE });
    const found = await ask<{ cached: string[] }>({ type: 'cached-urls', urls: [url] });
    expect(found?.cached).toEqual([]);
  });

  it('refuses to keep anything while no account is active', async () => {
    await ask({ type: 'forget-account', accountId: ALICE });
    const stored = await ask<{ ok: boolean; error: string }>({
      type: 'cache-urls',
      urls: [new URL('/sw.js', window.location.origin).href],
    });
    expect(stored?.ok).toBe(false);
    expect(stored?.error).toBe('no-account');
  });
});
