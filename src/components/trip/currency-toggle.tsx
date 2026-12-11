'use client';

import { Info } from 'lucide-react';
import type { DisplayCurrency } from './use-display-currency';

/**
 * Which currency to read the figures in.
 *
 * Only shown when the trip has more than one currency to offer. A trip that
 * never left home has nothing to toggle between, and a control with one
 * option is furniture.
 */
export function CurrencyToggle({ display }: { display: DisplayCurrency }) {
  if (display.options.length < 2) return null;

  return (
    <div
      role="group"
      aria-label="สกุลเงินที่แสดง"
      className="inline-flex shrink-0 rounded-lg border border-line-strong bg-surface p-0.5"
    >
      {display.options.map((option) => {
        const active = option.code === display.code;
        return (
          <button
            key={option.code}
            type="button"
            onClick={() => display.select(option.code)}
            aria-pressed={active}
            className={`min-h-8 rounded-md px-2.5 text-xs font-semibold transition-colors ${
              active ? 'bg-brand text-white' : 'text-ink-soft hover:bg-canvas'
            }`}
          >
            {option.code}
          </button>
        );
      })}
    </div>
  );
}

/**
 * What a converted figure is and is not.
 *
 * Each expense was entered at its own rate; a trip currency carries one
 * default. Converting the totals back through that default gets close to what
 * people really paid without being it, and the amount recorded when somebody
 * marks a transfer is still the base-currency one. Saying both, once, is the
 * price of showing the convenient number at all.
 */
export function ConvertedNotice({
  display,
  baseCurrency,
}: {
  display: DisplayCurrency;
  baseCurrency: string;
}) {
  if (display.isBase) return null;

  return (
    <p className="flex items-start gap-1.5 rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-5 text-ink-soft">
      <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
      <span>
        ตัวเลขด้านล่างแปลงเป็น {display.code} โดยประมาณ ด้วยเรต 1 {display.code} ={' '}
        <span className="tabular">{display.rate}</span> {baseCurrency} —
        แต่ละรายการใช้เรตของตัวเองตอนบันทึก และยอดที่ระบบบันทึกยังเป็น {baseCurrency} เหมือนเดิม
      </span>
    </p>
  );
}
