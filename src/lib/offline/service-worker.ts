'use client';

/**
 * Talking to the service worker.
 *
 * Every exchange is a question with an answer, over a MessagePort, with a
 * timeout: a worker can be starting, updating or absent, and a page that waits
 * forever on one is worse than a page that knows it has no offline support.
 */

const ASK_TIMEOUT_MS = 10_000;

export function serviceWorkerSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!serviceWorkerSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    // A freshly registered worker is not controlling this page yet, and a
    // message to it would go nowhere.
    await navigator.serviceWorker.ready;
    return registration;
  } catch {
    return null;
  }
}

async function ask<T>(message: unknown, timeoutMs = ASK_TIMEOUT_MS): Promise<T | null> {
  if (!serviceWorkerSupported()) return null;
  const worker = navigator.serviceWorker.controller;
  if (!worker) return null;

  return new Promise<T | null>((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data as T);
    };
    try {
      worker.postMessage(message, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Which account's cache the worker should read and write from here on. */
export function setActiveAccount(accountId: string): Promise<{ ok: boolean } | null> {
  return ask<{ ok: boolean }>({ type: 'use-account', accountId });
}

export function cacheUrls(
  urls: readonly string[],
  timeoutMs = 60_000,
): Promise<{ ok: boolean; failed: string[] } | null> {
  return ask<{ ok: boolean; failed: string[] }>({ type: 'cache-urls', urls }, timeoutMs);
}

export async function cachedUrls(urls: readonly string[]): Promise<string[]> {
  const answer = await ask<{ cached: string[] }>({ type: 'cached-urls', urls });
  return answer?.cached ?? [];
}

export function forgetAccountCache(accountId: string): Promise<{ ok: boolean } | null> {
  return ask<{ ok: boolean }>({ type: 'forget-account', accountId });
}

/**
 * The build files this page has actually loaded.
 *
 * Next splits the app into hashed chunks and there is no manifest of which
 * ones a route needs that is safe to read at runtime. What the browser has
 * already fetched for the pages the person has open is the honest answer, and
 * it is exactly what the cached HTML will ask for again offline.
 */
export function loadedBuildAssets(): string[] {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) return [];
  const origin = window.location.origin;
  const seen = new Set<string>();

  for (const entry of performance.getEntriesByType('resource')) {
    const name = entry.name;
    if (!name.startsWith(origin)) continue;
    const path = name.slice(origin.length);
    if (path.startsWith('/_next/static/')) seen.add(name);
  }
  return [...seen];
}
