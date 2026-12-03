import { notFound } from 'next/navigation';
import { NotesPanel } from '@/components/notes/notes-panel';
import { getTripContext } from '@/lib/queries/trips';
import { getItinerary } from '@/lib/queries/itinerary';
import { getTripNotes } from '@/lib/queries/notes';
import { dayMentionChoices } from '@/lib/notes/mentions';

export const metadata = { title: 'โน้ต & เช็กลิสต์' };

export default async function TripNotesPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const context = await getTripContext(tripId);
  if (!context) notFound();

  const [notes, days] = await Promise.all([getTripNotes(tripId), getItinerary(tripId)]);

  return (
    <NotesPanel
      accountId={context.currentMember.userId ?? context.trip.ownerId}
      tripId={tripId}
      initialDocument={notes.document}
      initialUpdatedAt={notes.updatedAt}
      // Every active member of a trip may edit it today; the flag is here so a
      // read-only role would turn the tab read-only without touching this page.
      canEdit
      choices={dayMentionChoices(
        days.map((day, index) => ({ id: day.id, localDate: day.localDate, index: index + 1 })),
      )}
    />
  );
}
