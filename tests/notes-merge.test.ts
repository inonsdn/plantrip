import { describe, expect, it } from 'vitest';
import { mergeDocuments } from '@/lib/notes/merge';
import type { NoteBlock, NoteDocument } from '@/lib/notes/types';

function block(id: string, text: string, extra: Partial<NoteBlock> = {}): NoteBlock {
  return { id, kind: 'text', text, checked: false, dayId: null, ...extra };
}

const doc = (...blocks: NoteBlock[]): NoteDocument => ({ version: 1, blocks });
const texts = (document: NoteDocument) => document.blocks.map((entry) => entry.text);
const ids = (document: NoteDocument) => document.blocks.map((entry) => entry.id);

const BASE = doc(block('a', 'หนึ่ง'), block('b', 'สอง'), block('c', 'สาม'));

describe('two devices that did not get in each other’s way', () => {
  it('takes both edits when they are on different lines', () => {
    const local = doc(block('a', 'หนึ่งแก้ที่เครื่อง'), block('b', 'สอง'), block('c', 'สาม'));
    const remote = doc(block('a', 'หนึ่ง'), block('b', 'สอง'), block('c', 'สามแก้ที่อื่น'));

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(texts(result.document)).toEqual(['หนึ่งแก้ที่เครื่อง', 'สอง', 'สามแก้ที่อื่น']);
  });

  it('keeps a line each side added', () => {
    const local = doc(...BASE.blocks, block('d', 'เพิ่มที่เครื่อง'));
    const remote = doc(...BASE.blocks, block('e', 'เพิ่มที่อื่น'));

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(ids(result.document).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps a tick from one side and an edit from the other', () => {
    const local = doc(block('a', 'หนึ่ง', { kind: 'checklist', checked: true }), ...BASE.blocks.slice(1));
    const remote = doc(BASE.blocks[0], block('b', 'สองแก้แล้ว'), BASE.blocks[2]);

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(result.document.blocks[0].checked).toBe(true);
    expect(result.document.blocks[1].text).toBe('สองแก้แล้ว');
  });

  it('honours a line deleted on one side and untouched on the other', () => {
    const local = doc(BASE.blocks[0], BASE.blocks[2]);
    const result = mergeDocuments(BASE, local, BASE);

    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(ids(result.document)).toEqual(['a', 'c']);
  });

  it('accepts a reordering from one side', () => {
    const local = doc(BASE.blocks[2], BASE.blocks[0], BASE.blocks[1]);
    const result = mergeDocuments(BASE, local, BASE);

    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(ids(result.document)).toEqual(['c', 'a', 'b']);
  });

  it('puts an added line next to the line it followed', () => {
    const local = doc(BASE.blocks[2], BASE.blocks[0], BASE.blocks[1]);
    const remote = doc(BASE.blocks[0], block('x', 'แทรก'), BASE.blocks[1], BASE.blocks[2]);

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(ids(result.document)).toEqual(['c', 'a', 'x', 'b']);
  });

  it('treats the same edit made twice as agreement, not a collision', () => {
    const edited = doc(block('a', 'เหมือนกัน'), BASE.blocks[1], BASE.blocks[2]);
    const result = mergeDocuments(BASE, edited, edited);
    expect(result.kind).toBe('merged');
  });

  it('says nothing happened when neither side moved', () => {
    const result = mergeDocuments(BASE, BASE, BASE);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(texts(result.document)).toEqual(['หนึ่ง', 'สอง', 'สาม']);
  });

  it('merges a day reference added on one side', () => {
    const local = doc(block('a', 'หนึ่ง', { dayId: 'd3' }), BASE.blocks[1], BASE.blocks[2]);
    const remote = doc(BASE.blocks[0], BASE.blocks[1], block('c', 'สามแก้'));

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(result.document.blocks[0].dayId).toBe('d3');
  });
});

describe('two devices that edited the same thing', () => {
  it('keeps both documents rather than picking one', () => {
    const local = doc(block('a', 'เครื่องนี้'), BASE.blocks[1], BASE.blocks[2]);
    const remote = doc(block('a', 'อีกเครื่อง'), BASE.blocks[1], BASE.blocks[2]);

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('conflict');
    if (result.kind !== 'conflict') return;
    expect(result.blockIds).toEqual(['a']);
    // Neither is lost, and neither has been altered on the way through.
    expect(texts(result.local)).toEqual(['เครื่องนี้', 'สอง', 'สาม']);
    expect(texts(result.remote)).toEqual(['อีกเครื่อง', 'สอง', 'สาม']);
  });

  it('counts a tick against an edit of the same line as a collision', () => {
    const local = doc(block('a', 'หนึ่ง', { kind: 'checklist', checked: true }), ...BASE.blocks.slice(1));
    const remote = doc(block('a', 'หนึ่งแก้แล้ว'), ...BASE.blocks.slice(1));

    expect(mergeDocuments(BASE, local, remote).kind).toBe('conflict');
  });

  it('counts a deletion against an edit as a collision', () => {
    const local = doc(BASE.blocks[0], BASE.blocks[2]);
    const remote = doc(BASE.blocks[0], block('b', 'สองแก้แล้ว'), BASE.blocks[2]);

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('conflict');
    if (result.kind !== 'conflict') return;
    expect(result.blockIds).toEqual(['b']);
  });

  it('counts two different reorderings as a collision', () => {
    const local = doc(BASE.blocks[2], BASE.blocks[1], BASE.blocks[0]);
    const remote = doc(BASE.blocks[1], BASE.blocks[0], BASE.blocks[2]);

    expect(mergeDocuments(BASE, local, remote).kind).toBe('conflict');
  });

  it('accepts the same reordering done on both sides', () => {
    const moved = doc(BASE.blocks[2], BASE.blocks[0], BASE.blocks[1]);
    expect(mergeDocuments(BASE, moved, moved).kind).toBe('merged');
  });

  it('names every line that collided, not just the first', () => {
    const local = doc(block('a', 'ก1'), block('b', 'ข1'), BASE.blocks[2]);
    const remote = doc(block('a', 'ก2'), block('b', 'ข2'), BASE.blocks[2]);

    const result = mergeDocuments(BASE, local, remote);
    expect(result.kind).toBe('conflict');
    if (result.kind !== 'conflict') return;
    expect(result.blockIds.sort()).toEqual(['a', 'b']);
  });
});

describe('with no common ancestor to reason from', () => {
  it('refuses to guess, and keeps both', () => {
    const local = doc(block('a', 'เครื่องนี้'));
    const remote = doc(block('b', 'อีกเครื่อง'));

    const result = mergeDocuments(null, local, remote);
    expect(result.kind).toBe('conflict');
  });

  it('still sees two identical documents as agreement', () => {
    const same = doc(block('a', 'เหมือนกัน'));
    expect(mergeDocuments(null, same, same).kind).toBe('merged');
  });
});

describe('what a merge never does', () => {
  it('never drops a line that only one side has', () => {
    const local = doc(...BASE.blocks, block('d', 'ของเครื่องนี้'));
    const remote = doc(BASE.blocks[0], BASE.blocks[1], BASE.blocks[2], block('e', 'ของอีกเครื่อง'));

    const result = mergeDocuments(BASE, local, remote);
    if (result.kind !== 'merged') throw new Error('expected a merge');
    expect(texts(result.document)).toContain('ของเครื่องนี้');
    expect(texts(result.document)).toContain('ของอีกเครื่อง');
  });

  it('never lists the same line twice', () => {
    const local = doc(block('a', 'หนึ่งแก้'), BASE.blocks[1], BASE.blocks[2], block('d', 'ใหม่'));
    const remote = doc(BASE.blocks[2], BASE.blocks[0], BASE.blocks[1]);

    const result = mergeDocuments(BASE, local, remote);
    if (result.kind !== 'merged') throw new Error('expected a merge');
    expect(new Set(ids(result.document)).size).toBe(ids(result.document).length);
  });
});
