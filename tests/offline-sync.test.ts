import { describe, expect, it } from 'vitest';
import { recordLocalEdit, syncPending, type SyncDeps } from '@/lib/offline/sync';
import type {
  OfflineNotes,
  PendingSave,
  SaveOutcome,
  StoredConflict,
} from '@/lib/offline/types';
import type { NoteBlock, NoteDocument } from '@/lib/notes/types';

function block(id: string, text: string, extra: Partial<NoteBlock> = {}): NoteBlock {
  return { id, kind: 'text', text, checked: false, dayId: null, ...extra };
}
const doc = (...blocks: NoteBlock[]): NoteDocument => ({ version: 1, blocks });

const BASE = doc(block('a', 'หนึ่ง'), block('b', 'สอง'));

/** A device: a disk that remembers, and a server that answers however we say. */
function device(options: {
  notes?: Record<string, OfflineNotes>;
  queue?: PendingSave[];
  answers: SaveOutcome[] | ((pending: PendingSave, call: number) => SaveOutcome);
}) {
  const notes = new Map(Object.entries(options.notes ?? {}));
  const queue = new Map((options.queue ?? []).map((entry) => [entry.tripId, entry]));
  const conflicts = new Map<string, StoredConflict>();
  const sent: PendingSave[] = [];
  let call = 0;

  const deps: SyncDeps = {
    listPending: async () => [...queue.values()],
    getNotes: async (tripId) => notes.get(tripId),
    putNotes: async (value) => void notes.set(value.tripId, value),
    putPending: async (value) => void queue.set(value.tripId, value),
    clearPending: async (tripId) => void queue.delete(tripId),
    putConflict: async (value) => void conflicts.set(value.tripId, value),
    send: async (pending) => {
      sent.push(structuredClone(pending));
      const answer =
        typeof options.answers === 'function'
          ? options.answers(pending, call)
          : (options.answers[call] ?? options.answers[options.answers.length - 1]);
      call += 1;
      return answer;
    },
    now: () => 1_000,
  };

  return { deps, notes, queue, conflicts, sent };
}

const pending = (tripId: string, document: NoteDocument, baseUpdatedAt: string | null = 'v1'): PendingSave => ({
  tripId,
  document,
  baseUpdatedAt,
  queuedAt: 0,
  attempts: 0,
  lastError: null,
});

describe('a queued edit that the server accepts', () => {
  it('leaves the queue only once the server has confirmed it', async () => {
    const local = doc(block('a', 'หนึ่งแก้แล้ว'), block('b', 'สอง'));
    const { deps, queue, notes } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v1', document: local, updatedAt: 0 } },
      queue: [pending('t1', local)],
      answers: [{ kind: 'saved', updatedAt: 'v2' }],
    });

    const report = await syncPending(deps);
    expect(report.saved).toEqual(['t1']);
    expect(queue.size).toBe(0);
    expect(notes.get('t1')!.base).toEqual(local);
    expect(notes.get('t1')!.baseUpdatedAt).toBe('v2');
  });

  it('keeps what was typed while the save was in flight', async () => {
    const sentDoc = doc(block('a', 'ตอนส่ง'));
    const typedSince = doc(block('a', 'พิมพ์ต่อระหว่างส่ง'));
    const { deps, notes } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v1', document: typedSince, updatedAt: 0 } },
      queue: [pending('t1', sentDoc)],
      answers: [{ kind: 'saved', updatedAt: 'v2' }],
    });

    await syncPending(deps);
    expect(notes.get('t1')!.document).toEqual(typedSince);
    expect(notes.get('t1')!.base).toEqual(sentDoc);
  });
});

describe('a queue that cannot go anywhere yet', () => {
  it('holds everything when there is no network', async () => {
    const { deps, queue } = device({ queue: [pending('t1', BASE)], answers: [{ kind: 'offline' }] });
    const report = await syncPending(deps);

    expect(report.reason).toBe('offline');
    expect(report.saved).toEqual([]);
    expect(queue.size).toBe(1);
  });

  it('holds the work when the session has expired, for the same account to send later', async () => {
    const { deps, queue } = device({
      queue: [pending('t1', BASE)],
      answers: [{ kind: 'unauthorized' }],
    });
    const report = await syncPending(deps);

    expect(report.reason).toBe('unauthorized');
    expect(queue.get('t1')!.document).toEqual(BASE);
  });

  it('stops after the first dead end rather than hammering', async () => {
    const { deps, sent } = device({
      queue: [pending('t1', BASE), pending('t2', BASE)],
      answers: [{ kind: 'offline' }],
    });
    await syncPending(deps);
    expect(sent).toHaveLength(1);
  });

  it('holds quietly when the server has nowhere to put it', async () => {
    const { deps, queue } = device({
      queue: [pending('t1', BASE)],
      answers: [{ kind: 'storage-missing', message: 'ยังไม่มีตาราง' }],
    });
    const report = await syncPending(deps);

    expect(report.reason).toBe('storage-missing');
    expect(queue.size).toBe(1);
  });

  it('remembers why a save failed, and keeps it queued', async () => {
    const { deps, queue } = device({
      queue: [pending('t1', BASE)],
      answers: [{ kind: 'failed', message: 'เซิร์ฟเวอร์ปฏิเสธ' }],
    });
    await syncPending(deps);

    expect(queue.get('t1')!.attempts).toBe(1);
    expect(queue.get('t1')!.lastError).toBe('เซิร์ฟเวอร์ปฏิเสธ');
  });
});

describe('retrying', () => {
  it('sends the same document again rather than a second entry', async () => {
    const local = doc(block('a', 'หนึ่งแก้แล้ว'));
    const { deps, queue, sent } = device({
      queue: [pending('t1', local)],
      answers: [{ kind: 'offline' }],
    });

    await syncPending(deps);
    await syncPending(deps);

    expect(queue.size).toBe(1);
    expect(sent).toHaveLength(2);
    expect(sent[0].document).toEqual(sent[1].document);
  });
});

describe('the server moved while we were away', () => {
  it('merges changes that do not collide and sends the result', async () => {
    const local = doc(block('a', 'หนึ่งแก้ที่เครื่อง'), block('b', 'สอง'));
    const remote = doc(block('a', 'หนึ่ง'), block('b', 'สองแก้ที่อื่น'));

    const { deps, sent, queue, conflicts } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v1', document: local, updatedAt: 0 } },
      queue: [pending('t1', local)],
      answers: [
        { kind: 'stale', remote, remoteUpdatedAt: 'v2' },
        { kind: 'saved', updatedAt: 'v3' },
      ],
    });

    const report = await syncPending(deps);
    expect(report.saved).toEqual(['t1']);
    expect(conflicts.size).toBe(0);
    expect(queue.size).toBe(0);
    expect(sent[1].document.blocks.map((entry) => entry.text)).toEqual([
      'หนึ่งแก้ที่เครื่อง',
      'สองแก้ที่อื่น',
    ]);
    // The retry goes up against the version it merged with, not the stale one.
    expect(sent[1].baseUpdatedAt).toBe('v2');
  });

  it('keeps both versions when the same line was changed on both sides', async () => {
    const local = doc(block('a', 'เครื่องนี้'), block('b', 'สอง'));
    const remote = doc(block('a', 'อีกเครื่อง'), block('b', 'สอง'));

    const { deps, conflicts, queue } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v1', document: local, updatedAt: 0 } },
      queue: [pending('t1', local)],
      answers: [{ kind: 'stale', remote, remoteUpdatedAt: 'v2' }],
    });

    const report = await syncPending(deps);
    expect(report.conflicted).toEqual(['t1']);

    const kept = conflicts.get('t1')!;
    expect(kept.local.blocks[0].text).toBe('เครื่องนี้');
    expect(kept.remote.blocks[0].text).toBe('อีกเครื่อง');
    expect(kept.blockIds).toEqual(['a']);
    // It is a question for a person now, so it is no longer an errand.
    expect(queue.size).toBe(0);
  });

  it('never overwrites the server without saying so', async () => {
    const local = doc(block('a', 'เครื่องนี้'));
    const remote = doc(block('a', 'อีกเครื่อง'));
    const { deps, sent } = device({
      notes: { t1: { tripId: 't1', base: doc(block('a', 'เดิม')), baseUpdatedAt: 'v1', document: local, updatedAt: 0 } },
      queue: [pending('t1', local)],
      answers: [{ kind: 'stale', remote, remoteUpdatedAt: 'v2' }],
    });

    await syncPending(deps);
    // One attempt, refused, and no second attempt forcing it through.
    expect(sent).toHaveLength(1);
  });

  it('gives up rather than looping when the server keeps moving', async () => {
    let version = 1;
    const { deps, sent } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v1', document: BASE, updatedAt: 0 } },
      queue: [pending('t1', doc(block('a', 'หนึ่ง'), block('b', 'สอง'), block('z', 'ใหม่')))],
      answers: () => {
        version += 1;
        // A different new line every time, so every merge succeeds and the
        // only thing stopping the round trip is the bound on it.
        return {
          kind: 'stale',
          remote: doc(block('a', 'หนึ่ง'), block('b', 'สอง'), block(`y${version}`, `อีกเครื่อง ${version}`)),
          remoteUpdatedAt: `v${version}`,
        };
      },
    });

    const report = await syncPending(deps);
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(report.saved).toEqual([]);
    expect(report.held).toEqual(['t1']);
  });
});

describe('writing an edit down before sending it', () => {
  it('stores the document and queues it in one go', async () => {
    const { deps, notes, queue } = device({ answers: [] });
    const edited = doc(block('a', 'แก้ออฟไลน์'));

    await recordLocalEdit(deps, 't1', edited, () => 42);

    expect(notes.get('t1')!.document).toEqual(edited);
    expect(queue.get('t1')!.document).toEqual(edited);
    expect(queue.get('t1')!.queuedAt).toBe(42);
  });

  it('keeps the ancestor the next merge will need', async () => {
    const { deps, notes, queue } = device({
      notes: { t1: { tripId: 't1', base: BASE, baseUpdatedAt: 'v7', document: BASE, updatedAt: 0 } },
      answers: [],
    });

    await recordLocalEdit(deps, 't1', doc(block('a', 'แก้แล้ว')));

    expect(notes.get('t1')!.base).toEqual(BASE);
    expect(queue.get('t1')!.baseUpdatedAt).toBe('v7');
  });

  it('replaces the queued edit instead of adding another', async () => {
    const { deps, queue } = device({ answers: [] });
    await recordLocalEdit(deps, 't1', doc(block('a', 'หนึ่ง')));
    await recordLocalEdit(deps, 't1', doc(block('a', 'สอง')));
    await recordLocalEdit(deps, 't1', doc(block('a', 'สาม')));

    expect(queue.size).toBe(1);
    expect(queue.get('t1')!.document.blocks[0].text).toBe('สาม');
  });
});
