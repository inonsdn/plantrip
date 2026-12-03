import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearConflict,
  clearPending,
  databaseName,
  forgetAccount,
  getConflict,
  getNotes,
  getPending,
  getTrip,
  listPending,
  listTrips,
  putConflict,
  putNotes,
  putPending,
  putTrip,
} from '@/lib/offline/db';
import { recordLocalEdit, syncPending, type SyncDeps } from '@/lib/offline/sync';
import type { NoteBlock, NoteDocument } from '@/lib/notes/types';
import type { OfflineTrip, SaveOutcome } from '@/lib/offline/types';

/**
 * The storage layer, against a real IndexedDB.
 *
 * Everything here is about one promise: what was written stays written after
 * the page that wrote it is gone. A fake disk cannot test that, and the whole
 * feature is worthless if it is not true.
 */

const ALICE = 'account-alice';
const BOB = 'account-bob';
const TRIP = 'trip-1';

const block = (id: string, text: string, extra: Partial<NoteBlock> = {}): NoteBlock => ({
  id,
  kind: 'text',
  text,
  checked: false,
  dayId: null,
  ...extra,
});
const doc = (...blocks: NoteBlock[]): NoteDocument => ({ version: 1, blocks });

const trip = (tripId: string, name: string): OfflineTrip => ({
  tripId,
  name,
  destination: 'Sapporo',
  startDate: '2026-12-04',
  endDate: '2026-12-12',
  days: [{ id: 'd1', localDate: '2026-12-04', index: 1 }],
  canEdit: true,
  cachedAt: 1,
});

beforeEach(async () => {
  await forgetAccount(ALICE);
  await forgetAccount(BOB);
});

afterEach(async () => {
  await forgetAccount(ALICE);
  await forgetAccount(BOB);
});

describe('what the device keeps', () => {
  it('gives back a trip exactly as it was written', async () => {
    await putTrip(ALICE, trip(TRIP, 'Hokkaido'));
    const read = await getTrip(ALICE, TRIP);

    expect(read?.name).toBe('Hokkaido');
    expect(read?.days).toEqual([{ id: 'd1', localDate: '2026-12-04', index: 1 }]);
  });

  it('keeps Thai text through a round trip', async () => {
    const value = 'เตรียมพาสปอร์ต 🛂 ก๋วยเตี๋ยวเรือ';
    await putNotes(ALICE, {
      tripId: TRIP,
      base: null,
      baseUpdatedAt: null,
      document: doc(block('a', value)),
      updatedAt: 1,
    });
    expect((await getNotes(ALICE, TRIP))?.document.blocks[0].text).toBe(value);
  });

  it('survives every connection to the database being closed', async () => {
    await putNotes(ALICE, {
      tripId: TRIP,
      base: null,
      baseUpdatedAt: null,
      document: doc(block('a', 'เขียนไว้ตอนออฟไลน์')),
      updatedAt: 1,
    });

    // Each call opens and closes its own connection, which is the same thing
    // the next page load does: nothing is being held in memory between them.
    const read = await getNotes(ALICE, TRIP);
    expect(read?.document.blocks[0].text).toBe('เขียนไว้ตอนออฟไลน์');
  });

  it('keeps a tick as a tick, not as a truthy value', async () => {
    await putNotes(ALICE, {
      tripId: TRIP,
      base: null,
      baseUpdatedAt: null,
      document: doc(block('a', 'ซื้อประกัน', { kind: 'checklist', checked: true })),
      updatedAt: 1,
    });
    const read = await getNotes(ALICE, TRIP);
    expect(read?.document.blocks[0].checked).toBe(true);
    expect(read?.document.blocks[0].kind).toBe('checklist');
  });

  it('has nothing to say about a trip it was never given', async () => {
    expect(await getTrip(ALICE, 'never-downloaded')).toBeUndefined();
    expect(await getNotes(ALICE, 'never-downloaded')).toBeUndefined();
  });
});

describe('one account cannot see another', () => {
  it('keeps each account in its own database', () => {
    expect(databaseName(ALICE)).not.toBe(databaseName(BOB));
  });

  it('does not hand Bob what Alice downloaded', async () => {
    await putTrip(ALICE, trip(TRIP, 'ทริปของ Alice'));
    await putNotes(ALICE, {
      tripId: TRIP,
      base: null,
      baseUpdatedAt: null,
      document: doc(block('a', 'ความลับของ Alice')),
      updatedAt: 1,
    });

    expect(await getTrip(BOB, TRIP)).toBeUndefined();
    expect(await getNotes(BOB, TRIP)).toBeUndefined();
    expect(await listTrips(BOB)).toEqual([]);
  });

  it('leaves Alice alone when Bob signs out', async () => {
    await putTrip(ALICE, trip(TRIP, 'ทริปของ Alice'));
    await putTrip(BOB, trip('trip-2', 'ทริปของ Bob'));

    await forgetAccount(BOB);

    expect((await getTrip(ALICE, TRIP))?.name).toBe('ทริปของ Alice');
    expect(await getTrip(BOB, 'trip-2')).toBeUndefined();
  });

  it('takes everything with it when an account is forgotten', async () => {
    await putTrip(ALICE, trip(TRIP, 'Hokkaido'));
    await putPending(ALICE, {
      tripId: TRIP,
      document: doc(block('a', 'ก')),
      baseUpdatedAt: null,
      queuedAt: 1,
      attempts: 0,
      lastError: null,
    });

    await forgetAccount(ALICE);

    expect(await listTrips(ALICE)).toEqual([]);
    expect(await listPending(ALICE)).toEqual([]);
  });
});

describe('the queue', () => {
  it('outlives the page that queued the edit', async () => {
    await recordLocalEdit(
      {
        getNotes: (tripId) => getNotes(ALICE, tripId),
        putNotes: (notes) => putNotes(ALICE, notes),
        putPending: (pending) => putPending(ALICE, pending),
      },
      TRIP,
      doc(block('a', 'แก้บนเครื่องบิน')),
    );

    const queued = await getPending(ALICE, TRIP);
    expect(queued?.document.blocks[0].text).toBe('แก้บนเครื่องบิน');
    expect((await getNotes(ALICE, TRIP))?.document.blocks[0].text).toBe('แก้บนเครื่องบิน');
  });

  it('holds one entry per trip however many times it is edited', async () => {
    const deps = {
      getNotes: (tripId: string) => getNotes(ALICE, tripId),
      putNotes: (notes: Parameters<typeof putNotes>[1]) => putNotes(ALICE, notes),
      putPending: (pending: Parameters<typeof putPending>[1]) => putPending(ALICE, pending),
    };
    for (const text of ['หนึ่ง', 'สอง', 'สาม']) {
      await recordLocalEdit(deps, TRIP, doc(block('a', text)));
    }

    const all = await listPending(ALICE);
    expect(all).toHaveLength(1);
    expect(all[0].document.blocks[0].text).toBe('สาม');
  });

  it('is emptied only when something clears it', async () => {
    await putPending(ALICE, {
      tripId: TRIP,
      document: doc(block('a', 'ก')),
      baseUpdatedAt: null,
      queuedAt: 1,
      attempts: 0,
      lastError: null,
    });
    expect(await listPending(ALICE)).toHaveLength(1);
    await clearPending(ALICE, TRIP);
    expect(await listPending(ALICE)).toHaveLength(0);
  });
});

describe('a round trip through real storage', () => {
  function deps(send: SyncDeps['send']): SyncDeps {
    return {
      listPending: () => listPending(ALICE),
      getNotes: (tripId) => getNotes(ALICE, tripId),
      putNotes: (notes) => putNotes(ALICE, notes),
      putPending: (pending) => putPending(ALICE, pending),
      clearPending: (tripId) => clearPending(ALICE, tripId),
      putConflict: (conflict) => putConflict(ALICE, conflict),
      send,
    };
  }

  it('edits offline, then sends once the server answers', async () => {
    const edited = doc(block('a', 'แก้ตอนไม่มีเน็ต'));
    await recordLocalEdit(deps(async () => ({ kind: 'offline' })), TRIP, edited);

    // Still no network: the work stays put.
    await syncPending(deps(async () => ({ kind: 'offline' })));
    expect(await getPending(ALICE, TRIP)).toBeDefined();

    const report = await syncPending(deps(async () => ({ kind: 'saved', updatedAt: 'v9' })));
    expect(report.saved).toEqual([TRIP]);
    expect(await getPending(ALICE, TRIP)).toBeUndefined();
    expect((await getNotes(ALICE, TRIP))?.baseUpdatedAt).toBe('v9');
  });

  it('writes a conflict down where a person can be asked about it', async () => {
    await putNotes(ALICE, {
      tripId: TRIP,
      base: doc(block('a', 'เดิม')),
      baseUpdatedAt: 'v1',
      document: doc(block('a', 'เครื่องนี้')),
      updatedAt: 1,
    });
    await putPending(ALICE, {
      tripId: TRIP,
      document: doc(block('a', 'เครื่องนี้')),
      baseUpdatedAt: 'v1',
      queuedAt: 1,
      attempts: 0,
      lastError: null,
    });

    const stale: SaveOutcome = {
      kind: 'stale',
      remote: doc(block('a', 'อีกเครื่อง')),
      remoteUpdatedAt: 'v2',
    };
    await syncPending(deps(async () => stale));

    const held = await getConflict(ALICE, TRIP);
    expect(held?.local.blocks[0].text).toBe('เครื่องนี้');
    expect(held?.remote.blocks[0].text).toBe('อีกเครื่อง');

    await clearConflict(ALICE, TRIP);
    expect(await getConflict(ALICE, TRIP)).toBeUndefined();
  });
});
