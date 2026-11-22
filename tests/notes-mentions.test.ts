import { describe, expect, it } from 'vitest';
import {
  activeMentionQuery,
  dayMentionChoices,
  filterDayMentions,
} from '@/lib/notes/mentions';
import { MAX_BLOCKS, parseDocument, sameDocument, serializeDocument } from '@/lib/notes/serialize';
import { createBlock, emptyDocument } from '@/lib/notes/document';
import type { NoteDocument } from '@/lib/notes/types';

const DAYS = [
  { id: 'd1', localDate: '2026-12-04', index: 1 },
  { id: 'd2', localDate: '2026-12-05', index: 2 },
  { id: 'd3', localDate: '2026-12-06', index: 3 },
];

describe('the days offered by the menu', () => {
  it('names each one the way the trip already numbers it', () => {
    expect(dayMentionChoices(DAYS)[2].label).toBe('วันที่ 3 · อา. 6 ธ.ค. 2569');
  });

  it('gives the chip the date on its own', () => {
    expect(dayMentionChoices(DAYS)[2].chip).toBe('6 ธ.ค. 2569');
  });

  it('offers only the days it was given, so a date outside the trip cannot be picked', () => {
    expect(dayMentionChoices(DAYS).map((choice) => choice.id)).toEqual(['d1', 'd2', 'd3']);
  });

  it('uses the trip day as written down, not the reader’s clock', () => {
    // A date-only string parsed at local midnight: the same day in Bangkok,
    // Tokyo and anywhere else, which is the point of storing it this way.
    expect(dayMentionChoices([{ id: 'd', localDate: '2026-01-01', index: 1 }])[0].chip).toBe(
      '1 ม.ค. 2569',
    );
  });
});

describe('filtering the menu', () => {
  const choices = dayMentionChoices(DAYS);

  it('shows everything before anything is typed', () => {
    expect(filterDayMentions(choices, '')).toHaveLength(3);
  });

  it('finds a day by its date', () => {
    expect(filterDayMentions(choices, '6 ธ.ค.').map((choice) => choice.id)).toEqual(['d3']);
  });

  it('finds a day by its weekday', () => {
    expect(filterDayMentions(choices, 'อา').map((choice) => choice.id)).toEqual(['d3']);
  });

  it('finds a day by its number in the trip', () => {
    expect(filterDayMentions(choices, 'วันที่ 2').map((choice) => choice.id)).toEqual(['d2']);
  });

  it('reads a bare number as a day, not as part of the year', () => {
    // Every label here ends in 2569, so a plain substring match would hand
    // back the whole trip for "6" and make digits useless as a filter.
    expect(filterDayMentions(choices, '6').map((choice) => choice.id)).toEqual(['d3']);
  });

  it('matches a bare number against the trip day as well as the date', () => {
    // d1 is the trip's day 1; d2 falls on the 5th and is nobody's day 5 here.
    expect(filterDayMentions(choices, '4').map((choice) => choice.id)).toEqual(['d1']);
    expect(filterDayMentions(choices, '2').map((choice) => choice.id)).toEqual(['d2']);
  });

  it('still narrows by a year when that is what was typed', () => {
    expect(filterDayMentions(choices, '2026')).toHaveLength(3);
    expect(filterDayMentions(choices, '2027')).toEqual([]);
  });

  it('finds a day by the date as it is stored', () => {
    expect(filterDayMentions(choices, '2026-12-05').map((choice) => choice.id)).toEqual(['d2']);
  });

  it('comes back empty rather than guessing', () => {
    expect(filterDayMentions(choices, 'ธันวาคมปีหน้า')).toEqual([]);
  });
});

describe('knowing when a mention is being typed', () => {
  it('opens on "@" at the start of a line', () => {
    expect(activeMentionQuery('@', 1)).toEqual({ start: 0, end: 1, query: '' });
  });

  it('opens on "@" after a space', () => {
    expect(activeMentionQuery('จดไว้ @6', 8)).toEqual({ start: 6, end: 8, query: '6' });
  });

  it('stays shut for an "@" inside a word, which is usually an address', () => {
    expect(activeMentionQuery('someone@example.com', 19)).toBeNull();
  });

  it('closes once a space is typed, so "@" alone never holds the menu open', () => {
    expect(activeMentionQuery('@ ', 2)).toBeNull();
    expect(activeMentionQuery('@6 ธ.ค.', 7)).toBeNull();
  });

  it('is shut when there is no "@" at all', () => {
    expect(activeMentionQuery('ไม่มีอะไร', 5)).toBeNull();
  });

  it('tracks the "@" nearest the caret', () => {
    expect(activeMentionQuery('@1 x @2', 7)).toEqual({ start: 5, end: 7, query: '2' });
  });
});

describe('reading what was stored', () => {
  it('keeps every line, its state and its day', () => {
    const document: NoteDocument = {
      version: 1,
      blocks: [
        createBlock({ text: 'ทั่วไป' }),
        createBlock({ dayId: 'd3', text: 'ฝากกระเป๋า' }),
        createBlock({ kind: 'checklist', text: 'ตรวจรอบรถ', checked: true }),
      ],
    };
    const round = parseDocument(JSON.parse(JSON.stringify(serializeDocument(document))));
    expect(round.blocks.map((block) => block.text)).toEqual(['ทั่วไป', 'ฝากกระเป๋า', 'ตรวจรอบรถ']);
    expect(round.blocks[1].dayId).toBe('d3');
    expect(round.blocks[2].checked).toBe(true);
    expect(round.blocks.map((block) => block.id)).toEqual(document.blocks.map((block) => block.id));
  });

  it('survives Thai and emoji unchanged', () => {
    const value = 'เตรียมพาสปอร์ต 🛂 ก๋วยเตี๋ยวเรือ';
    const round = parseDocument(
      JSON.parse(JSON.stringify(serializeDocument({ version: 1, blocks: [createBlock({ text: value })] }))),
    );
    expect(round.blocks[0].text).toBe(value);
  });

  it('gives an empty document back for anything it cannot read', () => {
    for (const value of [null, undefined, 42, 'nope', {}, { blocks: 'no' }, []]) {
      expect(parseDocument(value).blocks).toHaveLength(1);
    }
  });

  it('drops a block that is not a block, and keeps the ones that are', () => {
    const parsed = parseDocument({
      version: 1,
      blocks: [{ text: 'ก' }, null, 7, { nope: true }, { text: 'ข' }],
    });
    expect(parsed.blocks.map((block) => block.text)).toEqual(['ก', 'ข']);
  });

  it('re-keys a duplicate id rather than losing its words', () => {
    const parsed = parseDocument({
      version: 1,
      blocks: [
        { id: 'same', text: 'หนึ่ง' },
        { id: 'same', text: 'สอง' },
      ],
    });
    expect(parsed.blocks).toHaveLength(2);
    expect(parsed.blocks[0].id).not.toBe(parsed.blocks[1].id);
    expect(parsed.blocks.map((block) => block.text)).toEqual(['หนึ่ง', 'สอง']);
  });

  it('never leaves a plain line holding a tick', () => {
    const parsed = parseDocument({ version: 1, blocks: [{ text: 'ก', kind: 'text', checked: true }] });
    expect(parsed.blocks[0].checked).toBe(false);
  });

  it('refuses a day reference that is not a string', () => {
    const parsed = parseDocument({ version: 1, blocks: [{ text: 'ก', dayId: 7 }] });
    expect(parsed.blocks[0].dayId).toBeNull();
  });

  it('stops at a sane number of lines', () => {
    const blocks = Array.from({ length: MAX_BLOCKS + 50 }, (_, index) => ({ text: String(index) }));
    expect(parseDocument({ version: 1, blocks }).blocks).toHaveLength(MAX_BLOCKS);
  });
});

describe('knowing whether anything changed', () => {
  it('sees no change in a document that was only re-read', () => {
    const document = { version: 1 as const, blocks: [createBlock({ text: 'ก' })] };
    expect(sameDocument(document, parseDocument(serializeDocument(document)))).toBe(true);
  });

  it('sees a tick as a change', () => {
    const block = createBlock({ kind: 'checklist', text: 'ก' });
    expect(
      sameDocument(
        { version: 1, blocks: [block] },
        { version: 1, blocks: [{ ...block, checked: true }] },
      ),
    ).toBe(false);
  });

  it('sees an empty document as unchanged from itself', () => {
    const document = emptyDocument();
    expect(sameDocument(document, document)).toBe(true);
  });
});
