'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  CloudOff,
  Database,
  LoaderCircle,
  Redo2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import type { DayMentionChoice } from '@/lib/notes/mentions';
import type { NoteDocument } from '@/lib/notes/types';
import { useOfflineNotes, type NotesStatus } from '@/components/offline/use-offline-notes';
import { ConflictChooser } from './conflict-chooser';
import { NotesEditor } from './notes-editor';

/** Consecutive edits inside this window are one step for undo. */
const UNDO_COALESCE_MS = 700;
const HISTORY_LIMIT = 100;

export function NotesPanel({
  accountId,
  tripId,
  initialDocument,
  initialUpdatedAt,
  choices,
  canEdit,
}: {
  accountId: string;
  tripId: string;
  initialDocument: NoteDocument;
  initialUpdatedAt: string | null;
  choices: readonly DayMentionChoice[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusGroupId = searchParams.get('group');

  const notes = useOfflineNotes(accountId, tripId, initialDocument, initialUpdatedAt);

  const [history, setHistory] = useState<NoteDocument[]>([]);
  const [future, setFuture] = useState<NoteDocument[]>([]);
  const lastPush = useRef(0);

  // Arriving from a day's panel: scroll to the group that sent us here, then
  // drop the parameter so a later reload does not jump again.
  useEffect(() => {
    if (!focusGroupId) return;
    window.document.getElementById(`note-group-${focusGroupId}`)?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    });
    const timer = window.setTimeout(() => router.replace(`/trips/${tripId}/notes`), 2500);
    return () => window.clearTimeout(timer);
  }, [focusGroupId, router, tripId]);

  const change = useCallback(
    (next: NoteDocument, options?: { structural?: boolean }) => {
      const now = Date.now();
      // Typing a word is one undo step, not twelve; anything that adds or
      // removes a line is always its own.
      if (options?.structural || now - lastPush.current > UNDO_COALESCE_MS) {
        setHistory((stack) => [...stack, notes.document].slice(-HISTORY_LIMIT));
        lastPush.current = now;
      }
      setFuture([]);
      notes.update(next);
    },
    [notes],
  );

  const undo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((stack) => stack.slice(0, -1));
    setFuture((forward) => [notes.document, ...forward].slice(0, HISTORY_LIMIT));
    lastPush.current = 0;
    notes.update(previous);
  }, [history, notes]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((forward) => forward.slice(1));
    setHistory((stack) => [...stack, notes.document].slice(-HISTORY_LIMIT));
    lastPush.current = 0;
    notes.update(next);
  }, [future, notes]);

  const editable = canEdit && notes.conflict === null;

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
  }, [editable, undo, redo]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      {notes.conflict ? (
        <ConflictChooser conflict={notes.conflict} onKeep={notes.resolveConflict} />
      ) : null}

      {!canEdit ? (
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
        <SaveStatus status={notes.status} canEdit={canEdit} />
      </div>

      <NotesEditor
        document={notes.document}
        choices={choices}
        readOnly={!editable}
        onChange={change}
        focusGroupId={focusGroupId}
      />
    </div>
  );
}

function SaveStatus({ status, canEdit }: { status: NotesStatus; canEdit: boolean }) {
  if (!canEdit) return <span className="text-xs text-muted">โหมดอ่านอย่างเดียว</span>;

  switch (status.phase) {
    case 'loading':
      return <span className="text-xs text-muted">กำลังเปิด…</span>;
    case 'syncing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          กำลังซิงก์…
        </span>
      );
    case 'synced':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-positive">
          <Check aria-hidden className="size-3.5" />
          ซิงก์แล้ว
        </span>
      );
    case 'local':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
          <CloudOff aria-hidden className="size-3.5" />
          บันทึกในเครื่อง · รอซิงก์
        </span>
      );
    case 'blocked':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-accent">
          <Database aria-hidden className="size-3.5 shrink-0" />
          {status.message}
        </span>
      );
    case 'local-error':
      return (
        <span className="inline-flex items-center gap-1.5 text-right text-xs text-negative">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          {status.message}
        </span>
      );
  }
}
