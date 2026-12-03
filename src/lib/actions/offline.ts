'use server';

import { z } from 'zod';
import { getTripContext } from '../queries/trips';
import { getItinerary } from '../queries/itinerary';
import { getTripNotes } from '../queries/notes';
import type { NoteDocument } from '../notes/types';
import type { OfflineDay } from '../offline/types';

export interface TripSnapshotPayload {
  tripId: string;
  name: string;
  destination: string;
  startDate: string | null;
  endDate: string | null;
  days: OfflineDay[];
  canEdit: boolean;
  document: NoteDocument;
  documentUpdatedAt: string | null;
}

/**
 * Everything a device needs to show this trip with no network.
 *
 * Gathered on the server in one call so pressing the button cannot half
 * succeed across three round trips, and so the same membership check that
 * guards every other read guards this one.
 */
export async function tripSnapshotAction(
  input: unknown,
): Promise<{ ok: true; data: TripSnapshotPayload } | { ok: false; error: string }> {
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: 'คำขอไม่ถูกต้อง' };

  const context = await getTripContext(parsed.data.tripId);
  if (!context) return { ok: false, error: 'ไม่พบทริปนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' };

  const [days, notes] = await Promise.all([
    getItinerary(parsed.data.tripId),
    getTripNotes(parsed.data.tripId),
  ]);

  return {
    ok: true,
    data: {
      tripId: context.trip.id,
      name: context.trip.name,
      destination: context.trip.destination,
      startDate: context.trip.startDate,
      endDate: context.trip.endDate,
      days: days.map((day, index) => ({ id: day.id, localDate: day.localDate, index: index + 1 })),
      // Every active member may write today. The flag travels with the trip so
      // the device does not have to guess while it is offline.
      canEdit: true,
      document: notes.document,
      documentUpdatedAt: notes.updatedAt,
    },
  };
}
