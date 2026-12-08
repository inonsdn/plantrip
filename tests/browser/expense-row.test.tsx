import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ExpenseRow } from '@/components/expense/expense-row';
import type { ExpenseView, TripMemberView } from '@/lib/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
});

function member(id: string, displayName: string, extra: Partial<TripMemberView> = {}): TripMemberView {
  return {
    id,
    userId: `user-${id}`,
    displayName,
    role: 'member',
    removedAt: null,
    avatarUrl: null,
    isMe: false,
    ...extra,
  };
}

const TON = member('m1', 'ต้น');
const BEER = member('m2', 'เบียร์');

function expense(extra: Partial<ExpenseView> = {}): ExpenseView {
  return {
    id: 'e1',
    description: 'ข้าวเย็นร้านปูยักษ์',
    category: 'food',
    expenseDate: '2026-12-04',
    tripDay: 1,
    originalAmount: '4500',
    currencyCode: 'JPY',
    exchangeRate: '0.24',
    baseAmountMinor: 108000,
    payerMemberId: 'm1',
    includedInSettlement: true,
    notes: null,
    createdBy: 'user-m1',
    updatedBy: 'user-m1',
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:30:00Z',
    splits: [
      { memberId: 'm1', splitMethod: 'equal', shareValue: null, amountMinor: 54000 },
      { memberId: 'm2', splitMethod: 'equal', shareValue: null, amountMinor: 54000 },
    ],
    ...extra,
  };
}

async function render(
  value: ExpenseView,
  handlers: { onEdit?: () => void; onDelete?: () => void } = {},
  width = 390,
) {
  host = document.createElement('div');
  host.style.width = `${width}px`;
  document.body.appendChild(host);
  root = createRoot(host);

  await act(async () => {
    root!.render(
      <ExpenseRow
        expense={value}
        currency="THB"
        payer={value.payerMemberId === 'm1' ? TON : null}
        editor={value.updatedBy ? TON : null}
        splitMembers={value.splits.map((split) => ({
          member: split.memberId === 'm1' ? TON : BEER,
          amountMinor: split.amountMinor,
        }))}
        onEdit={handlers.onEdit ?? (() => {})}
        onDelete={handlers.onDelete ?? (() => {})}
      />,
    );
  });

  const article = host.querySelector('article')!;
  const buttons = () => [...host!.querySelectorAll('button')];
  return {
    article,
    height: () => article.getBoundingClientRect().height,
    body: () => host!.textContent ?? '',
    row: () => buttons()[0],
    disclosure: () =>
      buttons().find((button) => button.getAttribute('aria-controls') !== null)!,
    deleteButton: () => buttons().find((button) => button.textContent?.includes('ลบรายการนี้')),
  };
}

describe('a row at rest', () => {
  it('fits in the height of two lines of text', async () => {
    const { height } = await render(expense());
    // The card it replaced measured 287px at this width, rendered with the
    // same data; it is 60px now. The bound is what keeps it there.
    expect(height()).toBeLessThan(72);
  });

  it('stays that short with a long Thai description', async () => {
    const { height } = await render(
      expense({ description: 'ข้าวเย็นร้านบุฟเฟ่ต์ปูยักษ์ที่ซัปโปโรกับเพื่อนทั้งกลุ่มแบบชื่อยาวมาก' }),
      {},
      360,
    );
    expect(height()).toBeLessThan(72);
  });

  it('keeps the whole row inside the width it was given', async () => {
    const { article } = await render(expense(), {}, 320);
    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth + 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth + 1,
    );
  });

  it('still says what, how much, who paid and how many ways', async () => {
    const { body } = await render(expense());
    const text = body();
    expect(text).toContain('ข้าวเย็นร้านปูยักษ์');
    expect(text).toContain('฿1,080.00');
    expect(text).toContain('ต้น จ่าย');
    expect(text).toContain('หาร 2 คน');
  });

  it('shows the original currency without opening anything', async () => {
    const { body } = await render(expense());
    expect(body()).toContain('4500 JPY');
  });

  it('marks an expense left out of the settlement', async () => {
    const { body } = await render(expense({ includedInSettlement: false }));
    expect(body()).toContain('ไม่คิดยอดโอน');
  });

  it('says so when nobody paid for everyone', async () => {
    const { body } = await render(expense({ payerMemberId: null }));
    expect(body()).toContain('ทุกคนจ่ายเอง');
  });
});

describe('what the row costs to use', () => {
  it('opens the editor in one tap, on the row itself', async () => {
    const onEdit = vi.fn();
    const { row } = await render(expense(), { onEdit });
    await act(async () => row().click());
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('does not open the editor when the details are opened', async () => {
    const onEdit = vi.fn();
    const { disclosure, body } = await render(expense(), { onEdit });
    await act(async () => disclosure().click());

    expect(onEdit).not.toHaveBeenCalled();
    expect(body()).toContain('หารกับ');
  });

  it('keeps delete behind the details, where it cannot be hit by accident', async () => {
    const onDelete = vi.fn();
    const { disclosure, deleteButton } = await render(expense(), { onDelete });
    expect(deleteButton()).toBeUndefined();

    await act(async () => disclosure().click());
    await act(async () => deleteButton()!.click());
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe('what the details still hold', () => {
  it('gives every share its own amount', async () => {
    const { disclosure, body } = await render(expense());
    await act(async () => disclosure().click());

    const text = body();
    expect(text).toContain('ต้น · ฿540.00');
    expect(text).toContain('เบียร์ · ฿540.00');
  });

  it('shows the rate behind a converted amount', async () => {
    const { disclosure, body } = await render(expense());
    await act(async () => disclosure().click());
    expect(body()).toContain('4500 JPY @ 0.24');
  });

  it('shows the note in full rather than truncated', async () => {
    const note = 'จ่ายด้วยบัตรเครดิตของต้น แล้วค่อยโอนคืนทีหลัง อย่าลืมเก็บใบเสร็จไว้เคลม';
    const { disclosure, body } = await render(expense({ notes: note }));
    await act(async () => disclosure().click());
    expect(body()).toContain(note);
  });

  it('still records who touched it last', async () => {
    const { disclosure, body } = await render(expense());
    await act(async () => disclosure().click());
    expect(body()).toContain('แก้ไขล่าสุดโดย ต้น');
  });

  it('closes again', async () => {
    const { disclosure, body } = await render(expense());
    await act(async () => disclosure().click());
    expect(body()).toContain('หารกับ');
    await act(async () => disclosure().click());
    expect(body()).not.toContain('หารกับ');
  });

  it('tells a screen reader whether they are open', async () => {
    const { disclosure } = await render(expense());
    expect(disclosure().getAttribute('aria-expanded')).toBe('false');
    await act(async () => disclosure().click());
    expect(disclosure().getAttribute('aria-expanded')).toBe('true');
  });
});
