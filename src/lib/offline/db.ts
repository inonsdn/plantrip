/**
 * The device's copy of a trip.
 *
 * IndexedDB rather than localStorage: this holds whole documents and a queue
 * that has to survive the tab closing, and localStorage is synchronous, small,
 * and string-only. No wrapper library — the four calls needed are wrapped here
 * instead of adding a dependency for them.
 *
 * One database per account. Signing in as somebody else cannot reach the
 * previous account's trips, because the name of the database it would have to
 * open is derived from the account id and nothing enumerates the others.
 */

import type { OfflineNotes, OfflineTrip, PendingSave, StoredConflict } from './types';

const VERSION = 1;

const TRIPS = 'trips';
const NOTES = 'notes';
const QUEUE = 'queue';
const CONFLICTS = 'conflicts';

export function databaseName(accountId: string): string {
  return `tripmate-offline:${accountId}`;
}

export function offlineAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function open(accountId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName(accountId), VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of [TRIPS, NOTES, QUEUE, CONFLICTS]) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'tripId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('เปิดที่เก็บข้อมูลในเครื่องไม่ได้'));
    request.onblocked = () => reject(new Error('ที่เก็บข้อมูลในเครื่องถูกใช้งานอยู่'));
  });
}

function run<T>(
  accountId: string,
  store: string,
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  return open(accountId).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const request = body(transaction.objectStore(store));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error ?? new Error('เขียนลงเครื่องไม่สำเร็จ'));
        transaction.oncomplete = () => db.close();
      }),
  );
}

// ---------------------------------------------------------------------------
// trips
// ---------------------------------------------------------------------------

export function putTrip(accountId: string, trip: OfflineTrip): Promise<void> {
  return run(accountId, TRIPS, 'readwrite', (store) => store.put(trip));
}

export function getTrip(accountId: string, tripId: string): Promise<OfflineTrip | undefined> {
  return run(accountId, TRIPS, 'readonly', (store) => store.get(tripId));
}

export function listTrips(accountId: string): Promise<OfflineTrip[]> {
  return run<OfflineTrip[]>(accountId, TRIPS, 'readonly', (store) => store.getAll());
}

// ---------------------------------------------------------------------------
// notes
// ---------------------------------------------------------------------------

export function putNotes(accountId: string, notes: OfflineNotes): Promise<void> {
  return run(accountId, NOTES, 'readwrite', (store) => store.put(notes));
}

export function getNotes(accountId: string, tripId: string): Promise<OfflineNotes | undefined> {
  return run(accountId, NOTES, 'readonly', (store) => store.get(tripId));
}

// ---------------------------------------------------------------------------
// the queue
// ---------------------------------------------------------------------------

export function putPending(accountId: string, pending: PendingSave): Promise<void> {
  return run(accountId, QUEUE, 'readwrite', (store) => store.put(pending));
}

export function getPending(accountId: string, tripId: string): Promise<PendingSave | undefined> {
  return run(accountId, QUEUE, 'readonly', (store) => store.get(tripId));
}

export function listPending(accountId: string): Promise<PendingSave[]> {
  return run<PendingSave[]>(accountId, QUEUE, 'readonly', (store) => store.getAll());
}

export function clearPending(accountId: string, tripId: string): Promise<void> {
  return run(accountId, QUEUE, 'readwrite', (store) => store.delete(tripId));
}

// ---------------------------------------------------------------------------
// conflicts
// ---------------------------------------------------------------------------

export function putConflict(accountId: string, conflict: StoredConflict): Promise<void> {
  return run(accountId, CONFLICTS, 'readwrite', (store) => store.put(conflict));
}

export function getConflict(
  accountId: string,
  tripId: string,
): Promise<StoredConflict | undefined> {
  return run(accountId, CONFLICTS, 'readonly', (store) => store.get(tripId));
}

export function clearConflict(accountId: string, tripId: string): Promise<void> {
  return run(accountId, CONFLICTS, 'readwrite', (store) => store.delete(tripId));
}

// ---------------------------------------------------------------------------

/** Everything this account kept on the device. */
export function forgetAccount(accountId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName(accountId));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('ลบข้อมูลในเครื่องไม่สำเร็จ'));
    // Another tab still has it open; it will go when that tab does.
    request.onblocked = () => resolve();
  });
}

/**
 * Asks the browser not to evict this origin's storage under pressure.
 *
 * iOS grants it only for a site the person has added to their home screen, and
 * refuses quietly otherwise, so the answer is reported rather than relied on.
 */
export async function requestPersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
