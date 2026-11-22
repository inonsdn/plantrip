'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { DayMentionChoice } from '@/lib/notes/mentions';
import { filterDayMentions } from '@/lib/notes/mentions';

/**
 * The list of days that opens on "@".
 *
 * Choosing is the only thing that creates a reference. Dismissing it — Escape,
 * a space, a tap outside — leaves the "@" as the ordinary character it was.
 */
export function DayMentionMenu({
  choices,
  query,
  active,
  onPick,
  onDismiss,
}: {
  choices: readonly DayMentionChoice[];
  query: string;
  /** Index into the filtered list, owned by the caller so the textarea can move it. */
  active: number;
  onPick: (choice: DayMentionChoice) => void;
  onDismiss: () => void;
}) {
  const results = useMemo(() => filterDayMentions(choices, query), [choices, query]);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, results.length]);

  if (results.length === 0) {
    return (
      <div className="absolute left-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-3 shadow-lg shadow-ink/10">
        <p className="text-xs text-muted">ไม่พบวันที่ตรงกับ “{query}” ในทริปนี้</p>
      </div>
    );
  }

  return (
    <div className="absolute left-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-lg shadow-ink/10">
      <ul ref={listRef} role="listbox" aria-label="เลือกวันในทริป" className="max-h-60 overflow-y-auto py-1">
        {results.map((choice, index) => (
          <li key={choice.id}>
            <button
              type="button"
              role="option"
              aria-selected={index === active}
              data-active={index === active}
              // The textarea keeps focus so typing can keep filtering, so the
              // press has to happen before focus moves anywhere.
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(choice);
              }}
              onTouchStart={(event) => {
                event.preventDefault();
                onPick(choice);
              }}
              className={`flex min-h-11 w-full items-center px-3 text-left text-sm ${
                index === active ? 'bg-brand-soft text-brand-strong' : 'text-ink hover:bg-canvas'
              }`}
            >
              {choice.label}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onMouseDown={(event) => {
          event.preventDefault();
          onDismiss();
        }}
        className="block w-full border-t border-line px-3 py-2 text-left text-xs text-muted hover:bg-canvas"
      >
        ยกเลิก — ปล่อย “@” ไว้เป็นข้อความธรรมดา
      </button>
    </div>
  );
}

/** The results the menu is showing, so the caller's arrow keys agree with it. */
export function mentionResults(
  choices: readonly DayMentionChoice[],
  query: string,
): DayMentionChoice[] {
  return filterDayMentions(choices, query);
}
