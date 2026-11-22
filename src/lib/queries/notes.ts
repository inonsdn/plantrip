import 'server-only';
import { cache } from 'react';
import { createSupabaseServerClient } from '../supabase/server';
import { emptyDocument } from '../notes/document';
import { parseDocument } from '../notes/serialize';
import type { NoteDocument } from '../notes/types';

/**
 * PostgREST's answer when a table is not in its schema cache — which is what
 * it says when the table does not exist. It is the difference between "this
 * trip has no notes yet" and "this feature has no storage yet", and the tab
 * has to tell a reader which of the two it is looking at.
 */
const TABLE_MISSING = 'PGRST205';

export interface TripNotes {
  document: NoteDocument;
  /** False while the table has not been created; nothing can be saved. */
  storageReady: boolean;
  /** Last save, for the "บันทึกเมื่อ …" line. Null if never saved. */
  updatedAt: string | null;
}

export const getTripNotes = cache(async function getTripNotes(
  tripId: string,
): Promise<TripNotes> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('trip_notes')
    .select('document, updated_at')
    .eq('trip_id', tripId)
    .maybeSingle();

  if (error) {
    if (error.code === TABLE_MISSING) {
      return { document: emptyDocument(), storageReady: false, updatedAt: null };
    }
    throw new Error(error.message);
  }

  return {
    document: data ? parseDocument(data.document) : emptyDocument(),
    storageReady: true,
    updatedAt: data?.updated_at ?? null,
  };
});
