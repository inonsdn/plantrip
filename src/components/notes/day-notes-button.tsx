'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CloudOff, NotebookPen, SquarePen } from 'lucide-react';
import { Sheet } from '@/components/ui/sheet';
import { buttonClass } from '@/components/ui/button';
import { notesForDay } from '@/lib/notes/document';
import type { NoteDocument } from '@/lib/notes/types';

/**
 * A day's notes, read from the trip's one document.
 *
 * Nothing here is a copy. The groups are selected out of the same document the
 * notes tab edits, and a tick written here writes that document back — so the
 * two views cannot drift, which is the whole reason the day does not get a
 * notes field of its own.
 */
export function DayNotesButton({
  tripId,
  dayId,
  dayLabel,
  document: value,
  canEdit,
  pending = false,
  onToggle,
}: {
  tripId: string;
  dayId: string;
  dayLabel: string;
  document: NoteDocument;
  canEdit: boolean;
  /** True while this device holds edits the server has not taken yet. */
  pending?: boolean;
  /** Writes the trip's document back; null while notes cannot be edited. */
  onToggle: ((blockId: string, checked: boolean) => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => notesForDay(value, dayId), [value, dayId]);

  // A day with nothing written about it gets no button and no empty box.
  if (groups.length === 0) return null;

  const items = groups.flatMap((group) => group.blocks).filter((block) => block.kind === 'checklist');
  const done = items.filter((block) => block.checked).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-sm font-medium text-ink hover:bg-canvas"
      >
        <NotebookPen aria-hidden className="size-4 text-brand" />
        <span className="sr-only xs:not-sr-only">โน้ตของวันนี้</span>
        {items.length > 0 ? (
          <span className="tabular text-xs text-muted">
            {done}/{items.length}
          </span>
        ) : null}
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="โน้ตของวันนี้"
        description={dayLabel}
        size="lg"
        footer={
          <Link
            href={`/trips/${tripId}/notes?group=${groups[0].id}`}
            className={buttonClass('secondary', 'md', 'w-full')}
          >
            <SquarePen aria-hidden className="size-4" />
            แก้ไขในโน้ต
          </Link>
        }
      >
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.id} className="rounded-xl border border-brand/30 bg-brand-soft/25 p-3">
              <ul className="space-y-1.5">
                {group.blocks.map((block) =>
                  block.kind === 'checklist' ? (
                    <li key={block.id} className="flex items-start gap-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={block.checked}
                        aria-label={block.text || 'รายการเช็กลิสต์'}
                        disabled={!canEdit || onToggle === null}
                        onClick={() => onToggle?.(block.id, !block.checked)}
                        className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded border ${
                          block.checked ? 'border-brand bg-brand text-white' : 'border-line-strong bg-surface'
                        }`}
                      >
                        {block.checked ? (
                          <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-2">
                            <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        ) : null}
                      </button>
                      <span
                        className={`text-sm leading-6 [overflow-wrap:anywhere] ${
                          block.checked ? 'text-muted line-through decoration-muted/50' : 'text-ink'
                        }`}
                      >
                        {block.text}
                      </span>
                    </li>
                  ) : (
                    <li
                      key={block.id}
                      className="text-sm leading-6 text-ink [overflow-wrap:anywhere]"
                    >
                      {block.text}
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))}
          {pending ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
              <CloudOff aria-hidden className="size-3.5 shrink-0" />
              บันทึกในเครื่อง · รอซิงก์
            </p>
          ) : null}
          {onToggle === null && !pending ? (
            <p className="text-xs text-muted">ติ๊กเช็กลิสต์ไม่ได้ในโหมดอ่านอย่างเดียว</p>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}
