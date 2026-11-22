/**
 * The "@" menu.
 *
 * Only days that are in the trip are offered, and what gets stored is the
 * day's id: the text beside it is a label, never the reference. Typing "@"
 * and then giving up leaves nothing behind — a mention exists only once one
 * has been chosen from the menu.
 */

import { formatDate, formatDateWithWeekdayAndYear } from '@/lib/format';
import type { NoteDayOption } from './types';

export interface DayMentionChoice {
  id: string;
  /** `วันที่ 3 · อา. 6 ธ.ค. 2569` — what the menu shows. */
  label: string;
  /** `6 ธ.ค. 2569` — what the chip shows once it is chosen. */
  chip: string;
  localDate: string;
  index: number;
}

export function dayMentionChoices(days: readonly NoteDayOption[]): DayMentionChoice[] {
  return days.map((day) => ({
    id: day.id,
    label: `วันที่ ${day.index} · ${formatDateWithWeekdayAndYear(day.localDate)}`,
    chip: formatDate(day.localDate),
    localDate: day.localDate,
    index: day.index,
  }));
}

/**
 * The days whose label the query matches.
 *
 * A query of digits alone is taken to mean a day — "6" is the sixth of the
 * month, or the trip's day 6 — and is matched against those two numbers only.
 * Matching it as a substring of the whole label instead would make every day
 * of a Thai trip answer to "6", because every one of them is in ๒๕๖๙: the year
 * alone makes a quarter of all digits useless as a filter.
 *
 * Anything else is matched as a substring of what the person can actually see,
 * so "6 ธ.ค.", "อา" and "2026-12-06" all work.
 */
export function filterDayMentions(
  choices: readonly DayMentionChoice[],
  query: string,
): DayMentionChoice[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...choices];

  if (/^\d+$/.test(needle)) {
    const number = Number(needle);
    const matches = choices.filter(
      (choice) => choice.index === number || dayOfMonth(choice.localDate) === number,
    );
    // A year, or anything else numeric that is not a day: fall back to the
    // stored date so "2026" still narrows a trip that spans a new year.
    if (matches.length > 0) return matches;
    return choices.filter((choice) => choice.localDate.includes(needle));
  }

  return choices.filter((choice) =>
    `${choice.label} ${choice.chip} ${choice.localDate}`.toLowerCase().includes(needle),
  );
}

function dayOfMonth(localDate: string): number {
  return Number(localDate.slice(8, 10));
}

/**
 * The "@" the caret is currently inside, if any.
 *
 * A mention is only being typed while the caret sits in an unbroken run that
 * starts at an "@" which itself follows the start of the line or a space. A
 * space inside the run closes it, so "@" used as ordinary punctuation never
 * opens the menu and leaves it open.
 */
export function activeMentionQuery(
  text: string,
  caret: number,
): { start: number; end: number; query: string } | null {
  const upto = text.slice(0, caret);
  const at = upto.lastIndexOf('@');
  if (at === -1) return null;

  const before = at === 0 ? '' : upto[at - 1];
  if (before !== '' && !/\s/.test(before)) return null;

  const query = upto.slice(at + 1);
  if (/\s/.test(query)) return null;

  return { start: at, end: caret, query };
}
