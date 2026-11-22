/**
 * The note document.
 *
 * One document per trip, kept as an ordered list of blocks. A block is one
 * line: a paragraph, a checklist item, or the blank line that ends a day's
 * group. There is no nesting and no inline markup, which is what lets the
 * scoping rules in `document.ts` be a plain walk over an array.
 *
 * A day is referenced by `dayId` — the itinerary day's own primary key — and
 * never by the date text beside it. Renaming, reformatting or re-rendering the
 * date cannot move a note to another day, and a day that is deleted leaves a
 * reference that is visibly broken rather than one that silently re-points.
 */

export type NoteBlockKind = 'text' | 'checklist';

export interface NoteBlock {
  /**
   * Stable for the life of the block. Ticking a box addresses this id, so
   * editing the text of one item cannot tick another, and reordering or
   * inserting lines above an item cannot move its tick.
   */
  id: string;
  kind: NoteBlockKind;
  text: string;
  /** Only meaningful for a checklist block. */
  checked: boolean;
  /**
   * Set when this block opens a day group: the itinerary day's id. Null on
   * every other block, including a block where somebody typed a bare "@" and
   * never chose anything.
   */
  dayId: string | null;
}

export interface NoteDocument {
  /** Bumped only if the shape has to change in a way old readers cannot take. */
  version: 1;
  blocks: NoteBlock[];
}

/** A run of consecutive blocks that belong to the same day, or to no day. */
export interface NoteGroup {
  /** The id of the block that opens the run, so a group can be scrolled to. */
  id: string;
  /** Null for notes that belong to the trip rather than to a day. */
  dayId: string | null;
  blocks: NoteBlock[];
}

/** A day that can be mentioned. */
export interface NoteDayOption {
  id: string;
  localDate: string;
  /** 1-based position in the trip, as the itinerary tabs number them. */
  index: number;
}
