/**
 * What a trip looks like on the device.
 *
 * Kept separate from the database wrapper so the sync rules can be reasoned
 * about — and tested — without opening anything.
 */

import type { NoteDocument } from '@/lib/notes/types';

export interface OfflineDay {
  id: string;
  localDate: string;
  index: number;
}

export interface OfflineTrip {
  tripId: string;
  name: string;
  destination: string;
  startDate: string | null;
  endDate: string | null;
  days: OfflineDay[];
  /** Whether this account may write to the trip, as the server said at download. */
  canEdit: boolean;
  cachedAt: number;
}

export interface OfflineNotes {
  tripId: string;
  /** What the server last confirmed. The common ancestor a merge needs. */
  base: NoteDocument | null;
  /** The server's `updated_at` for `base`, used to detect a newer server copy. */
  baseUpdatedAt: string | null;
  /** What this device currently shows, including edits not yet sent. */
  document: NoteDocument;
  updatedAt: number;
}

/**
 * One pending save per trip.
 *
 * Notes are saved whole, so a newer edit replaces an older one rather than
 * queueing behind it. That is what makes a retry safe: sending the same entry
 * twice writes the same document twice and cannot produce a second anything.
 */
export interface PendingSave {
  tripId: string;
  document: NoteDocument;
  /** The server version this edit was made against. */
  baseUpdatedAt: string | null;
  queuedAt: number;
  attempts: number;
  lastError: string | null;
}

/** Both versions of a document that could not be reconciled, kept for a person. */
export interface StoredConflict {
  tripId: string;
  local: NoteDocument;
  remote: NoteDocument;
  remoteUpdatedAt: string | null;
  blockIds: string[];
  detectedAt: number;
}

/** What a save attempt came back with. */
export type SaveOutcome =
  | { kind: 'saved'; updatedAt: string }
  /** No network. Keep the queue exactly as it is and try again later. */
  | { kind: 'offline' }
  /** Signed out. Keep the work; it goes up when the same account returns. */
  | { kind: 'unauthorized' }
  /** The server has nowhere to put it yet. Keep the queue, do not alarm anyone. */
  | { kind: 'storage-missing'; message: string }
  /** Someone else wrote first; `remote` is what they wrote. */
  | { kind: 'stale'; remote: NoteDocument; remoteUpdatedAt: string | null }
  | { kind: 'failed'; message: string };
