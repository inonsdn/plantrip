'use client';

import { useId, useState } from 'react';
import { Ban, ChevronDown, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CategoryIcon } from '@/components/ui/category-icon';
import { MemberChip } from '@/components/ui/avatar';
import { categoryMeta } from '@/lib/categories';
import { formatDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import type { ExpenseView, TripMemberView } from '@/lib/types';

/**
 * One expense, as one line.
 *
 * The list used to give every row seven: a title, a category chip on its own
 * line, a payer line, a line of avatar chips that wrapped once per person, the
 * note, who touched it last, and a bordered footer holding two buttons. That
 * measured 287px on a 390px-wide phone, so a single expense filled half the
 * screen and four filled all of it. Most of it is read once, if ever, when
 * something looks wrong.
 *
 * So the row keeps what people scan for (what, how much, who paid, how many
 * ways) and folds the rest behind a disclosure. Editing is still one tap, on a
 * target that is now the whole row rather than a small button; deleting is two,
 * which is the right number for something that cannot be undone from here.
 */
export function ExpenseRow({
  expense,
  currency,
  payer,
  editor,
  splitMembers,
  onEdit,
  onDelete,
}: {
  expense: ExpenseView;
  currency: string;
  payer: TripMemberView | null;
  /** Who last changed it, when that is known. */
  editor: TripMemberView | null;
  /** The members this was split with, paired with their share. */
  splitMembers: Array<{ member: TripMemberView; amountMinor: number }>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const meta = categoryMeta(expense.category);
  const converted = expense.currencyCode !== currency;

  return (
    <article className="rounded-xl border border-line bg-surface">
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={onEdit}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-l-xl py-2 pl-2 text-left hover:bg-canvas/70"
        >
          <span
            aria-hidden
            className={`grid size-7 shrink-0 place-items-center rounded-md border ${meta.chipClass}`}
          >
            <CategoryIcon category={expense.category} className="size-4" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                {expense.description}
              </span>
              <span className="tabular shrink-0 text-sm font-semibold text-ink">
                {formatMoney(expense.baseAmountMinor, currency)}
              </span>
            </span>

            <span className="mt-0.5 flex items-center gap-1.5 text-xs leading-5 text-muted">
              <span className="truncate">
                {payer ? `${payer.displayName} จ่าย` : 'ทุกคนจ่ายเอง'}
                {splitMembers.length > 0 ? ` · หาร ${splitMembers.length} คน` : ''}
                {converted ? ` · ${expense.originalAmount} ${expense.currencyCode}` : ''}
              </span>
              {!expense.includedInSettlement ? (
                <span
                  title="ไม่คิดยอดโอน"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded border border-line bg-canvas px-1 text-[11px] text-muted"
                >
                  <Ban aria-hidden className="size-3" />
                  ไม่คิดยอดโอน
                </span>
              ) : null}
            </span>
            <span className="sr-only">
              หมวด {meta.label} · แตะเพื่อแก้ไขรายการนี้
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls={detailsId}
          aria-label={`${open ? 'ซ่อน' : 'ดู'}รายละเอียดของ ${expense.description}`}
          className="flex w-9 shrink-0 items-center justify-center self-stretch rounded-r-xl text-muted hover:bg-canvas hover:text-ink"
        >
          <ChevronDown
            aria-hidden
            className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open ? (
        <div id={detailsId} className="space-y-2 border-t border-line px-2.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="shrink-0 text-muted">หารกับ:</span>
            {splitMembers.length === 0 ? (
              <span className="text-ink-soft">ไม่มี</span>
            ) : (
              splitMembers.map(({ member, amountMinor }) => (
                <MemberChip
                  key={member.id}
                  name={`${member.displayName} · ${formatMoney(amountMinor, currency)}`}
                  avatarUrl={member.avatarUrl}
                  removed={member.removedAt !== null}
                />
              ))
            )}
          </div>

          {converted ? (
            <p className="tabular text-muted">
              {expense.originalAmount} {expense.currencyCode} @ {expense.exchangeRate}
            </p>
          ) : null}

          {expense.notes ? (
            <p className="leading-5 text-ink-soft [overflow-wrap:anywhere]">{expense.notes}</p>
          ) : null}

          {editor ? (
            <p className="text-muted">
              แก้ไขล่าสุดโดย {editor.displayName} · {formatDateTime(expense.updatedAt)}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button type="button" variant="danger" size="sm" onClick={onDelete}>
              <Trash2 aria-hidden className="size-4" />
              ลบรายการนี้
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
