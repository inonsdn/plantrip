import { describe, expect, it } from 'vitest';
import {
  blocksFromText,
  clearMention,
  confirmMention,
  createBlock,
  dayScopes,
  emptyDocument,
  groupDocument,
  insertBlocksAt,
  isBlankBlock,
  isEmptyDocument,
  mergeWithPrevious,
  notesForDay,
  referencedDayIds,
  splitBlock,
  toggleChecklist,
  updateBlock,
} from '@/lib/notes/document';
import type { NoteBlock, NoteDocument } from '@/lib/notes/types';

const DAY_6 = 'day-6';
const DAY_7 = 'day-7';

/** A document from a compact description, so the rules stay readable. */
function doc(...blocks: Array<Partial<Omit<NoteBlock, 'id'>> & { id?: string }>): NoteDocument {
  return {
    version: 1,
    blocks: blocks.map((block) => ({ ...createBlock(block), ...(block.id ? { id: block.id } : {}) })),
  };
}

const text = (value: string, id?: string) => ({ text: value, ...(id ? { id } : {}) });
const check = (value: string, id?: string) =>
  ({ kind: 'checklist' as const, text: value, ...(id ? { id } : {}) });
const mention = (dayId: string, value = '', id?: string) =>
  ({ dayId, text: value, ...(id ? { id } : {}) });
const blank = (id?: string) => ({ text: '', ...(id ? { id } : {}) });

/** Which day each block ended up in, in order. */
function scopes(document: NoteDocument): Array<string | null> {
  const map = dayScopes(document);
  return document.blocks.map((block) => map.get(block.id) ?? null);
}

describe('a note with no day in it', () => {
  it('belongs to the trip, not to a day', () => {
    const document = doc(text('ต้องซื้อก่อนเดินทาง'), check('ซื้อประกันเดินทาง'), check('เตรียมอะแดปเตอร์'));
    expect(scopes(document)).toEqual([null, null, null]);
  });

  it('puts the whole thing in one general group', () => {
    const groups = groupDocument(doc(text('หนึ่ง'), check('สอง')));
    expect(groups).toHaveLength(1);
    expect(groups[0].dayId).toBeNull();
    expect(groups[0].blocks).toHaveLength(2);
  });
});

describe('a confirmed mention opens a group', () => {
  it('takes the rest of its own line with it', () => {
    const document = doc(mention(DAY_6, 'ฝากกระเป๋าที่โรงแรมก่อน'));
    expect(scopes(document)).toEqual([DAY_6]);
  });

  it('keeps the lines under it in the same group', () => {
    const document = doc(
      mention(DAY_6, 'ฝากกระเป๋าที่โรงแรมก่อน'),
      check('ตรวจรอบรถกลับ'),
      check('เตรียมเงินสดสำหรับแท็กซี่'),
    );
    expect(scopes(document)).toEqual([DAY_6, DAY_6, DAY_6]);
  });

  it('never reaches back for the text above it', () => {
    const document = doc(text('ต้องซื้อก่อนเดินทาง'), check('ซื้อประกัน'), mention(DAY_6, 'ฝากกระเป๋า'));
    expect(scopes(document)).toEqual([null, null, DAY_6]);
  });
});

describe('a blank line ends the group', () => {
  it('sends what follows back to the trip', () => {
    const document = doc(
      mention(DAY_6, 'ฝากกระเป๋า'),
      check('ตรวจรอบรถกลับ'),
      blank(),
      text('ข้อความนี้เป็นโน้ตทั่วไป เพราะมีบรรทัดว่างคั่นแล้ว'),
    );
    expect(scopes(document)).toEqual([DAY_6, DAY_6, null, null]);
  });

  it('counts a line of nothing but spaces', () => {
    const document = doc(mention(DAY_6, 'ก'), { text: '   \t ' }, text('ทั่วไป'));
    expect(scopes(document)).toEqual([DAY_6, null, null]);
  });

  it('does not treat an empty checklist item as a blank line', () => {
    // A ☐ somebody has just added is a visible item, not a full stop; typing
    // its words should not have to re-open the day above it.
    const document = doc(mention(DAY_6, 'ก'), check(''), check('ตามมา'));
    expect(scopes(document)).toEqual([DAY_6, DAY_6, DAY_6]);
  });

  it('is the only thing that ends a group — a long line is still one line', () => {
    const document = doc(mention(DAY_6, 'ก'), text('x'.repeat(4000)), check('ยังอยู่'));
    expect(scopes(document)).toEqual([DAY_6, DAY_6, DAY_6]);
  });
});

describe('one run of text is never claimed by two days', () => {
  it('ends the open group when a new mention arrives first', () => {
    const document = doc(mention(DAY_6, 'ก'), check('ข'), mention(DAY_7, ''), check('ค'));
    expect(scopes(document)).toEqual([DAY_6, DAY_6, DAY_7, DAY_7]);
  });

  it('keeps two groups for the same day apart', () => {
    const document = doc(
      mention(DAY_6, 'ตอนเช้า'),
      blank(),
      text('ทั่วไป'),
      blank(),
      mention(DAY_6, 'ตอนเย็น'),
    );
    const groups = notesForDay(document, DAY_6);
    expect(groups).toHaveLength(2);
    expect(groups[0].blocks[0].text).toBe('ตอนเช้า');
    expect(groups[1].blocks[0].text).toBe('ตอนเย็น');
  });

  it('keeps adjacent groups for the same day apart too', () => {
    const document = doc(mention(DAY_6, 'หนึ่ง'), mention(DAY_6, 'สอง'));
    expect(notesForDay(document, DAY_6)).toHaveLength(2);
  });
});

describe('the worked example from the spec', () => {
  const document = doc(
    text('ต้องซื้อก่อนเดินทาง'),
    check('ซื้อประกันเดินทาง'),
    check('เตรียมอะแดปเตอร์'),
    blank(),
    mention(DAY_6, 'ฝากกระเป๋าที่โรงแรมก่อน'),
    check('ตรวจรอบรถกลับ'),
    check('เตรียมเงินสดสำหรับแท็กซี่'),
    blank(),
    text('ข้อความนี้เป็นโน้ตทั่วไป เพราะมีบรรทัดว่างคั่นแล้ว'),
    blank(),
    mention(DAY_7, ''),
    check('เตรียมเลขยืนยันโรงแรม'),
    text('ไป Ningle Terrace ช่วงเย็น'),
  );

  it('gives day 6 the luggage line and both of its boxes', () => {
    const groups = notesForDay(document, DAY_6);
    expect(groups).toHaveLength(1);
    expect(groups[0].blocks.map((block) => block.text)).toEqual([
      'ฝากกระเป๋าที่โรงแรมก่อน',
      'ตรวจรอบรถกลับ',
      'เตรียมเงินสดสำหรับแท็กซี่',
    ]);
  });

  it('leaves the sentence after the blank line in no day at all', () => {
    const general = groupDocument(document).filter((group) => group.dayId === null);
    const everything = general.flatMap((group) => group.blocks.map((block) => block.text));
    expect(everything).toContain('ข้อความนี้เป็นโน้ตทั่วไป เพราะมีบรรทัดว่างคั่นแล้ว');
    expect(notesForDay(document, DAY_6).flatMap((g) => g.blocks.map((b) => b.text))).not.toContain(
      'ข้อความนี้เป็นโน้ตทั่วไป เพราะมีบรรทัดว่างคั่นแล้ว',
    );
  });

  it('gives day 7 its box and the line under it', () => {
    const groups = notesForDay(document, DAY_7);
    // The "@7 ธ.ค." line carries no words of its own: the panel draws that
    // heading from the group's day, so the block itself is not content.
    expect(groups[0].blocks.map((block) => block.text)).toEqual([
      'เตรียมเลขยืนยันโรงแรม',
      'ไป Ningle Terrace ช่วงเย็น',
    ]);
  });

  it('names both days and nothing else', () => {
    expect(referencedDayIds(document).sort()).toEqual([DAY_6, DAY_7]);
  });
});

describe('editing a mention', () => {
  it('moves the whole group when the day changes', () => {
    const before = doc(mention(DAY_6, 'ก', 'm'), check('ข'));
    const after = updateBlock(before, 'm', { dayId: DAY_7 });
    expect(notesForDay(after, DAY_6)).toHaveLength(0);
    expect(notesForDay(after, DAY_7)[0].blocks).toHaveLength(2);
  });

  it('returns the group to the trip when the mention is removed', () => {
    const before = doc(mention(DAY_6, 'ก', 'm'), check('ข'));
    const after = clearMention(before, 'm');
    expect(scopes(after)).toEqual([null, null]);
    expect(after.blocks[0].text).toBe('ก');
  });
});

describe('confirming a mention from the menu', () => {
  it('turns a line that is only "@" into the mention itself', () => {
    const before = doc(text('@6', 'b'));
    const after = confirmMention(before, 'b', 0, 2, DAY_6);
    expect(after.document.blocks).toHaveLength(1);
    expect(after.document.blocks[0].dayId).toBe(DAY_6);
    expect(after.document.blocks[0].text).toBe('');
  });

  it('keeps what was already on the line after the mention', () => {
    // The menu closes at the caret, so whatever follows it is untouched.
    const before = doc(text('@6 ฝากกระเป๋า', 'b'));
    const after = confirmMention(before, 'b', 0, '@6'.length, DAY_6);
    expect(after.document.blocks[0].text).toBe(' ฝากกระเป๋า');
    expect(after.document.blocks[0].dayId).toBe(DAY_6);
  });

  it('splits a line so the words in front keep their own scope', () => {
    // "จดไว้ก่อน" was written before any day was chosen, so choosing one now
    // must not retroactively file it under that day.
    const before = doc(text('จดไว้ก่อน @', 'b'));
    const after = confirmMention(before, 'b', 10, 11, DAY_6);

    expect(after.document.blocks).toHaveLength(2);
    expect(after.document.blocks[0].text).toBe('จดไว้ก่อน ');
    expect(after.document.blocks[0].dayId).toBeNull();
    expect(after.document.blocks[1].dayId).toBe(DAY_6);
    expect(scopes(after.document)).toEqual([null, DAY_6]);
  });

  it('leaves the document alone for a block that is gone', () => {
    const before = doc(text('ก'));
    expect(confirmMention(before, 'missing', 0, 1, DAY_6).document).toBe(before);
  });
});

describe('typing', () => {
  it('splits a line at the caret and starts a plain one below', () => {
    const before = doc(mention(DAY_6, 'หนึ่งสอง', 'b'));
    const after = splitBlock(before, 'b', 'หนึ่ง'.length);
    expect(after.document.blocks.map((block) => block.text)).toEqual(['หนึ่ง', 'สอง']);
    // The new line continues the day; it does not mention it a second time.
    expect(after.document.blocks[1].dayId).toBeNull();
    expect(scopes(after.document)).toEqual([DAY_6, DAY_6]);
  });

  it('keeps a split checklist item a checklist, unticked', () => {
    const before = doc({ kind: 'checklist', text: 'หนึ่งสอง', checked: true, id: 'b' });
    const after = splitBlock(before, 'b', 'หนึ่ง'.length);
    expect(after.document.blocks[1].kind).toBe('checklist');
    expect(after.document.blocks[1].checked).toBe(false);
    expect(after.document.blocks[0].checked).toBe(true);
  });

  it('joins a line onto the one above when it is rubbed out from the front', () => {
    const before = doc(text('หนึ่ง', 'a'), text('สอง', 'b'));
    const after = mergeWithPrevious(before, 'b');
    expect(after?.document.blocks).toHaveLength(1);
    expect(after?.document.blocks[0].text).toBe('หนึ่งสอง');
    expect(after?.caret).toBe('หนึ่ง'.length);
  });

  it('has nothing to join at the very top', () => {
    expect(mergeWithPrevious(doc(text('หนึ่ง', 'a')), 'a')).toBeNull();
  });

  it('turns a line into a box and back without touching its words', () => {
    const before = doc(text('ซื้อประกัน', 'b'));
    const checked = toggleChecklist(before, 'b');
    expect(checked.blocks[0].kind).toBe('checklist');
    expect(checked.blocks[0].text).toBe('ซื้อประกัน');
    expect(toggleChecklist(checked, 'b').blocks[0].kind).toBe('text');
  });

  it('keeps a tick on its own item when another item is edited', () => {
    const before = doc(check('หนึ่ง', 'a'), check('สอง', 'b'));
    const ticked = updateBlock(before, 'b', { checked: true });
    const edited = updateBlock(ticked, 'a', { text: 'หนึ่งแก้แล้ว' });
    expect(edited.blocks[0].checked).toBe(false);
    expect(edited.blocks[1].checked).toBe(true);
  });
});

describe('pasting', () => {
  it('makes one line into one block', () => {
    expect(blocksFromText('หนึ่ง\nสอง\nสาม').map((block) => block.text)).toEqual([
      'หนึ่ง',
      'สอง',
      'สาม',
    ]);
  });

  it('recognises the checklist markers people paste', () => {
    const blocks = blocksFromText('- [ ] ซื้อประกัน\n- [x] จองโรงแรม\n☐ อะแดปเตอร์\nธรรมดา');
    expect(blocks.map((block) => block.kind)).toEqual(['checklist', 'checklist', 'checklist', 'text']);
    expect(blocks.map((block) => block.checked)).toEqual([false, true, false, false]);
    expect(blocks[1].text).toBe('จองโรงแรม');
  });

  it('never invents a day from pasted text', () => {
    expect(blocksFromText('@6 ธ.ค. 2026 ไปไหนดี').every((block) => block.dayId === null)).toBe(true);
  });

  it('keeps blank lines, so a pasted gap still ends a group', () => {
    const document: NoteDocument = { version: 1, blocks: blocksFromText('ก\n\nข') };
    expect(document.blocks.map(isBlankBlock)).toEqual([false, true, false]);
  });

  it('drops a run into the middle of a line', () => {
    const before = doc(text('เริ่มจบ', 'b'));
    const after = insertBlocksAt(before, 'b', 'เริ่ม'.length, blocksFromText('หนึ่ง\nสอง'));
    expect(after.document.blocks.map((block) => block.text)).toEqual(['เริ่มหนึ่ง', 'สองจบ']);
  });

  it('keeps a single pasted line on the line it was dropped into', () => {
    const before = doc(text('เริ่มจบ', 'b'));
    const after = insertBlocksAt(before, 'b', 'เริ่ม'.length, blocksFromText('กลาง'));
    expect(after.document.blocks).toHaveLength(1);
    expect(after.document.blocks[0].text).toBe('เริ่มกลางจบ');
  });

  it('survives Thai, emoji and anything else that is not ASCII', () => {
    const value = 'เตรียมพาสปอร์ต 🛂 ก๋วยเตี๋ยว';
    expect(blocksFromText(value)[0].text).toBe(value);
  });
});

describe('an empty document', () => {
  it('still has one line to type into', () => {
    expect(emptyDocument().blocks).toHaveLength(1);
    expect(isEmptyDocument(emptyDocument())).toBe(true);
  });

  it('stops being empty once anything is written', () => {
    expect(isEmptyDocument(doc(text('ก')))).toBe(false);
  });

  it('counts a bare mention as content', () => {
    expect(isEmptyDocument(doc(mention(DAY_6)))).toBe(false);
  });
});
