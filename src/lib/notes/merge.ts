/**
 * Reconciling a document edited in two places.
 *
 * Blocks carry stable ids, which is what makes this possible at all: the same
 * line can be recognised on both sides however much text moved around it, so
 * two people working on different lines do not collide just because one of
 * them added a line above the other.
 *
 * The rule is the one the feature was asked for: merge everything that does
 * not collide, and where the same line really was changed on both sides, keep
 * both whole documents and let a person decide. Nothing is ever overwritten
 * quietly — a merge that cannot be made cleanly is reported as a conflict
 * rather than resolved by picking a winner.
 */

import { serializeDocument } from './serialize';
import type { NoteBlock, NoteDocument } from './types';

export type MergeOutcome =
  /** Everything reconciled; `document` is what both sides should now hold. */
  | { kind: 'merged'; document: NoteDocument }
  /**
   * The same lines were edited on both sides. Both documents are kept intact
   * for a person to choose between; `blockIds` names what actually collided.
   */
  | { kind: 'conflict'; local: NoteDocument; remote: NoteDocument; blockIds: string[] };

function sameBlock(left: NoteBlock | undefined, right: NoteBlock | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return (
    left.kind === right.kind &&
    left.text === right.text &&
    left.checked === right.checked &&
    left.dayId === right.dayId
  );
}

function byId(document: NoteDocument): Map<string, NoteBlock> {
  return new Map(document.blocks.map((block) => [block.id, block]));
}

/**
 * Whether `candidate` moved lines, as opposed to adding or removing them.
 *
 * Only the lines both documents have are compared, in the order each puts
 * them. Adding a line at the end is not a reordering, and treating it as one
 * made two people adding to the bottom of the same list collide — which is
 * the most ordinary thing two people can possibly do to a shared list.
 */
function reordered(base: NoteDocument, candidate: NoteDocument): boolean {
  const inBase = new Set(base.blocks.map((block) => block.id));
  const inCandidate = new Set(candidate.blocks.map((block) => block.id));

  const left = base.blocks.filter((block) => inCandidate.has(block.id)).map((block) => block.id);
  const right = candidate.blocks.filter((block) => inBase.has(block.id)).map((block) => block.id);

  return left.join('\u0000') !== right.join('\u0000');
}

/**
 * Merges `local` and `remote`, both descended from `base`.
 *
 * `base` is the last version this device knows both sides agreed on. Without
 * one there is nothing to tell an edit apart from an absence, so the two
 * documents are compared directly and any difference is a conflict.
 */
export function mergeDocuments(
  base: NoteDocument | null,
  local: NoteDocument,
  remote: NoteDocument,
): MergeOutcome {
  // Identical on both sides: nothing to do, whatever the history was.
  if (JSON.stringify(serializeDocument(local)) === JSON.stringify(serializeDocument(remote))) {
    return { kind: 'merged', document: remote };
  }

  if (base === null) {
    return { kind: 'conflict', local, remote, blockIds: [] };
  }

  const baseBlocks = byId(base);
  const localBlocks = byId(local);
  const remoteBlocks = byId(remote);

  const conflicts: string[] = [];
  const resolved = new Map<string, NoteBlock>();

  const everyId = new Set([...baseBlocks.keys(), ...localBlocks.keys(), ...remoteBlocks.keys()]);

  for (const id of everyId) {
    const original = baseBlocks.get(id);
    const mine = localBlocks.get(id);
    const theirs = remoteBlocks.get(id);

    const changedHere = !sameBlock(original, mine);
    const changedThere = !sameBlock(original, theirs);

    if (!changedHere && !changedThere) {
      if (mine) resolved.set(id, mine);
      continue;
    }
    if (changedHere && !changedThere) {
      if (mine) resolved.set(id, mine);
      continue;
    }
    if (!changedHere && changedThere) {
      if (theirs) resolved.set(id, theirs);
      continue;
    }

    // Both touched it. The same edit made twice is not a disagreement.
    if (sameBlock(mine, theirs)) {
      if (mine) resolved.set(id, mine);
      continue;
    }
    conflicts.push(id);
  }

  if (conflicts.length > 0) {
    return { kind: 'conflict', local, remote, blockIds: conflicts };
  }

  // Order. Whichever side moved lines wins; if both moved them differently,
  // that is a collision too — a merged order neither person wrote would be
  // worse than asking. Adding and removing lines is not moving them.
  const movedHere = reordered(base, local);
  const movedThere = reordered(base, remote);
  if (movedHere && movedThere && reordered(local, remote)) {
    return { kind: 'conflict', local, remote, blockIds: [] };
  }

  const ordering = movedHere ? local : remote;
  const seen = new Set<string>();
  const blocks: NoteBlock[] = [];

  for (const block of ordering.blocks) {
    const kept = resolved.get(block.id);
    if (kept && !seen.has(block.id)) {
      blocks.push(kept);
      seen.add(block.id);
    }
  }
  // Lines the other side added are not in that ordering; they go after the
  // line they followed there, or at the end.
  const other = movedHere ? remote : local;
  for (const [index, block] of other.blocks.entries()) {
    if (seen.has(block.id) || !resolved.has(block.id)) continue;
    const previousId = other.blocks[index - 1]?.id;
    const at = previousId ? blocks.findIndex((entry) => entry.id === previousId) : -1;
    const kept = resolved.get(block.id)!;
    if (at === -1) blocks.push(kept);
    else blocks.splice(at + 1, 0, kept);
    seen.add(block.id);
  }

  return { kind: 'merged', document: { version: 1, blocks } };
}
