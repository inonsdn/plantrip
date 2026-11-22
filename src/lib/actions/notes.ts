'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createSupabaseServerClient } from '../supabase/server';
import { getTripContext } from '../queries/trips';
import { MAX_BLOCKS, MAX_BLOCK_LENGTH, parseDocument, serializeDocument } from '../notes/serialize';
import { fail, friendlyError, ok, type ActionResult } from './result';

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
});

/**
 * Saves the trip's notes.
 *
 * The whole document goes at once. It is one small JSON value per trip, and
 * sending only the changed line would need a merge rule for two people typing
 * at once that nothing here can honestly provide; last write wins, visibly,
 * rather than invisibly interleaving.
 *
 * Membership is checked server side, as every other mutation does, so a link
 * to a trip somebody is not in cannot write to it.
 */
export async function saveTripNotesAction(
  input: unknown,
): Promise<ActionResult<{ updatedAt: string }>> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail('โน้ตมีรูปแบบไม่ถูกต้อง');
  const value = parsed.data;

  const context = await getTripContext(value.tripId);
  if (!context) return fail('ไม่พบทริปนี้ หรือคุณไม่มีสิทธิ์เข้าถึง');

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('trip_notes')
    .upsert(
      {
        trip_id: value.tripId,
        document: serializeDocument(parseDocument(value.document)),
        updated_by: context.currentMember.userId,
      },
      { onConflict: 'trip_id' },
    )
    .select('updated_at')
    .single();

  if (error) {
    if (error.code === 'PGRST205') {
      return fail('ยังเปิดใช้งานการบันทึกโน้ตไม่ได้ — ต้องสร้างตาราง trip_notes ก่อน');
    }
    return fail(friendlyError(error, 'บันทึกโน้ตไม่สำเร็จ'));
  }

  revalidatePath(`/trips/${value.tripId}`, 'layout');
  return ok({ updatedAt: data.updated_at });
}
