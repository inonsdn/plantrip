/**
 * Where one day's notes start and stop.
 *
 * The rules, in the order they are applied to each block:
 *
 *   1. A block carrying a confirmed `dayId` opens that day's group, from that
 *      block onwards. Text above it is never pulled back in.
 *   2. Any block after it belongs to the same day — pressing Enter once is a
 *      new line, not a new subject.
 *   3. One blank line ends the group. What follows belongs to no day until
 *      another mention opens one. A line of nothing but spaces is blank.
 *   4. A new mention before any blank line ends the open group and starts its
 *      own, so one run of text is never claimed by two days.
 *
 * Wrapping is not in that list, and cannot be: a block is a line regardless of
 * how many rows of screen it takes, so narrowing a phone never re-scopes a
 * note.
 *
 * The same day may open as many groups as it likes, in as many places.
 */

import { uuid } from '@/lib/uuid';
import type { NoteBlock, NoteDocument, NoteGroup } from './types';

export function emptyDocument(): NoteDocument {
  return { version: 1, blocks: [createBlock()] };
}

export function createBlock(partial: Partial<Omit<NoteBlock, 'id'>> = {}): NoteBlock {
  return {
    id: uuid(),
    kind: partial.kind ?? 'text',
    text: partial.text ?? '',
    checked: partial.checked ?? false,
    dayId: partial.dayId ?? null,
  };
}

/**
 * Whether this block is the blank line that closes a group.
 *
 * A checklist item is never blank even with no text yet: it is a visible ☐
 * somebody has just added, and typing its text should not have to re-open the
 * day it sits under.
 */
export function isBlankBlock(block: NoteBlock): boolean {
  return block.kind === 'text' && block.dayId === null && block.text.trim() === '';
}

/**
 * Which day each block belongs to, by block id. Null means the trip rather
 * than a day.
 */
export function dayScopes(document: NoteDocument): Map<string, string | null> {
  const scopes = new Map<string, string | null>();
  let open: string | null = null;

  for (const block of document.blocks) {
    if (block.dayId !== null) {
      open = block.dayId;
      scopes.set(block.id, open);
      continue;
    }
    if (isBlankBlock(block)) {
      // The blank belongs to nothing; it is the full stop, not the sentence.
      open = null;
      scopes.set(block.id, null);
      continue;
    }
    scopes.set(block.id, open);
  }

  return scopes;
}

/**
 * The document as consecutive runs.
 *
 * A mention always starts a run, so two groups for the same day that sit next
 * to each other stay two groups rather than merging into one.
 */
export function groupDocument(document: NoteDocument): NoteGroup[] {
  const scopes = dayScopes(document);
  const groups: NoteGroup[] = [];
  let current: NoteGroup | null = null;

  for (const block of document.blocks) {
    const scope = scopes.get(block.id) ?? null;
    const opensGroup = block.dayId !== null;

    if (current === null || opensGroup || current.dayId !== scope) {
      current = { id: block.id, dayId: scope, blocks: [] };
      groups.push(current);
    }
    current.blocks.push(block);
  }

  return groups;
}

/**
 * Every group that belongs to one day, in the order it appears in the
 * document.
 *
 * Lines with no words are left out: a blank line is punctuation, and a
 * mention sitting alone on its line is a heading the panel draws from the
 * group's own day rather than from the block.
 */
export function notesForDay(document: NoteDocument, dayId: string): NoteGroup[] {
  const hasWords = (block: NoteBlock) => block.kind === 'checklist' || block.text.trim() !== '';
  return groupDocument(document)
    .filter((group) => group.dayId === dayId)
    .map((group) => ({ ...group, blocks: group.blocks.filter(hasWords) }))
    .filter((group) => group.blocks.length > 0);
}

/** The ids of the days this document refers to, each once. */
export function referencedDayIds(document: NoteDocument): string[] {
  const seen = new Set<string>();
  for (const block of document.blocks) {
    if (block.dayId !== null) seen.add(block.dayId);
  }
  return [...seen];
}

/** Whether anything at all has been written. */
export function isEmptyDocument(document: NoteDocument): boolean {
  return document.blocks.every((block) => isBlankBlock(block));
}

// ---------------------------------------------------------------------------
// edits
// ---------------------------------------------------------------------------

function replaceBlocks(document: NoteDocument, blocks: NoteBlock[]): NoteDocument {
  return { ...document, blocks };
}

export function indexOfBlock(document: NoteDocument, blockId: string): number {
  return document.blocks.findIndex((block) => block.id === blockId);
}

export function updateBlock(
  document: NoteDocument,
  blockId: string,
  change: Partial<Omit<NoteBlock, 'id'>>,
): NoteDocument {
  return replaceBlocks(
    document,
    document.blocks.map((block) => (block.id === blockId ? { ...block, ...change } : block)),
  );
}

/**
 * Splits a block at `offset`, keeping the mention and the checklist state with
 * the first half. The new block is a plain paragraph: pressing Enter after a
 * "@วันที่" line should continue the day, not start a second mention for it.
 */
export function splitBlock(
  document: NoteDocument,
  blockId: string,
  offset: number,
): { document: NoteDocument; newBlockId: string } {
  const index = indexOfBlock(document, blockId);
  if (index === -1) return { document, newBlockId: blockId };

  const block = document.blocks[index];
  const before = block.text.slice(0, offset);
  const after = block.text.slice(offset);
  // A checklist item that is split gives its tick to neither half's surprise:
  // the first keeps it, the second starts a fresh unticked item.
  const created = createBlock({ kind: block.kind, text: after, checked: false });

  const blocks = [...document.blocks];
  blocks[index] = { ...block, text: before };
  blocks.splice(index + 1, 0, created);

  return { document: replaceBlocks(document, blocks), newBlockId: created.id };
}

/**
 * Joins a block onto the one above it, which is what Backspace at the very
 * start of a line should do. Returns where the caret belongs afterwards.
 */
export function mergeWithPrevious(
  document: NoteDocument,
  blockId: string,
): { document: NoteDocument; focusBlockId: string; caret: number } | null {
  const index = indexOfBlock(document, blockId);
  if (index <= 0) return null;

  const previous = document.blocks[index - 1];
  const block = document.blocks[index];
  const blocks = [...document.blocks];
  blocks[index - 1] = { ...previous, text: previous.text + block.text };
  blocks.splice(index, 1);

  return {
    document: replaceBlocks(document, blocks),
    focusBlockId: previous.id,
    caret: previous.text.length,
  };
}

export function removeBlock(document: NoteDocument, blockId: string): NoteDocument {
  const blocks = document.blocks.filter((block) => block.id !== blockId);
  return replaceBlocks(document, blocks.length === 0 ? [createBlock()] : blocks);
}

export function insertBlockAfter(
  document: NoteDocument,
  blockId: string,
  partial: Partial<Omit<NoteBlock, 'id'>> = {},
): { document: NoteDocument; newBlockId: string } {
  const index = indexOfBlock(document, blockId);
  const created = createBlock(partial);
  const blocks = [...document.blocks];
  blocks.splice(index === -1 ? blocks.length : index + 1, 0, created);
  return { document: replaceBlocks(document, blocks), newBlockId: created.id };
}

/** Turns a line into a checklist item, or back into a paragraph. */
export function toggleChecklist(document: NoteDocument, blockId: string): NoteDocument {
  const block = document.blocks.find((candidate) => candidate.id === blockId);
  if (!block) return document;
  return updateBlock(document, blockId, {
    kind: block.kind === 'checklist' ? 'text' : 'checklist',
    checked: false,
  });
}

/**
 * Confirms a day mention that was being typed at `start`.
 *
 * Whatever was already on the line before the "@" stays where it is, as its
 * own line: the scoping rules say text above a mention is not that day's, and
 * the quickest way to honour that is to never let the two share a block. The
 * mention and everything after it move into a new block that opens the group.
 */
export function confirmMention(
  document: NoteDocument,
  blockId: string,
  /** Offset of the "@" that opened the menu. */
  start: number,
  /** Offset just past the text typed to filter the menu. */
  end: number,
  dayId: string,
): { document: NoteDocument; focusBlockId: string; caret: number } {
  const index = indexOfBlock(document, blockId);
  if (index === -1) return { document, focusBlockId: blockId, caret: 0 };

  const block = document.blocks[index];
  const before = block.text.slice(0, start);
  const after = block.text.slice(end);
  const blocks = [...document.blocks];

  // Nothing but the "@" on this line: the block becomes the mention itself.
  if (before.trim() === '' && block.dayId === null) {
    blocks[index] = { ...block, text: after, dayId };
    return { document: replaceBlocks(document, blocks), focusBlockId: block.id, caret: 0 };
  }

  // A mention part way down a line splits it, so the words in front of it
  // keep belonging to whatever they already belonged to.
  const created = createBlock({ kind: block.kind, text: after, dayId });
  blocks[index] = { ...block, text: before };
  blocks.splice(index + 1, 0, created);
  return { document: replaceBlocks(document, blocks), focusBlockId: created.id, caret: 0 };
}

/** Takes the day reference off a block, leaving its words alone. */
export function clearMention(document: NoteDocument, blockId: string): NoteDocument {
  return updateBlock(document, blockId, { dayId: null });
}

// ---------------------------------------------------------------------------
// pasting
// ---------------------------------------------------------------------------

const CHECKED = /^\s*(?:-\s*\[[xX]\]|☑|✓)\s*/;
const UNCHECKED = /^\s*(?:-\s*\[\s?\]|☐|\[\s?\])\s*/;

/**
 * Pasted text, one block per line.
 *
 * Checklist markers people paste from elsewhere are recognised so a list
 * arrives as a list. No day is ever inferred from pasted text: a mention has
 * to be chosen from the menu, because only the menu knows which trip day a
 * date means.
 */
export function blocksFromText(text: string): NoteBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.map((line) => {
    if (CHECKED.test(line)) {
      return createBlock({ kind: 'checklist', checked: true, text: line.replace(CHECKED, '') });
    }
    if (UNCHECKED.test(line)) {
      return createBlock({ kind: 'checklist', checked: false, text: line.replace(UNCHECKED, '') });
    }
    return createBlock({ text: line });
  });
}

/** Replaces a block with the blocks of a pasted run, keeping what surrounds it. */
export function insertBlocksAt(
  document: NoteDocument,
  blockId: string,
  offset: number,
  incoming: NoteBlock[],
): { document: NoteDocument; focusBlockId: string; caret: number } {
  const index = indexOfBlock(document, blockId);
  if (index === -1 || incoming.length === 0) {
    return { document, focusBlockId: blockId, caret: offset };
  }

  const block = document.blocks[index];
  const before = block.text.slice(0, offset);
  const after = block.text.slice(offset);
  const blocks = [...document.blocks];

  if (incoming.length === 1) {
    blocks[index] = { ...block, text: before + incoming[0].text + after };
    return {
      document: replaceBlocks(document, blocks),
      focusBlockId: block.id,
      caret: before.length + incoming[0].text.length,
    };
  }

  const [head, ...rest] = incoming;
  const last = rest[rest.length - 1];
  blocks[index] = { ...block, text: before + head.text };
  const tail = rest.map((entry, position) =>
    position === rest.length - 1 ? { ...entry, text: entry.text + after } : entry,
  );
  blocks.splice(index + 1, 0, ...tail);

  return {
    document: replaceBlocks(document, blocks),
    focusBlockId: last.id,
    caret: last.text.length,
  };
}
