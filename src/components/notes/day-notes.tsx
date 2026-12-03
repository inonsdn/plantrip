'use client';

import { updateBlock } from '@/lib/notes/document';
import type { NoteDocument } from '@/lib/notes/types';
import { useOfflineNotes } from '@/components/offline/use-offline-notes';
import { DayNotesButton } from './day-notes-button';

/**
 * The day's notes, on the day's own page.
 *
 * Reads the trip's one document through the same offline store the notes tab
 * writes to, so a tick here is the same tick there — and, like every other
 * edit, it is written to the device before anything is sent and does not
 * depend on a network to stick.
 */
export function DayNotes({
  accountId,
  tripId,
  dayId,
  dayLabel,
  initialDocument,
  initialUpdatedAt,
  canEdit,
}: {
  accountId: string;
  tripId: string;
  dayId: string;
  dayLabel: string;
  initialDocument: NoteDocument;
  initialUpdatedAt: string | null;
  canEdit: boolean;
}) {
  const notes = useOfflineNotes(accountId, tripId, initialDocument, initialUpdatedAt);

  return (
    <DayNotesButton
      tripId={tripId}
      dayId={dayId}
      dayLabel={dayLabel}
      document={notes.document}
      canEdit={canEdit && notes.conflict === null}
      pending={notes.status.phase === 'local' || notes.status.phase === 'blocked'}
      onToggle={
        canEdit && notes.conflict === null
          ? (blockId, checked) => notes.update(updateBlock(notes.document, blockId, { checked }))
          : null
      }
    />
  );
}
