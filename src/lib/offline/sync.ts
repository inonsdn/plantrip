/**
 * Getting what is on the device up to the server.
 *
 * Everything this needs is passed in, so the rules below can be tested against
 * a fake server and a fake disk rather than only in a browser with a network.
 *
 * Three promises hold the whole thing together:
 *
 *   - nothing leaves the queue until the server has confirmed it, so closing
 *     the tab, losing the network or signing out all lose nothing;
 *   - sending the same entry twice writes the same document twice, which is
 *     the same as writing it once, so a retry can never duplicate anything;
 *   - a document the server changed underneath us is merged where that is
 *     possible and kept — both versions, untouched — where it is not.
 */

import { mergeDocuments } from '@/lib/notes/merge';
import type { OfflineNotes, PendingSave, SaveOutcome, StoredConflict } from './types';

export interface SyncDeps {
  listPending: () => Promise<PendingSave[]>;
  getNotes: (tripId: string) => Promise<OfflineNotes | undefined>;
  putNotes: (notes: OfflineNotes) => Promise<void>;
  putPending: (pending: PendingSave) => Promise<void>;
  clearPending: (tripId: string) => Promise<void>;
  putConflict: (conflict: StoredConflict) => Promise<void>;
  send: (pending: PendingSave) => Promise<SaveOutcome>;
  now?: () => number;
}

export interface SyncReport {
  saved: string[];
  conflicted: string[];
  /** Still queued, and why the run stopped trying. */
  held: string[];
  reason: 'offline' | 'unauthorized' | 'storage-missing' | 'failed' | null;
}

/** A merge that succeeds is sent straight back; this bounds that round trip. */
const MAX_ROUNDS = 3;

export async function syncPending(deps: SyncDeps): Promise<SyncReport> {
  const now = deps.now ?? Date.now;
  const report: SyncReport = { saved: [], conflicted: [], held: [], reason: null };

  for (const entry of await deps.listPending()) {
    let pending = entry;
    let settled = false;

    for (let round = 0; round < MAX_ROUNDS && !settled; round += 1) {
      const outcome = await deps.send(pending);

      switch (outcome.kind) {
        case 'saved': {
          const notes = await deps.getNotes(pending.tripId);
          await deps.putNotes({
            tripId: pending.tripId,
            base: pending.document,
            baseUpdatedAt: outcome.updatedAt,
            // Anything typed while this was in flight stays on screen; only
            // the agreed-upon ancestor moves forward.
            document: notes?.document ?? pending.document,
            updatedAt: now(),
          });
          await deps.clearPending(pending.tripId);
          report.saved.push(pending.tripId);
          settled = true;
          break;
        }

        case 'offline':
        case 'unauthorized': {
          // The work stays exactly where it is; nothing else will fare better
          // this run, so stop rather than hammering a network that is gone or
          // a session that has ended.
          report.held.push(pending.tripId);
          report.reason = outcome.kind;
          return report;
        }

        case 'storage-missing': {
          report.held.push(pending.tripId);
          report.reason = 'storage-missing';
          settled = true;
          break;
        }

        case 'stale': {
          const notes = await deps.getNotes(pending.tripId);
          const merged = mergeDocuments(notes?.base ?? null, pending.document, outcome.remote);

          if (merged.kind === 'conflict') {
            await deps.putConflict({
              tripId: pending.tripId,
              local: merged.local,
              remote: merged.remote,
              remoteUpdatedAt: outcome.remoteUpdatedAt,
              blockIds: merged.blockIds,
              detectedAt: now(),
            });
            // Out of the queue: it is a question now, not an errand. The work
            // is in the conflict record, not lost.
            await deps.clearPending(pending.tripId);
            report.conflicted.push(pending.tripId);
            settled = true;
            break;
          }

          pending = {
            ...pending,
            document: merged.document,
            baseUpdatedAt: outcome.remoteUpdatedAt,
            attempts: pending.attempts + 1,
          };
          await deps.putPending(pending);
          await deps.putNotes({
            tripId: pending.tripId,
            base: notes?.base ?? null,
            baseUpdatedAt: notes?.baseUpdatedAt ?? null,
            document: merged.document,
            updatedAt: now(),
          });
          break;
        }

        case 'failed': {
          pending = {
            ...pending,
            attempts: pending.attempts + 1,
            lastError: outcome.message,
          };
          await deps.putPending(pending);
          report.held.push(pending.tripId);
          report.reason = report.reason ?? 'failed';
          settled = true;
          break;
        }
      }
    }

    if (!settled && !report.held.includes(pending.tripId)) {
      report.held.push(pending.tripId);
      report.reason = report.reason ?? 'failed';
    }
  }

  return report;
}

/**
 * Writing an edit down before trying to send it.
 *
 * The local copy and the queue entry move together: a device that is shut
 * between the two would otherwise either show an edit it will never send, or
 * send one it no longer shows.
 */
export async function recordLocalEdit(
  deps: Pick<SyncDeps, 'getNotes' | 'putNotes' | 'putPending'>,
  tripId: string,
  document: OfflineNotes['document'],
  now: () => number = Date.now,
): Promise<void> {
  const existing = await deps.getNotes(tripId);
  await deps.putNotes({
    tripId,
    base: existing?.base ?? null,
    baseUpdatedAt: existing?.baseUpdatedAt ?? null,
    document,
    updatedAt: now(),
  });
  await deps.putPending({
    tripId,
    document,
    baseUpdatedAt: existing?.baseUpdatedAt ?? null,
    queuedAt: now(),
    attempts: 0,
    lastError: null,
  });
}
