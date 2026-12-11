import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CurrencyToggle, ConvertedNotice } from '@/components/trip/currency-toggle';
import { useDisplayCurrency } from '@/components/trip/use-display-currency';
import type { TripCurrencyView } from '@/lib/types';

/**
 * The toggle changes how money is spelled, and nothing else.
 *
 * The figure a trip is settled on is the base-currency one; a converted view
 * is a convenience for someone standing at a counter with yen in their hand.
 * The test that matters here is the one proving the two cannot be confused.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  try {
    window.localStorage.clear();
  } catch {
    // Private mode: nothing was stored to clear.
  }
});

const CURRENCIES: TripCurrencyView[] = [
  { code: 'THB', rate: '1' },
  { code: 'JPY', rate: '0.24' },
  { code: 'KRW', rate: '0.025' },
];

/** What the panel does: hold base minor units, show them through the hook. */
function Harness({
  tripId = 'trip-1',
  currencies = CURRENCIES,
  baseMinor = 108000,
  onRecord,
}: {
  tripId?: string;
  currencies?: TripCurrencyView[];
  baseMinor?: number;
  /** Stands in for "โอนแล้ว": whatever the panel would send to the server. */
  onRecord?: (amountMinor: number, currency: string) => void;
}) {
  const display = useDisplayCurrency(tripId, 'THB', currencies);
  return (
    <div>
      <CurrencyToggle display={display} />
      <ConvertedNotice display={display} baseCurrency="THB" />
      <p data-testid="amount">{display.format(baseMinor)}</p>
      <p data-testid="code">{display.code}</p>
      <button type="button" onClick={() => onRecord?.(baseMinor, 'THB')}>
        โอนแล้ว
      </button>
    </div>
  );
}

async function mount(props: Parameters<typeof Harness>[0] = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Harness {...props} />);
  });

  const text = (id: string) => host!.querySelector(`[data-testid="${id}"]`)?.textContent ?? '';
  const toggles = () => [...host!.querySelectorAll('[aria-pressed]')] as HTMLButtonElement[];
  return {
    amount: () => text('amount'),
    code: () => text('code'),
    toggles,
    pick: async (currency: string) => {
      const button = toggles().find((entry) => entry.textContent === currency)!;
      await act(async () => button.click());
    },
    body: () => host!.textContent ?? '',
  };
}

describe('switching the currency', () => {
  it('starts in the trip currency', async () => {
    const view = await mount();
    expect(view.code()).toBe('THB');
    expect(view.amount()).toBe('฿1,080.00');
  });

  it('rewrites the figure at that currency’s rate', async () => {
    const view = await mount();
    await view.pick('JPY');
    expect(view.amount()).toBe('¥4,500');

    await view.pick('KRW');
    expect(view.amount()).toBe('₩43,200');
  });

  it('comes back to the trip currency', async () => {
    const view = await mount();
    await view.pick('JPY');
    await view.pick('THB');
    expect(view.amount()).toBe('฿1,080.00');
  });

  it('marks which one is showing', async () => {
    const view = await mount();
    await view.pick('JPY');
    const pressed = view.toggles().filter((button) => button.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((button) => button.textContent)).toEqual(['JPY']);
  });
});

describe('what the converted view admits to', () => {
  it('says nothing extra while the trip currency is showing', async () => {
    const view = await mount();
    expect(view.body()).not.toContain('โดยประมาณ');
  });

  it('says it is approximate, names the rate, and names what is recorded', async () => {
    const view = await mount();
    await view.pick('JPY');

    const text = view.body();
    expect(text).toContain('โดยประมาณ');
    expect(text).toContain('1 JPY = 0.24 THB');
    expect(text).toContain('ยอดที่ระบบบันทึกยังเป็น THB');
  });
});

describe('what the toggle must never touch', () => {
  it('records the base amount whichever currency is on screen', async () => {
    const onRecord = vi.fn();
    const view = await mount({ onRecord });

    await view.pick('JPY');
    expect(view.amount()).toBe('¥4,500');

    await act(async () => {
      [...host!.querySelectorAll('button')].find((b) => b.textContent === 'โอนแล้ว')!.click();
    });
    // Not 4500, and not JPY: the trip is settled in its own currency.
    expect(onRecord).toHaveBeenCalledWith(108000, 'THB');
  });
});

describe('which currencies are offered', () => {
  it('hides itself when the trip only has its own currency', async () => {
    const view = await mount({ currencies: [{ code: 'THB', rate: '1' }] });
    expect(view.toggles()).toHaveLength(0);
  });

  it('leaves out a currency whose rate cannot be divided by', async () => {
    const view = await mount({
      currencies: [
        { code: 'THB', rate: '1' },
        { code: 'JPY', rate: '0.24' },
        { code: 'XXX', rate: '0' },
        { code: 'YYY', rate: 'ไม่ใช่ตัวเลข' },
      ],
    });
    expect(view.toggles().map((button) => button.textContent)).toEqual(['THB', 'JPY']);
  });

  it('puts the trip currency first', async () => {
    const view = await mount();
    expect(view.toggles()[0].textContent).toBe('THB');
  });
});

describe('remembering the choice', () => {
  it('is still showing the same currency next time', async () => {
    const first = await mount();
    await first.pick('JPY');
    root?.unmount();
    host?.remove();

    const second = await mount();
    expect(second.code()).toBe('JPY');
    expect(second.amount()).toBe('¥4,500');
  });

  it('keeps each trip’s choice to itself', async () => {
    const first = await mount({ tripId: 'trip-1' });
    await first.pick('JPY');
    root?.unmount();
    host?.remove();

    const other = await mount({ tripId: 'trip-2' });
    expect(other.code()).toBe('THB');
  });

  it('falls back to the trip currency when the remembered one is gone', async () => {
    const first = await mount();
    await first.pick('KRW');
    root?.unmount();
    host?.remove();

    // KRW has since been removed from the trip.
    const second = await mount({
      currencies: [
        { code: 'THB', rate: '1' },
        { code: 'JPY', rate: '0.24' },
      ],
    });
    expect(second.code()).toBe('THB');
    expect(second.amount()).toBe('฿1,080.00');
  });
});
