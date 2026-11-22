'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Database, LoaderCircle, Redo2, TriangleAlert, Undo2 } from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import { saveTripNotesAction } from '@/lib/actions/notes';
import { serializeDocument, sameDocument } from '@/lib/notes/serialize';
import type { DayMentionChoice } from '@/lib/notes/mentions';
import type { NoteDocument } from '@/lib/notes/types';
import { NotesEditor } from './notes-editor';

type SaveState =
  | { phase: 'clean' }
  | { phase: 'dirty' }
  | { phase: 'saving' }
  | { phase: 'saved' }
  | { phase: 'error'; message: string };

const SAVE_AFTER_MS = 1200;
/** Consecutive edits inside this window are one step for undo. */
const UNDO_COALESCE_MS = 700;
const HISTORY_LIMIT = 100;

export function NotesPanel({
  tripId,
  initialDocument,
  choices,
  storageReady,
  canEdit,
}: {
  tripId: string;
  initialDocument: NoteDocument;
  choices: readonly DayMentionChoice[];
  /** False while the trip_notes table does not exist; see queries/notes.ts. */
  storageReady: boolean;
  canEdit: boolean;
}) {
  const { showToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusGroupId = searchParams.get('group');

  const [document, setDocument] = useState(initialDocument);
  const [save, setSave] = useState<SaveState>({ phase: 'clean' });
  const [history, setHistory] = useState<NoteDocument[]>([]);
  const [future, setFuture] = useState<NoteDocument[]>([]);

  const lastPush = useRef(0);
  const saved = useRef(initialDocument);
  const editable = canEdit && storageReady;

  // Arriving from a day's panel: scroll to the group that sent us here, then
  // drop the parameter so a later reload does not jump again.
  useEffect(() => {
    if (!focusGroupId) return;
    const element = window.document.getElementById(`note-group-${focusGroupId}`);
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const timer = window.setTimeout(() => router.replace(`/trips/${tripId}/notes`), 2500);
    return () => window.clearTimeout(timer);
  }, [focusGroupId, router, tripId]);

  const change = useCallback(
    (next: NoteDocument, options?: { structural?: boolean }) => {
      setDocument((current) => {
        const now = Date.now();
        // Typing a word is one undo step, not twelve; anything that adds or
        // removes a line is always its own.
        if (options?.structural || now - lastPush.current > UNDO_COALESCE_MS) {
          setHistory((stack) => [...stack, current].slice(-HISTORY_LIMIT));
          lastPush.current = now;
        }
        setFuture([]);
        return next;
      });
      setSave({ phase: 'dirty' });
    },
    [],
  );

  function undo() {
    setHistory((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setFuture((forward) => [document, ...forward].slice(0, HISTORY_LIMIT));
      setDocument(previous);
      setSave({ phase: 'dirty' });
      lastPush.current = 0;
      return stack.slice(0, -1);
    });
  }

  function redo() {
    setFuture((forward) => {
      if (forward.length === 0) return forward;
      setHistory((stack) => [...stack, document].slice(-HISTORY_LIMIT));
      setDocument(forward[0]);
      setSave({ phase: 'dirty' });
      lastPush.current = 0;
      return forward.slice(1);
    });
  }

  useEffect(() => {
    if (!editable) return;
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // No dependency list on purpose: undo and redo read the current document
    // and stacks, and re-binding each render is cheaper than the bugs a stale
    // closure over them would cause.
  });

  // Autosave. Nothing is sent while the table does not exist, so the tab can
  // never show "บันทึกแล้ว" over a document that lives only in this browser.
  useEffect(() => {
    if (!editable || save.phase !== 'dirty') return;
    if (sameDocument(document, saved.current)) {
      setSave({ phase: 'clean' });
      return;
    }

    const timer = window.setTimeout(async () => {
      const sending = document;
      setSave({ phase: 'saving' });
      const result = await saveTripNotesAction({
        tripId,
        document: serializeDocument(sending),
      });
      if (result.ok) {
        saved.current = sending;
        setSave({ phase: 'saved' });
      } else {
        setSave({ phase: 'error', message: result.error });
        showToast({ message: result.error, tone: 'error' });
      }
    }, SAVE_AFTER_MS);

    return () => window.clearTimeout(timer);
  }, [document, save.phase, editable, tripId, showToast]);

  // Leaving with something unsent is worth one browser prompt.
  useEffect(() => {
    if (!editable) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (save.phase === 'dirty' || save.phase === 'saving') event.preventDefault();
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editable, save.phase]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      {!storageReady ? (
        <div role="alert" className="rounded-xl border border-accent/40 bg-accent-soft px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Database aria-hidden className="size-4 shrink-0 text-accent" />
            ยังบันทึกโน้ตไม่ได้
          </p>
          <p className="mt-1 text-xs leading-5 text-ink-soft">
            ฐานข้อมูลยังไม่มีที่เก็บโน้ตของทริป แท็บนี้จึงเปิดอ่านได้อย่างเดียว
            ไม่มีอะไรถูกบันทึก และจะไม่แสดงว่าบันทึกสำเร็จ
            <span className="mt-1 block">
              เปิดใช้งานได้โดยย้าย{' '}
              <code className="rounded bg-surface px-1 py-0.5 text-[11px]">
                supabase/proposed/20240101002100_trip_notes.sql
              </code>{' '}
              ไปที่ <code className="rounded bg-surface px-1 py-0.5 text-[11px]">supabase/migrations/</code>{' '}
              แล้วรัน — หลังจากนั้นแท็บนี้จะใช้งานได้ทันทีโดยไม่ต้องแก้โค้ด
            </span>
          </p>
        </div>
      ) : null}

      {storageReady && !canEdit ? (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
          คุณดูโน้ตนี้ได้อย่างเดียว
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={!editable || history.length === 0}
            aria-label="เลิกทำ"
            className="inline-flex size-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-canvas disabled:text-muted"
          >
            <Undo2 aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!editable || future.length === 0}
            aria-label="ทำซ้ำ"
            className="inline-flex size-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-canvas disabled:text-muted"
          >
            <Redo2 aria-hidden className="size-4" />
          </button>
        </div>
        <SaveStatus state={save} enabled={editable} />
      </div>

      <NotesEditor
        document={document}
        choices={choices}
        readOnly={!editable}
        onChange={change}
        focusGroupId={focusGroupId}
      />
    </div>
  );
}

function SaveStatus({ state, enabled }: { state: SaveState; enabled: boolean }) {
  if (!enabled) return <span className="text-xs text-muted">โหมดอ่านอย่างเดียว</span>;

  if (state.phase === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        กำลังบันทึก…
      </span>
    );
  }
  if (state.phase === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-positive">
        <Check aria-hidden className="size-3.5" />
        บันทึกแล้ว
      </span>
    );
  }
  if (state.phase === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-negative">
        <TriangleAlert aria-hidden className="size-3.5" />
        บันทึกไม่สำเร็จ
      </span>
    );
  }
  if (state.phase === 'dirty') {
    return <span className="text-xs text-muted">ยังไม่ได้บันทึก</span>;
  }
  return <span className="text-xs text-muted" />;
}
