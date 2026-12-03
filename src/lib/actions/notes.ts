'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createSupabaseServerClient } from '../supabase/server';
import { getTripContext } from '../queries/trips';
import { MAX_BLOCKS, MAX_BLOCK_LENGTH, parseDocument, serializeDocument } from '../notes/serialize';
import type { NoteDocument } from '../notes/types';
import { friendlyError } from './result';

const blockSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(['text', 'checklist']),
  text: z.string().max(MAX_BLOCK_LENGTH),
  checked: z.boolean(),
  dayId: z.string().uuid().nullable(),
});

const saveSchema = z.object({
  tripId: z.string().uuid(),
  document: z.object({
    version: z.literal(1),
    blocks: z.array(blockSchema).max(MAX_BLOCKS),
  }),
  /**
   * The server version this edit was made against. Null means "there was
   * nothing when I started". Omitted means "write it regardless", which only
   * a person resolving a conflict by hand ever asks for.
   */
  baseUpdatedAt: z.string().nullable().optional(),
});

/**
 * Richer than ActionResult on purpose: the caller is a sync loop, and the
 * difference between "no table", "signed out" and "somebody else wrote first"
 * decides whether the queue waits, holds, or turns into a question.
 */
export type SaveNotesResult =
  | { ok: true; updatedAt: string }
  | {
      ok: false;
      reason: 'storage-missing' | 'unauthorized' | 'stale' | 'failed';
      error: string;
      remote?: NoteDocument;
      remoteUpdatedAt?: string | null;
    };

/** PostgREST: the table, and the function, are not in its schema cache. */
const TABLE_MISSING = 'PGRST205';
const FUNCTION_MISSING = 'PGRST202';
/** What save_trip_notes raises when the caller's base is not the current row. */
const STALE = 'P0004';

/**
 * Saves the trip's notes, refusing to write over a version the caller has not
 * seen.
 *
 * The whole document goes at once: it is one small value per trip, and sending
 * only the changed line would need a merge rule for two people typing at once
 * that the server cannot honestly provide. The merge happens on the device,
 * where both versions are available — and where, when it cannot be made
 * cleanly, there is somebody to ask.
 *
 * Writing goes through a database function rather than a read followed by an
 * upsert: between those two statements another device can land a write, and
 * the check would pass for a version that no longer exists.
 */
export async function saveTripNotesAction(input: unknown): Promise<SaveNotesResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: 'failed', error: 'โน้ตมีรูปแบบไม่ถูกต้อง' };
  }
  const value = parsed.data;

  const context = await getTripContext(value.tripId);
  if (!context) {
    return {
      ok: false,
      reason: 'unauthorized',
      error: 'ไม่พบทริปนี้ หรือคุณไม่มีสิทธิ์เข้าถึง',
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('save_trip_notes', {
    p_trip_id: value.tripId,
    p_document: serializeDocument(parseDocument(value.document)),
    p_base_updated_at: value.baseUpdatedAt ?? null,
    p_force: value.baseUpdatedAt === undefined,
  });

  if (error) {
    if (error.code === TABLE_MISSING || error.code === FUNCTION_MISSING) {
      return {
        ok: false,
        reason: 'storage-missing',
        error: 'เซิร์ฟเวอร์ยังไม่มีที่เก็บโน้ต — การแก้ไขถูกเก็บไว้ในเครื่องแล้ว',
      };
    }
    if (error.code === 'PGRST301') {
      return { ok: false, reason: 'unauthorized', error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' };
    }
    if (error.code === STALE) {
      const { data: current } = await supabase
        .from('trip_notes')
        .select('document, updated_at')
        .eq('trip_id', value.tripId)
        .maybeSingle();
      return {
        ok: false,
        reason: 'stale',
        error: 'โน้ตนี้ถูกแก้จากเครื่องอื่นระหว่างที่คุณออฟไลน์',
        remote: current ? parseDocument(current.document) : undefined,
        remoteUpdatedAt: current?.updated_at ?? null,
      };
    }
    return { ok: false, reason: 'failed', error: friendlyError(error, 'บันทึกโน้ตไม่สำเร็จ') };
  }

  revalidatePath(`/trips/${value.tripId}`, 'layout');
  return { ok: true, updatedAt: data as string };
}
