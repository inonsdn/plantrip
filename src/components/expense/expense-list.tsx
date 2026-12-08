'use client';

import { useMemo, useState, useTransition } from 'react';
import { ReceiptText, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/states';
import { Select, TextInput } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { CATEGORY_LIST } from '@/lib/categories';
import { formatDateWithWeekday, tripDayLabel } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { deleteExpenseAction } from '@/lib/actions/expenses';
import type { ExpenseView, TripContext, TripMemberView } from '@/lib/types';
import { useTripUi } from '@/components/trip/trip-shell';
import { ExpenseRow } from './expense-row';

type SettlementFilter = 'all' | 'included' | 'excluded';

export function ExpenseList({
  context,
  expenses,
}: {
  context: TripContext;
  expenses: ExpenseView[];
}) {
  const { openExpense } = useTripUi();
  const { showToast } = useToast();
  const [pending, startTransition] = useTransition();

  const [query, setQuery] = useState('');
  const [memberId, setMemberId] = useState('all');
  const [category, setCategory] = useState('all');
  const [day, setDay] = useState('all');
  const [settlement, setSettlement] = useState<SettlementFilter>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [toDelete, setToDelete] = useState<ExpenseView | null>(null);

  const currency = context.trip.baseCurrency;
  const memberById = useMemo(
    () => new Map(context.allMembers.map((member) => [member.id, member])),
    [context.allMembers],
  );
  const memberByUserId = useMemo(
    () => new Map(context.allMembers.filter((m) => m.userId).map((m) => [m.userId as string, m])),
    [context.allMembers],
  );

  const dayOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const expense of expenses) {
      seen.set(expense.expenseDate, formatDateWithWeekday(expense.expenseDate));
    }
    return [...seen.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [expenses]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return expenses.filter((expense) => {
      if (needle) {
        const haystack = `${expense.description} ${expense.notes ?? ''}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      if (memberId !== 'all') {
        const involved =
          expense.payerMemberId === memberId ||
          expense.splits.some((split) => split.memberId === memberId);
        if (!involved) return false;
      }
      if (category !== 'all' && expense.category !== category) return false;
      if (day !== 'all' && expense.expenseDate !== day) return false;
      if (settlement === 'included' && !expense.includedInSettlement) return false;
      if (settlement === 'excluded' && expense.includedInSettlement) return false;
      return true;
    });
  }, [expenses, query, memberId, category, day, settlement]);

  const groups = useMemo(() => {
    const map = new Map<string, ExpenseView[]>();
    for (const expense of filtered) {
      const list = map.get(expense.expenseDate) ?? [];
      list.push(expense);
      map.set(expense.expenseDate, list);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  const filtersActive =
    query.trim() !== '' || memberId !== 'all' || category !== 'all' || day !== 'all' || settlement !== 'all';

  const filteredTotal = filtered.reduce((total, expense) => total + expense.baseAmountMinor, 0);

  function resetFilters() {
    setQuery('');
    setMemberId('all');
    setCategory('all');
    setDay('all');
    setSettlement('all');
  }

  function confirmDelete() {
    if (!toDelete) return;
    const target = toDelete;
    startTransition(async () => {
      const result = await deleteExpenseAction(context.trip.id, target.id);
      setToDelete(null);
      showToast({
        message: result.ok ? 'ลบรายการเรียบร้อย' : result.error,
        tone: result.ok ? 'success' : 'error',
      });
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-stretch gap-2">
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          />
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ค้นหารายการ"
            aria-label="ค้นหารายการค่าใช้จ่าย"
            className="pl-9"
          />
        </div>
        <Button
          type="button"
          variant={showFilters || filtersActive ? 'primary' : 'secondary'}
          onClick={() => setShowFilters((current) => !current)}
          aria-expanded={showFilters}
        >
          <SlidersHorizontal aria-hidden className="size-4" />
          <span className="sr-only sm:not-sr-only">ตัวกรอง</span>
        </Button>
      </div>

      {showFilters ? (
        <Card>
          <CardBody className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-ink">สมาชิก</span>
                <Select value={memberId} onChange={(event) => setMemberId(event.target.value)}>
                  <option value="all">ทุกคน</option>
                  {context.allMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName}
                      {member.removedAt ? ' (ออกแล้ว)' : ''}
                    </option>
                  ))}
                </Select>
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium text-ink">หมวดหมู่</span>
                <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="all">ทุกหมวดหมู่</option>
                  {CATEGORY_LIST.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium text-ink">วันที่</span>
                <Select value={day} onChange={(event) => setDay(event.target.value)}>
                  <option value="all">ทุกวัน</option>
                  {dayOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium text-ink">การคำนวณยอดโอน</span>
                <Select
                  value={settlement}
                  onChange={(event) => setSettlement(event.target.value as SettlementFilter)}
                >
                  <option value="all">ทั้งหมด</option>
                  <option value="included">นำไปคำนวณ</option>
                  <option value="excluded">ไม่นำไปคำนวณ</option>
                </Select>
              </label>
            </div>

            {filtersActive ? (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                <X aria-hidden className="size-4" />
                ล้างตัวกรอง
              </Button>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      <p className="text-sm text-muted">
        แสดง {filtered.length} จาก {expenses.length} รายการ · รวม{' '}
        <span className="tabular font-semibold text-ink">{formatMoney(filteredTotal, currency)}</span>
      </p>

      {groups.length === 0 ? (
        <EmptyState
          icon={<ReceiptText aria-hidden className="size-8" />}
          title={filtersActive ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีค่าใช้จ่าย'}
          description={
            filtersActive
              ? 'ลองล้างตัวกรอง หรือเปลี่ยนคำค้นหา'
              : 'กดปุ่ม “เพิ่มค่าใช้จ่าย” เพื่อบันทึกรายการแรก'
          }
          action={
            filtersActive ? (
              <Button type="button" variant="secondary" onClick={resetFilters}>
                ล้างตัวกรอง
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-3">
          {groups.map(([date, items]) => {
            const dayTotal = items.reduce((total, expense) => total + expense.baseAmountMinor, 0);
            return (
              <section key={date}>
                <div className="sticky top-14 z-10 -mx-4 flex items-baseline justify-between gap-2 bg-canvas/95 px-4 py-1.5 backdrop-blur sm:top-0 sm:mx-0 sm:px-0">
                  <h2 className="text-sm font-semibold text-ink">
                    {formatDateWithWeekday(date)}
                    <span className="ml-2 text-xs font-normal text-muted">
                      {tripDayLabel(items[0].tripDay)}
                    </span>
                  </h2>
                  <span className="tabular text-sm font-medium text-ink-soft">
                    {formatMoney(dayTotal, currency)}
                  </span>
                </div>

                <ul className="mt-1.5 space-y-1.5">
                  {items.map((expense) => {
                    const payer = expense.payerMemberId
                      ? memberById.get(expense.payerMemberId) ?? null
                      : null;
                    const editor = expense.updatedBy
                      ? memberByUserId.get(expense.updatedBy) ?? null
                      : null;
                    const splitMembers = expense.splits
                      .map((split) => ({
                        member: memberById.get(split.memberId),
                        amountMinor: split.amountMinor,
                      }))
                      .filter(
                        (entry): entry is { member: TripMemberView; amountMinor: number } =>
                          entry.member !== undefined,
                      );

                    return (
                      <li key={expense.id}>
                        <ExpenseRow
                          expense={expense}
                          currency={currency}
                          payer={payer}
                          editor={editor}
                          splitMembers={splitMembers}
                          onEdit={() => openExpense(expense)}
                          onDelete={() => setToDelete(expense)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title="ลบรายการนี้?"
        description={
          toDelete ? (
            <>
              <span className="font-medium text-ink">{toDelete.description}</span> ·{' '}
              {formatMoney(toDelete.baseAmountMinor, currency)}
              <br />
              ยอดโอนของทุกคนจะถูกคำนวณใหม่ทันที
            </>
          ) : null
        }
        confirmLabel={pending ? 'กำลังลบ…' : 'ลบรายการ'}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}
