'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { saveTripNotesAction } from '@/lib/actions/notes';
import { serializeDocument } from '@/lib/notes/serialize';
import type { NoteDocument } from '@/lib/notes/types';
import {
  clearConflict,
  clearPending,
  getConflict,
  getNotes,
  getPending,
  listPending,
  offlineAvailable,
  putConflict,
  putNotes,
  putPending,
} from '@/lib/offline/db';
import { recordLocalEdit, syncPending, type SyncDeps } from '@/lib/offline/sync';
import type { PendingSave, SaveOutcome, StoredConflict } from '@/lib/offline/types';

export type NotesStatus =
  | { phase: 'loading' }
  /** Everything here is on the server too. */
  | { phase: 'synced' }
  /** Written to the device, waiting for a network. */
  | { phase: 'local' }
  | { phase: 'syncing' }
  /** The device refused the write. What is on screen has not been kept. */
  | { phase: 'local-error'; message: string }
  /** Kept here, but the server cannot take it yet. */
  | { phase: 'blocked'; message: string };

/** Other tabs of the same trip, so a tick in one is a tick in all of them. */
const CHANNEL = 'tripmate:notes';

function deps(accountId: string, send: SyncDeps['send']): SyncDeps {
  return {
    listPending: () => listPending(accountId),
    getNotes: (tripId) => getNotes(accountId, tripId),
    putNotes: (notes) => putNotes(accountId, notes),
    putPending: (pending) => putPending(accountId, pending),
    clearPending: (tripId) => clearPending(accountId, tripId),
    putConflict: (conflict) => putConflict(accountId, conflict),
    send,
  };
}

async function sendToServer(pending: PendingSave): Promise<SaveOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'offline' };

  try {
    const result = await saveTripNotesAction({
      tripId: pending.tripId,
      document: serializeDocument(pending.document),
      baseUpdatedAt: pending.baseUpdatedAt,
    });

    if (result.ok) return { kind: 'saved', updatedAt: result.updatedAt };
    if (result.reason === 'storage-missing') {
      return { kind: 'storage-missing', message: result.error };
    }
    if (result.reason === 'unauthorized') return { kind: 'unauthorized' };
    if (result.reason === 'stale' && result.remote) {
      return {
        kind: 'stale',
        remote: result.remote,
        remoteUpdatedAt: result.remoteUpdatedAt ?? null,
      };
    }
    return { kind: 'failed', message: result.error };
  } catch {
    // A server action that cannot reach the server throws; that is the
    // network, not a refusal, so the queue waits rather than counting a
    // failure against the edit.
    return { kind: 'offline' };
  }
}

export interface OfflineNotesHandle {
  document: NoteDocument;
  status: NotesStatus;
  conflict: StoredConflict | null;
  /** Writes to the device first, then queues the trip for sync. */
  update: (next: NoteDocument) => void;
  /** Keeps one side of a conflict and sends it, overriding the other. */
  resolveConflict: (keep: 'local' | 'remote') => Promise<void>;
  syncNow: () => void;
}

/**
 * The trip's notes, offline first.
 *
 * Reads the device before the server copy it was handed, so a page restored
 * from the cache with week-old HTML still shows what was typed on the plane.
 * Every edit is written down before anything is sent, and nothing leaves the
 * queue until the server confirms it.
 */
export function useOfflineNotes(
  accountId: string,
  tripId: string,
  serverDocument: NoteDocument,
  serverUpdatedAt: string | null,
): OfflineNotesHandle {
  const [document, setDocumentState] = useState(serverDocument);
  const [status, setStatus] = useState<NotesStatus>({ phase: 'loading' });
  const [conflict, setConflict] = useState<StoredConflict | null>(null);

  const syncTimer = useRef<number | null>(null);
  const running = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const refreshFromDevice = useCallback(async () => {
    const [stored, held] = await Promise.all([
      getNotes(accountId, tripId).catch(() => undefined),
      getConflict(accountId, tripId).catch(() => undefined),
    ]);
    if (stored) setDocumentState(stored.document);
    setConflict(held ?? null);
  }, [accountId, tripId]);

  const runSync = useCallback(async () => {
    if (running.current || !offlineAvailable()) return;
    running.current = true;
    try {
      const pending = await getPending(accountId, tripId).catch(() => undefined);
      if (!pending) {
        setStatus((current) => (current.phase === 'local-error' ? current : { phase: 'synced' }));
        return;
      }
      setStatus({ phase: 'syncing' });
      const report = await syncPending(deps(accountId, sendToServer));

      await refreshFromDevice();

      if (report.conflicted.includes(tripId)) {
        setStatus({ phase: 'local' });
      } else if (report.saved.includes(tripId)) {
        setStatus({ phase: 'synced' });
        channel.current?.postMessage({ tripId });
      } else if (report.reason === 'storage-missing') {
        setStatus({
          phase: 'blocked',
          message: 'เก็บไว้ในเครื่องแล้ว · เซิร์ฟเวอร์ยังไม่มีที่เก็บโน้ต',
        });
      } else {
        setStatus({ phase: 'local' });
      }
    } finally {
      running.current = false;
    }
  }, [accountId, tripId, refreshFromDevice]);

  // First read: the device wins over the page it arrived with.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!offlineAvailable()) {
        setStatus({ phase: 'synced' });
        return;
      }
      try {
        const stored = await getNotes(accountId, tripId);
        if (cancelled) return;

        if (stored) {
          setDocumentState(stored.document);
        } else {
          await putNotes(accountId, {
            tripId,
            base: serverDocument,
            baseUpdatedAt: serverUpdatedAt,
            document: serverDocument,
            updatedAt: Date.now(),
          });
        }
        const held = await getConflict(accountId, tripId);
        if (!cancelled) setConflict(held ?? null);
      } catch {
        if (!cancelled) {
          setStatus({ phase: 'local-error', message: 'อ่านข้อมูลในเครื่องไม่ได้' });
          return;
        }
      }
      if (!cancelled) void runSync();
    })();
    return () => {
      cancelled = true;
    };
    // Deliberately once per trip: re-running it would pull the device's copy
    // back over whatever is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, tripId]);

  // Other tabs, and this tab coming back.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bus = new BroadcastChannel(CHANNEL);
    channel.current = bus;
    bus.onmessage = (event) => {
      if (event.data?.tripId === tripId) void refreshFromDevice();
    };
    return () => {
      bus.close();
      channel.current = null;
    };
  }, [tripId, refreshFromDevice]);

  useEffect(() => {
    function wake() {
      void runSync();
    }
    function onVisible() {
      if (window.document.visibilityState === 'visible') void runSync();
    }
    window.addEventListener('online', wake);
    window.document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', wake);
      window.document.removeEventListener('visibilitychange', onVisible);
    };
  }, [runSync]);

  const update = useCallback(
    (next: NoteDocument) => {
      // On screen first: an edit must never wait for a disk, and if the disk
      // refuses, what was typed is still here to try again with.
      setDocumentState(next);

      void (async () => {
        if (!offlineAvailable()) {
          setStatus({ phase: 'local' });
          return;
        }
        try {
          await recordLocalEdit(deps(accountId, sendToServer), tripId, next);
          setStatus({ phase: 'local' });
          channel.current?.postMessage({ tripId });
        } catch {
          setStatus({
            phase: 'local-error',
            message: 'บันทึกลงเครื่องไม่สำเร็จ — ข้อความยังอยู่ในหน้านี้ ลองอีกครั้งได้',
          });
          return;
        }
        if (syncTimer.current) window.clearTimeout(syncTimer.current);
        syncTimer.current = window.setTimeout(() => void runSync(), 1200);
      })();
    },
    [accountId, tripId, runSync],
  );

  const resolveConflict = useCallback(
    async (keep: 'local' | 'remote') => {
      const held = await getConflict(accountId, tripId).catch(() => undefined);
      if (!held) return;

      const chosen = keep === 'local' ? held.local : held.remote;
      setDocumentState(chosen);
      await putNotes(accountId, {
        tripId,
        base: held.remote,
        baseUpdatedAt: held.remoteUpdatedAt,
        document: chosen,
        updatedAt: Date.now(),
      });
      await clearConflict(accountId, tripId);
      setConflict(null);

      if (keep === 'local') {
        // A person has now seen both and chosen; this one goes up as it is.
        await putPending(accountId, {
          tripId,
          document: chosen,
          baseUpdatedAt: held.remoteUpdatedAt,
          queuedAt: Date.now(),
          attempts: 0,
          lastError: null,
        });
        void runSync();
      } else {
        await clearPending(accountId, tripId);
        setStatus({ phase: 'synced' });
      }
      channel.current?.postMessage({ tripId });
    },
    [accountId, tripId, runSync],
  );

  return { document, status, conflict, update, resolveConflict, syncNow: () => void runSync() };
}
