'use client';

/**
 * Putting a trip on the device, and knowing whether it is really there.
 *
 * "Ready" is checked, not remembered: a flag saying the download succeeded
 * once would survive the cache being evicted, and the first anyone would hear
 * of it is an aeroplane. Both halves — the trip's data and the pages that
 * render it — are looked up each time the question is asked.
 */

import type { NoteDocument } from '@/lib/notes/types';
import { getNotes, getTrip, putNotes, putTrip, requestPersistence } from './db';
import type { OfflineDay, OfflineTrip } from './types';
import {
  cacheUrls,
  cachedUrls,
  loadedBuildAssets,
  registerServiceWorker,
  setActiveAccount,
} from './service-worker';

export interface TripSnapshot {
  accountId: string;
  tripId: string;
  name: string;
  destination: string;
  startDate: string | null;
  endDate: string | null;
  days: OfflineDay[];
  canEdit: boolean;
  document: NoteDocument;
  documentUpdatedAt: string | null;
}

/** The pages a downloaded trip has to be able to open with no network. */
export function tripRoutes(tripId: string): string[] {
  if (typeof window === 'undefined') return [];
  const base = window.location.origin;
  return [
    `${base}/trips/${tripId}`,
    `${base}/trips/${tripId}/itinerary`,
    `${base}/trips/${tripId}/notes`,
  ];
}

export type ReadyState = 'ready' | 'partial' | 'absent' | 'unsupported';

export async function tripReadyState(accountId: string, tripId: string): Promise<ReadyState> {
  if (typeof indexedDB === 'undefined') return 'unsupported';

  const [trip, notes] = await Promise.all([
    getTrip(accountId, tripId).catch(() => undefined),
    getNotes(accountId, tripId).catch(() => undefined),
  ]);
  if (!trip || !notes) return 'absent';

  const routes = tripRoutes(tripId);
  const cached = await cachedUrls(routes);
  if (cached.length === 0) return 'absent';
  // The itinerary and the notes are the two the person was promised; the
  // overview is nice to have.
  return cached.length === routes.length ? 'ready' : 'partial';
}

export interface DownloadReport {
  state: ReadyState;
  /** Pages that could not be stored. Empty on a clean download. */
  missing: string[];
  /** Whether the browser agreed not to evict this origin under pressure. */
  persisted: boolean;
}

export async function downloadTrip(snapshot: TripSnapshot): Promise<DownloadReport> {
  if (typeof indexedDB === 'undefined') {
    return { state: 'unsupported', missing: [], persisted: false };
  }

  const trip: OfflineTrip = {
    tripId: snapshot.tripId,
    name: snapshot.name,
    destination: snapshot.destination,
    startDate: snapshot.startDate,
    endDate: snapshot.endDate,
    days: snapshot.days,
    canEdit: snapshot.canEdit,
    cachedAt: Date.now(),
  };

  await putTrip(snapshot.accountId, trip);

  // Anything already written here and not yet sent outranks the server's copy;
  // downloading a trip must never roll back an edit waiting to go up.
  const existing = await getNotes(snapshot.accountId, snapshot.tripId).catch(() => undefined);
  await putNotes(snapshot.accountId, {
    tripId: snapshot.tripId,
    base: snapshot.document,
    baseUpdatedAt: snapshot.documentUpdatedAt,
    document: existing?.document ?? snapshot.document,
    updatedAt: Date.now(),
  });

  await registerServiceWorker();
  await setActiveAccount(snapshot.accountId);

  const routes = tripRoutes(snapshot.tripId);
  const result = await cacheUrls([...routes, ...loadedBuildAssets()]);
  const persisted = await requestPersistence();

  return {
    state: await tripReadyState(snapshot.accountId, snapshot.tripId),
    missing: (result?.failed ?? []).filter((url) => routes.includes(url)),
    persisted,
  };
}
