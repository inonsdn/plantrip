/**
 * Reading and writing the stored document.
 *
 * What comes back from the database is JSON somebody else's version of this
 * app may have written, so nothing is trusted: every block is checked and
 * anything unrecognisable is dropped rather than rendered. A document that
 * cannot be read at all comes back empty instead of throwing, because losing
 * the notes tab is worse than losing a malformed block.
 */

import { createBlock, emptyDocument } from './document';
import type { NoteBlock, NoteDocument, NoteBlockKind } from './types';

/** Generous, but bounded: this is one trip's notes, not a filesystem. */
export const MAX_BLOCKS = 2000;
export const MAX_BLOCK_LENGTH = 4000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBlock(value: unknown): NoteBlock | null {
  if (!isRecord(value)) return null;
  if (typeof value.text !== 'string') return null;

  const kind: NoteBlockKind = value.kind === 'checklist' ? 'checklist' : 'text';
  const id = typeof value.id === 'string' && value.id !== '' ? value.id : createBlock().id;
  const dayId = typeof value.dayId === 'string' && value.dayId !== '' ? value.dayId : null;

  return {
    id,
    kind,
    text: value.text.slice(0, MAX_BLOCK_LENGTH),
    checked: kind === 'checklist' && value.checked === true,
    dayId,
  };
}

export function parseDocument(value: unknown): NoteDocument {
  if (!isRecord(value) || !Array.isArray(value.blocks)) return emptyDocument();

  const blocks = value.blocks
    .slice(0, MAX_BLOCKS)
    .map(readBlock)
    .filter((block): block is NoteBlock => block !== null);

  if (blocks.length === 0) return emptyDocument();

  // Two blocks sharing an id would make a tick land on whichever the renderer
  // reached first. Re-key the duplicate rather than drop its words.
  const seen = new Set<string>();
  const unique = blocks.map((block) => {
    if (!seen.has(block.id)) {
      seen.add(block.id);
      return block;
    }
    return { ...block, id: createBlock().id };
  });

  return { version: 1, blocks: unique };
}

/** The value to store. Plain JSON: no dates, no undefined, no class instances. */
export function serializeDocument(document: NoteDocument): NoteDocument {
  return {
    version: 1,
    blocks: document.blocks.slice(0, MAX_BLOCKS).map((block) => ({
      id: block.id,
      kind: block.kind,
      text: block.text.slice(0, MAX_BLOCK_LENGTH),
      checked: block.kind === 'checklist' && block.checked,
      dayId: block.dayId,
    })),
  };
}

/** Whether two documents would store the same thing. */
export function sameDocument(left: NoteDocument, right: NoteDocument): boolean {
  return JSON.stringify(serializeDocument(left)) === JSON.stringify(serializeDocument(right));
}
