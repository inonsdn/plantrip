'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { saveTripNotesAction } from '@/lib/actions/notes';
import { updateBlock } from '@/lib/notes/document';
import { serializeDocument } from '@/lib/notes/serialize';
import type { NoteDocument } from '@/lib/notes/types';
import { DayNotesButton } from './day-notes-button';

/**
 * The day's notes, on the day's own page.
 *
 * Holds the trip's document so a tick appears at once, and writes the whole
 * document back — the same document and the same action the notes tab uses, so
 * a box ticked here is ticked there and nothing has to be reconciled.
 */
export function DayNotes({
  tripId,
  dayId,
  dayLabel,
  initialDocument,
  storageReady,
  canEdit,
}: {
  tripId: string;
  dayId: string;
  dayLabel: string;
  initialDocument: NoteDocument;
  storageReady: boolean;
  canEdit: boolean;
}) {
  const { showToast } = useToast();
  const [document, setDocument] = useState(initialDocument);

  async function toggle(blockId: string, checked: boolean) {
    const previous = document;
    const next = updateBlock(document, blockId, { checked });
    setDocument(next);

    const result = await saveTripNotesAction({ tripId, document: serializeDocument(next) });
    if (!result.ok) {
      // Nothing was written, so the box goes back to what it was rather than
      // showing a tick the next reader will not see.
      setDocument(previous);
      showToast({ message: result.error, tone: 'error' });
    }
  }

  return (
    <DayNotesButton
      tripId={tripId}
      dayId={dayId}
      dayLabel={dayLabel}
      document={document}
      canEdit={canEdit}
      onToggle={canEdit && storageReady ? toggle : null}
    />
  );
}
