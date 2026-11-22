import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NotesEditor } from '@/components/notes/notes-editor';
import { DayNotesButton } from '@/components/notes/day-notes-button';
import { dayScopes, groupDocument, notesForDay } from '@/lib/notes/document';
import { dayMentionChoices } from '@/lib/notes/mentions';
import { blocksFromText } from '@/lib/notes/document';
import type { NoteDocument } from '@/lib/notes/types';

const DAYS = [
  { id: 'd1', localDate: '2026-12-04', index: 1 },
  { id: 'd2', localDate: '2026-12-05', index: 2 },
  { id: 'd3', localDate: '2026-12-06', index: 3 },
];
const CHOICES = dayMentionChoices(DAYS);

let root: Root | null = null;
let host: HTMLDivElement | null = null;
/** The document the editor last handed back. */
let latest: NoteDocument | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  latest = null;
});

function Harness({ initial, readOnly = false }: { initial: NoteDocument; readOnly?: boolean }) {
  const [document, setDocument] = useState(initial);
  return (
    <NotesEditor
      document={document}
      choices={CHOICES}
      readOnly={readOnly}
      onChange={(next) => {
        latest = next;
        setDocument(next);
      }}
    />
  );
}

async function mount(initial: NoteDocument, readOnly = false) {
  latest = initial;
  host = window.document.createElement('div');
  window.document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Harness initial={initial} readOnly={readOnly} />);
  });
  return host;
}

const fields = () => [...host!.querySelectorAll('textarea')];

/** Types into a field the way a person does: value, caret, then an input event. */
async function type(field: HTMLTextAreaElement, value: string, caret = value.length) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    setter.call(field, value);
    field.setSelectionRange(caret, caret);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(field: HTMLTextAreaElement, key: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

const doc = (text: string): NoteDocument => ({ version: 1, blocks: blocksFromText(text) });
const menu = () => host!.querySelector('[role="listbox"]');
const options = () => [...host!.querySelectorAll('[role="option"]')];
const scopeOf = (id: string) => dayScopes(latest!).get(id) ?? null;

describe('typing a line', () => {
  it('starts a new line on Enter without leaving the day above it', async () => {
    await mount(doc('ก'));
    const first = fields()[0];
    await type(first, 'ก');
    await press(first, 'Enter');

    expect(fields()).toHaveLength(2);
    expect(latest!.blocks[1].text).toBe('');
    // A new line, not a new subject: nothing about the day changed.
    expect(latest!.blocks[1].dayId).toBeNull();
  });

  it('splits a line at the caret, not at its end', async () => {
    await mount(doc('หนึ่งสอง'));
    const first = fields()[0];
    await act(async () => {
      first.focus();
      first.setSelectionRange('หนึ่ง'.length, 'หนึ่ง'.length);
    });
    await press(first, 'Enter');

    expect(latest!.blocks.map((block) => block.text)).toEqual(['หนึ่ง', 'สอง']);
  });

  it('leaves Enter to the textarea when Shift is held', async () => {
    await mount(doc('หนึ่ง'));
    await press(fields()[0], 'Enter', { shiftKey: true });
    expect(latest!.blocks).toHaveLength(1);
  });

  it('ignores Enter while an input method is still composing', async () => {
    // A Thai or Japanese keyboard commits with Enter; splitting the line there
    // would cut a word in half mid-composition.
    await mount(doc('ก'));
    await act(async () => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(event, 'isComposing', { value: true });
      fields()[0].dispatchEvent(event);
    });
    expect(latest!.blocks).toHaveLength(1);
  });

  it('joins a line onto the one above on Backspace at the very start', async () => {
    await mount(doc('หนึ่ง\nสอง'));
    const second = fields()[1];
    await act(async () => second.setSelectionRange(0, 0));
    await press(second, 'Backspace');

    expect(latest!.blocks).toHaveLength(1);
    expect(latest!.blocks[0].text).toBe('หนึ่งสอง');
  });
});

describe('the "@" menu', () => {
  it('opens on "@" and lists every day of the trip', async () => {
    await mount(doc(''));
    await type(fields()[0], '@');
    expect(menu()).not.toBeNull();
    expect(options()).toHaveLength(3);
  });

  it('narrows as the date is typed', async () => {
    await mount(doc(''));
    await type(fields()[0], '@6');
    expect(options().map((option) => option.textContent)).toEqual([
      'วันที่ 3 · อา. 6 ธ.ค. 2569',
    ]);
  });

  it('narrows on the weekday too', async () => {
    await mount(doc(''));
    await type(fields()[0], '@อา');
    expect(options()).toHaveLength(1);
  });

  it('moves with the arrow keys and chooses with Enter', async () => {
    await mount(doc(''));
    const field = fields()[0];
    await type(field, '@');
    await press(field, 'ArrowDown');
    await press(field, 'Enter');

    expect(menu()).toBeNull();
    expect(latest!.blocks[0].dayId).toBe('d2');
  });

  it('closes on Escape and leaves no reference behind', async () => {
    await mount(doc(''));
    const field = fields()[0];
    await type(field, '@');
    await press(field, 'Escape');

    expect(menu()).toBeNull();
    expect(latest!.blocks.every((block) => block.dayId === null)).toBe(true);
    expect(latest!.blocks[0].text).toBe('@');
  });

  it('creates nothing from an "@" that was only typed', async () => {
    await mount(doc(''));
    await type(fields()[0], '@6 ธ.ค. 2026');
    expect(latest!.blocks[0].dayId).toBeNull();
    expect(menu()).toBeNull();
  });

  it('stays shut inside an e-mail address', async () => {
    await mount(doc(''));
    await type(fields()[0], 'someone@example.com');
    expect(menu()).toBeNull();
  });

  it('chooses on a tap', async () => {
    await mount(doc(''));
    await type(fields()[0], '@');
    await act(async () => {
      options()[2].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    });
    expect(latest!.blocks[0].dayId).toBe('d3');
  });
});

describe('what a confirmed mention does to the lines around it', () => {
  it('shows the day as a chip', async () => {
    await mount(doc(''));
    await type(fields()[0], '@6');
    await press(fields()[0], 'Enter');
    expect(host!.textContent).toContain('@6 ธ.ค. 2569');
  });

  it('keeps the words typed before it out of the day', async () => {
    await mount(doc('จดไว้ก่อน '));
    const field = fields()[0];
    await type(field, 'จดไว้ก่อน @');
    await press(field, 'Enter');

    expect(latest!.blocks).toHaveLength(2);
    expect(scopeOf(latest!.blocks[0].id)).toBeNull();
    expect(scopeOf(latest!.blocks[1].id)).toBe('d1');
  });

  it('takes the lines under it into the same group until a blank one', async () => {
    await mount(doc('\nตรวจรอบรถ\n\nทั่วไป'));
    await type(fields()[0], '@6');
    await press(fields()[0], 'Enter');

    const [mention, inside, gap, outside] = latest!.blocks;
    expect(scopeOf(mention.id)).toBe('d3');
    expect(scopeOf(inside.id)).toBe('d3');
    expect(scopeOf(gap.id)).toBeNull();
    expect(scopeOf(outside.id)).toBeNull();
  });

  it('gives the group back to the trip when the chip is removed', async () => {
    await mount(doc('\nตรวจรอบรถ'));
    await type(fields()[0], '@6');
    await press(fields()[0], 'Enter');
    expect(scopeOf(latest!.blocks[1].id)).toBe('d3');

    const remove = [...host!.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.startsWith('เอาการอ้างอิง'),
    )!;
    await act(async () => remove.click());

    expect(latest!.blocks.every((block) => block.dayId === null)).toBe(true);
    expect(scopeOf(latest!.blocks[1].id)).toBeNull();
  });
});

describe('a day that is no longer in the trip', () => {
  it('shows the reference as broken and keeps every word', async () => {
    await mount({
      version: 1,
      blocks: [
        { id: 'a', kind: 'text', text: 'ฝากกระเป๋า', checked: false, dayId: 'deleted-day' },
        { id: 'b', kind: 'checklist', text: 'ตรวจรอบรถ', checked: true, dayId: null },
      ],
    });

    expect(host!.textContent).toContain('วันที่ถูกลบแล้ว');
    expect(fields()[0].value).toBe('ฝากกระเป๋า');
    expect(fields()[1].value).toBe('ตรวจรอบรถ');
    // Not quietly re-pointed at a day that does exist.
    expect(latest!.blocks[0].dayId).toBe('deleted-day');
  });
});

describe('checklists', () => {
  it('ticks and unticks without touching the words', async () => {
    await mount(doc('- [ ] ซื้อประกัน'));
    const box = host!.querySelector('[role="checkbox"]') as HTMLButtonElement;
    await act(async () => box.click());
    expect(latest!.blocks[0].checked).toBe(true);
    expect(latest!.blocks[0].text).toBe('ซื้อประกัน');

    await act(async () => (host!.querySelector('[role="checkbox"]') as HTMLButtonElement).click());
    expect(latest!.blocks[0].checked).toBe(false);
  });

  it('leaves a ticked item where it is', async () => {
    await mount(doc('- [ ] หนึ่ง\n- [ ] สอง\n- [ ] สาม'));
    const boxes = () => [...host!.querySelectorAll('[role="checkbox"]')] as HTMLButtonElement[];
    await act(async () => boxes()[1].click());

    expect(latest!.blocks.map((block) => block.text)).toEqual(['หนึ่ง', 'สอง', 'สาม']);
    expect(latest!.blocks.map((block) => block.checked)).toEqual([false, true, false]);
  });
});

describe('pasting', () => {
  it('turns a multi-line paste into lines, keeping the blank ones', async () => {
    await mount(doc(''));
    const field = fields()[0];
    const data = new DataTransfer();
    data.setData('text/plain', 'ซื้อประกัน\n\nทั่วไป');

    await act(async () => {
      field.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      );
    });

    expect(latest!.blocks.map((block) => block.text)).toEqual(['ซื้อประกัน', '', 'ทั่วไป']);
  });
});

describe('read-only', () => {
  it('shows the notes but refuses every edit', async () => {
    await mount(doc('- [ ] ซื้อประกัน'), true);
    expect(fields()[0].value).toBe('ซื้อประกัน');
    expect(fields()[0].readOnly).toBe(true);

    const box = host!.querySelector('[role="checkbox"]') as HTMLButtonElement;
    expect(box.disabled).toBe(true);
    await act(async () => box.click());
    expect(latest!.blocks[0].checked).toBe(false);
  });

  it('offers no toolbar to edit with', async () => {
    await mount(doc('ก'), true);
    expect(host!.textContent).not.toContain('เช็กลิสต์');
    expect(host!.textContent).not.toContain('อ้างอิงวัน');
  });
});

describe("a day's own notes panel", () => {
  const document: NoteDocument = {
    version: 1,
    blocks: [
      { id: 'g1', kind: 'text', text: 'ต้องซื้อก่อนเดินทาง', checked: false, dayId: null },
      { id: 'm1', kind: 'text', text: 'ฝากกระเป๋า', checked: false, dayId: 'd3' },
      { id: 'c1', kind: 'checklist', text: 'ตรวจรอบรถกลับ', checked: false, dayId: null },
      { id: 'b1', kind: 'text', text: '', checked: false, dayId: null },
      { id: 'o1', kind: 'text', text: 'โน้ตทั่วไป', checked: false, dayId: null },
      { id: 'm2', kind: 'text', text: '', checked: false, dayId: 'd2' },
      { id: 'c2', kind: 'checklist', text: 'ของวันอื่น', checked: false, dayId: null },
    ],
  };

  async function openPanel(onToggle: ((id: string, checked: boolean) => void) | null = () => {}) {
    host = window.document.createElement('div');
    window.document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <DayNotesButton
          tripId="t1"
          dayId="d3"
          dayLabel="อา. 6 ธ.ค."
          document={document}
          canEdit
          onToggle={onToggle}
        />,
      );
    });
    const button = host.querySelector('button')!;
    await act(async () => button.click());
    return window.document.querySelector('[role="dialog"]')!;
  }

  it('shows only that day, not the trip notes or another day', async () => {
    const dialog = await openPanel();
    expect(dialog.textContent).toContain('ฝากกระเป๋า');
    expect(dialog.textContent).toContain('ตรวจรอบรถกลับ');
    expect(dialog.textContent).not.toContain('ต้องซื้อก่อนเดินทาง');
    expect(dialog.textContent).not.toContain('โน้ตทั่วไป');
    expect(dialog.textContent).not.toContain('ของวันอื่น');
  });

  it('ticks the very block the notes tab holds', async () => {
    const onToggle = vi.fn();
    const dialog = await openPanel(onToggle);
    const box = dialog.querySelector('[role="checkbox"]') as HTMLButtonElement;
    await act(async () => box.click());
    expect(onToggle).toHaveBeenCalledWith('c1', true);
  });

  it('cannot be ticked while notes cannot be saved', async () => {
    const dialog = await openPanel(null);
    expect((dialog.querySelector('[role="checkbox"]') as HTMLButtonElement).disabled).toBe(true);
    expect(dialog.textContent).toContain('ติ๊กเช็กลิสต์ไม่ได้');
  });

  it('links back to the group it came from', async () => {
    const dialog = await openPanel();
    const link = dialog.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/trips/t1/notes?group=m1');
  });

  it('stays out of the way for a day with nothing written about it', async () => {
    host = window.document.createElement('div');
    window.document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <DayNotesButton
          tripId="t1"
          dayId="d1"
          dayLabel="ศ. 4 ธ.ค."
          document={document}
          canEdit
          onToggle={() => {}}
        />,
      );
    });
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).toBe('');
  });

  it('counts the boxes it is showing', async () => {
    expect(notesForDay(document, 'd3')).toHaveLength(1);
    expect(groupDocument(document).filter((group) => group.dayId === 'd3')).toHaveLength(1);
  });
});
