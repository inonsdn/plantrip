'use client';

import { useCallback, useMemo, useState } from 'react';
import { convertFromBaseMinor, formatMoney } from '@/lib/money';
import { readDeviceMemory, writeDeviceMemory } from '@/lib/device-memory';
import type { TripCurrencyView } from '@/lib/types';

const DISPLAY_CURRENCY_KEY = 'tripmate:display-currency';

export interface DisplayCurrency {
  code: string;
  /** True while nothing is being converted. */
  isBase: boolean;
  /** Base units per one unit of `code`; '1' for the base currency itself. */
  rate: string;
  /** Formats a base-currency minor amount in the chosen currency. */
  format: (baseMinor: number) => string;
  /** The currencies worth offering — the base, plus any with a usable rate. */
  options: TripCurrencyView[];
  select: (code: string) => void;
}

/** A rate that cannot divide is not a currency anybody can be shown. */
function usable(rate: string): boolean {
  const value = Number(rate);
  return Number.isFinite(value) && value > 0;
}

/**
 * Which currency the money on screen is written in.
 *
 * Reading only. The amounts underneath are base-currency minor units and stay
 * that way — this decides how they are spelled, not what they are, and what
 * gets recorded when somebody marks a transfer is unaffected by it.
 */
export function useDisplayCurrency(
  tripId: string,
  baseCurrency: string,
  currencies: readonly TripCurrencyView[],
): DisplayCurrency {
  const options = useMemo(() => {
    const rest = currencies.filter(
      (currency) => currency.code !== baseCurrency && usable(currency.rate),
    );
    return [{ code: baseCurrency, rate: '1' }, ...rest];
  }, [currencies, baseCurrency]);

  const [code, setCode] = useState(() => readDeviceMemory(DISPLAY_CURRENCY_KEY, tripId));

  // Resolved against the live list rather than trusted: a currency removed
  // from the trip since this device last chose it, or a rate that has gone
  // bad, must fall back to the trip's own currency rather than strand the
  // page in something it can no longer convert to.
  const active = options.find((option) => option.code === code) ?? options[0];
  const isBase = active.code === baseCurrency;

  const select = useCallback(
    (next: string) => {
      setCode(next);
      writeDeviceMemory(DISPLAY_CURRENCY_KEY, tripId, next);
    },
    [tripId],
  );

  const format = useCallback(
    (baseMinor: number) => {
      if (isBase) return formatMoney(baseMinor, baseCurrency);
      try {
        return formatMoney(
          convertFromBaseMinor(baseMinor, baseCurrency, active.rate, active.code),
          active.code,
        );
      } catch {
        // A rate that has gone bad since the page loaded: show the real
        // number rather than nothing.
        return formatMoney(baseMinor, baseCurrency);
      }
    },
    [isBase, baseCurrency, active.rate, active.code],
  );

  return { code: active.code, isBase, rate: active.rate, format, options, select };
}
