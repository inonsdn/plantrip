import { ArrowDownLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { formatMoney } from '@/lib/money';

/**
 * Net balance shown with an icon and a word, never colour alone.
 *
 * `netMinor` is always base-currency minor units. `format` decides what they
 * are written as, so a page offering a currency toggle can hand one in
 * without the badge knowing anything about rates.
 */
export function BalanceBadge({
  netMinor,
  currency,
  size = 'md',
  format,
}: {
  netMinor: number;
  currency: string;
  size?: 'sm' | 'md';
  format?: (baseMinor: number) => string;
}) {
  const money = format ?? ((value: number) => formatMoney(value, currency));
  const textSize = size === 'sm' ? 'text-xs' : 'text-sm';

  if (netMinor === 0) {
    return (
      <span className={`inline-flex min-w-0 flex-wrap items-center justify-end gap-x-1 font-medium text-muted ${textSize}`}>
        <CheckCircle2 aria-hidden className="size-4" />
        เคลียร์แล้ว
      </span>
    );
  }

  const receiving = netMinor > 0;
  return (
    <span
      // Wraps instead of overflowing at 200% zoom / very narrow viewports.
      className={`tabular inline-flex min-w-0 flex-wrap items-center justify-end gap-x-1 font-semibold ${textSize} ${
        receiving ? 'text-positive' : 'text-negative'
      }`}
    >
      {receiving ? (
        <ArrowDownLeft aria-hidden className="size-4" />
      ) : (
        <ArrowUpRight aria-hidden className="size-4" />
      )}
      <span className="font-medium">{receiving ? 'ต้องรับ' : 'ต้องจ่าย'}</span>
      {money(Math.abs(netMinor))}
    </span>
  );
}
