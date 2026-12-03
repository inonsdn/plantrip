'use client';

import { GitCompareArrows } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { StoredConflict } from '@/lib/offline/types';
import type { NoteDocument } from '@/lib/notes/types';

/**
 * Both versions of a document that could not be reconciled.
 *
 * Neither is applied until somebody picks one. The lines that actually
 * disagree are marked, because the two columns are otherwise mostly identical
 * and the difference is the only thing worth reading.
 */
export function ConflictChooser({
  conflict,
  onKeep,
}: {
  conflict: StoredConflict;
  onKeep: (keep: 'local' | 'remote') => void;
}) {
  const collided = new Set(conflict.blockIds);

  return (
    <section
      role="alert"
      className="space-y-3 rounded-xl border border-accent/40 bg-accent-soft px-4 py-3"
    >
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <GitCompareArrows aria-hidden className="size-4 shrink-0 text-accent" />
          โน้ตนี้ถูกแก้จากอีกเครื่องด้วย
        </p>
        <p className="mt-1 text-xs leading-5 text-ink-soft">
          ส่วนที่ไม่ชนกันรวมให้แล้ว แต่บรรทัดที่แก้ทั้งสองฝั่งเลือกแทนกันไม่ได้
          เลือกฉบับที่จะใช้ — อีกฉบับจะถูกแทนที่ ยังไม่มีอะไรถูกเขียนทับจนกว่าคุณจะเลือก
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Version title="ฉบับในเครื่องนี้" document={conflict.local} collided={collided} />
        <Version title="ฉบับบนเซิร์ฟเวอร์" document={conflict.remote} collided={collided} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => onKeep('local')}>
          ใช้ฉบับในเครื่องนี้
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => onKeep('remote')}>
          ใช้ฉบับบนเซิร์ฟเวอร์
        </Button>
      </div>
    </section>
  );
}

function Version({
  title,
  document,
  collided,
}: {
  title: string;
  document: NoteDocument;
  collided: Set<string>;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-2">
      <p className="mb-1 text-xs font-semibold text-muted">{title}</p>
      <ul className="max-h-48 space-y-0.5 overflow-y-auto">
        {document.blocks.map((block) => (
          <li
            key={block.id}
            className={`truncate rounded px-1 text-xs leading-5 ${
              collided.has(block.id) ? 'bg-accent-soft font-medium text-accent' : 'text-ink-soft'
            }`}
          >
            {block.kind === 'checklist' ? (block.checked ? '☑ ' : '☐ ') : ''}
            {block.text || ' '}
          </li>
        ))}
      </ul>
    </div>
  );
}
