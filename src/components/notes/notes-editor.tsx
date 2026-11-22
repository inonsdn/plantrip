'use client';

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, ListChecks, X } from 'lucide-react';
import {
  blocksFromText,
  clearMention,
  confirmMention,
  dayScopes,
  groupDocument,
  insertBlocksAt,
  mergeWithPrevious,
  splitBlock,
  toggleChecklist,
  updateBlock,
} from '@/lib/notes/document';
import { activeMentionQuery, type DayMentionChoice } from '@/lib/notes/mentions';
import type { NoteDocument } from '@/lib/notes/types';
import { DayMentionMenu, mentionResults } from './day-mention-menu';

interface Mention {
  blockId: string;
  start: number;
  end: number;
  query: string;
}

/** Where the caret should land once React has drawn a structural change. */
interface PendingFocus {
  blockId: string;
  caret: number;
}

export interface NotesEditorProps {
  document: NoteDocument;
  choices: readonly DayMentionChoice[];
  readOnly: boolean;
  onChange: (next: NoteDocument, options?: { structural?: boolean }) => void;
  /** Scrolled to and highlighted once, when arriving from a day's panel. */
  focusGroupId?: string | null;
}

/**
 * A block editor, not a rich-text one.
 *
 * `contenteditable` would have to be taught the difference between an empty
 * paragraph and a soft line break, and taught it identically in a Thai IME, on
 * an Android keyboard whose Enter key is a different key, and in a paste from
 * another app. Here a line is a `<textarea>` and Enter is handled by this
 * file, so the difference the scoping rules depend on — a blank line versus a
 * wrapped one — is not a rendering detail that can vary by device: a blank
 * line is a block with no text, and wrapping is never a block at all.
 */
export function NotesEditor({
  document: value,
  choices,
  readOnly,
  onChange,
  focusGroupId,
}: NotesEditorProps) {
  const fields = useRef(new Map<string, HTMLTextAreaElement>());
  // Where to put the caret once React has drawn the rows an edit created. A
  // ref, not state: it is an instruction to carry out after the render the
  // edit already causes, not something anything renders from.
  const pending = useRef<PendingFocus | null>(null);
  const [mention, setMention] = useState<Mention | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const scopes = useMemo(() => dayScopes(value), [value]);
  const groups = useMemo(() => groupDocument(value), [value]);
  const groupStarts = useMemo(
    () => new Map(groups.map((group) => [group.blocks[0]?.id, group])),
    [groups],
  );
  const byDayId = useMemo(() => new Map(choices.map((choice) => [choice.id, choice])), [choices]);

  const results = useMemo(
    () => (mention ? mentionResults(choices, mention.query) : []),
    [choices, mention],
  );

  // Runs after every render, which is when the rows an edit created exist.
  useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    const field = fields.current.get(target.blockId);
    if (!field) return;
    field.focus();
    field.setSelectionRange(target.caret, target.caret);
  });

  const grow = useCallback((field: HTMLTextAreaElement | null) => {
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, []);

  const register = useCallback(
    (blockId: string, field: HTMLTextAreaElement | null) => {
      if (field) {
        fields.current.set(blockId, field);
        grow(field);
      } else {
        fields.current.delete(blockId);
      }
    },
    [grow],
  );

  /** Immediate: used where no edit happens, so no render is coming. */
  function focusField(blockId: string, caret: number) {
    const field = fields.current.get(blockId);
    if (!field) return;
    field.focus();
    field.setSelectionRange(caret, caret);
  }

  function closeMention() {
    setMention(null);
    setActiveIndex(0);
  }

  function pick(choice: DayMentionChoice) {
    if (!mention) return;
    const result = confirmMention(value, mention.blockId, mention.start, mention.end, choice.id);
    closeMention();
    onChange(result.document, { structural: true });
    pending.current = { blockId: result.focusBlockId, caret: result.caret };
  }

  function handleInput(blockId: string, field: HTMLTextAreaElement) {
    grow(field);
    onChange(updateBlock(value, blockId, { text: field.value }));

    const found = activeMentionQuery(field.value, field.selectionStart ?? 0);
    if (found === null) {
      if (mention) closeMention();
      return;
    }
    setMention({ blockId, ...found });
    setActiveIndex(0);
  }

  function handleKeyDown(blockId: string, event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const field = event.currentTarget;

    if (mention && mention.blockId === blockId && results.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % results.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + results.length) % results.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const choice = results[Math.min(activeIndex, results.length - 1)];
        if (choice) pick(choice);
        return;
      }
    }

    if (mention && event.key === 'Escape') {
      event.preventDefault();
      closeMention();
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      // One Enter, one new line, on every device. Shift+Enter is left to the
      // textarea so a hard wrap inside one line is still possible.
      event.preventDefault();
      const result = splitBlock(value, blockId, field.selectionStart ?? field.value.length);
      closeMention();
      onChange(result.document, { structural: true });
      pending.current = { blockId: result.newBlockId, caret: 0 };
      return;
    }

    if (event.key === 'Backspace' && field.selectionStart === 0 && field.selectionEnd === 0) {
      const result = mergeWithPrevious(value, blockId);
      if (!result) return;
      event.preventDefault();
      onChange(result.document, { structural: true });
      pending.current = { blockId: result.focusBlockId, caret: result.caret };
      return;
    }

    if (event.key === 'ArrowUp' && field.selectionStart === 0) {
      const index = value.blocks.findIndex((block) => block.id === blockId);
      const previous = value.blocks[index - 1];
      if (!previous) return;
      event.preventDefault();
      focusField(previous.id, previous.text.length);
      return;
    }

    if (event.key === 'ArrowDown' && field.selectionStart === field.value.length) {
      const index = value.blocks.findIndex((block) => block.id === blockId);
      const next = value.blocks[index + 1];
      if (!next) return;
      event.preventDefault();
      focusField(next.id, 0);
    }
  }

  function handlePaste(blockId: string, event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('\n')) return;
    event.preventDefault();
    const field = event.currentTarget;
    const result = insertBlocksAt(
      value,
      blockId,
      field.selectionStart ?? field.value.length,
      blocksFromText(text),
    );
    closeMention();
    onChange(result.document, { structural: true });
    pending.current = { blockId: result.focusBlockId, caret: result.caret };
  }

  /** Inserts "@" for anyone reaching for the toolbar instead of the keyboard. */
  function openMentionFromToolbar() {
    const blockId = focusedId ?? value.blocks[value.blocks.length - 1]?.id;
    if (!blockId) return;
    const block = value.blocks.find((candidate) => candidate.id === blockId);
    if (!block) return;
    const needsSpace = block.text !== '' && !/\s$/.test(block.text);
    const text = `${block.text}${needsSpace ? ' ' : ''}@`;
    onChange(updateBlock(value, blockId, { text }), { structural: true });
    pending.current = { blockId, caret: text.length };
    setMention({ blockId, start: text.length - 1, end: text.length, query: '' });
    setActiveIndex(0);
  }

  return (
    <div className="space-y-2">
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => focusedId && onChange(toggleChecklist(value, focusedId), { structural: true })}
            disabled={focusedId === null}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-canvas disabled:text-muted"
          >
            <ListChecks aria-hidden className="size-4" />
            เช็กลิสต์
          </button>
          <button
            type="button"
            onClick={openMentionFromToolbar}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-canvas"
          >
            <CalendarPlus aria-hidden className="size-4" />
            อ้างอิงวัน
          </button>
          <p className="text-xs text-muted">พิมพ์ @ เพื่อเลือกวัน · เว้นบรรทัดว่างเพื่อจบกลุ่ม</p>
        </div>
      )}

      <div className="rounded-xl border border-line bg-surface px-2 py-2 sm:px-3">
        {value.blocks.map((block) => {
          const scope = scopes.get(block.id) ?? null;
          const group = groupStarts.get(block.id);
          const opensGroup = block.dayId !== null;
          const choice = block.dayId === null ? undefined : byDayId.get(block.dayId);
          const highlighted = focusGroupId !== null && group?.id === focusGroupId;

          return (
            <div
              key={block.id}
              id={`note-group-${block.id}`}
              data-day-id={scope ?? undefined}
              // The group's edge, drawn down the side of every line in it, so
              // which lines belong to the day is visible while typing rather
              // than only once the day's own panel is opened.
              className={`relative flex items-start gap-2 border-l-2 pl-2 transition-colors ${
                scope === null ? 'border-transparent' : 'border-brand/50 bg-brand-soft/25'
              } ${highlighted ? 'ring-2 ring-brand' : ''} ${opensGroup ? 'mt-2 rounded-t-lg pt-1' : ''}`}
            >
              {block.kind === 'checklist' ? (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={block.checked}
                  aria-label={block.text || 'รายการเช็กลิสต์'}
                  disabled={readOnly}
                  onClick={() => onChange(updateBlock(value, block.id, { checked: !block.checked }))}
                  className={`mt-1.5 inline-flex size-5 shrink-0 items-center justify-center rounded border text-white ${
                    block.checked ? 'border-brand bg-brand' : 'border-line-strong bg-surface'
                  } ${readOnly ? '' : 'hover:border-brand'}`}
                >
                  {block.checked ? (
                    <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-2">
                      <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </button>
              ) : null}

              {choice ? (
                <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                  @{choice.chip}
                  {readOnly ? null : (
                    <button
                      type="button"
                      aria-label={`เอาการอ้างอิง ${choice.chip} ออก`}
                      onClick={() => onChange(clearMention(value, block.id), { structural: true })}
                      className="-mr-0.5 rounded-full p-0.5 hover:bg-white/25"
                    >
                      <X aria-hidden className="size-3" />
                    </button>
                  )}
                </span>
              ) : block.dayId !== null ? (
                // The day is gone from the trip. The words stay exactly where
                // they are: moving them to a neighbouring day would be a guess.
                <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-negative-soft px-2 py-0.5 text-xs font-semibold text-negative">
                  วันที่ถูกลบแล้ว
                  {readOnly ? null : (
                    <button
                      type="button"
                      aria-label="เอาการอ้างอิงที่ใช้ไม่ได้ออก"
                      onClick={() => onChange(clearMention(value, block.id), { structural: true })}
                      className="-mr-0.5 rounded-full p-0.5 hover:bg-negative/20"
                    >
                      <X aria-hidden className="size-3" />
                    </button>
                  )}
                </span>
              ) : null}

              <div className="relative min-w-0 flex-1">
                <textarea
                  ref={(field) => register(block.id, field)}
                  value={block.text}
                  readOnly={readOnly}
                  rows={1}
                  aria-label={opensGroup ? `โน้ตของ ${choice?.chip ?? 'วันที่ถูกลบแล้ว'}` : 'บรรทัดโน้ต'}
                  onChange={(event) => handleInput(block.id, event.currentTarget)}
                  onKeyDown={(event) => handleKeyDown(block.id, event)}
                  onPaste={(event) => handlePaste(block.id, event)}
                  onFocus={() => setFocusedId(block.id)}
                  onBlur={() => {
                    // A tap on the menu fires blur first; the menu's own
                    // handler has already run by then if it was a choice.
                    window.setTimeout(() => setMention((current) => (current?.blockId === block.id ? null : current)), 0);
                  }}
                  className={`w-full resize-none bg-transparent py-1 text-[15px] leading-6 outline-none [overflow-wrap:anywhere] ${
                    block.kind === 'checklist' && block.checked
                      ? 'text-muted line-through decoration-muted/50'
                      : 'text-ink'
                  }`}
                />
                {mention && mention.blockId === block.id ? (
                  <DayMentionMenu
                    choices={choices}
                    query={mention.query}
                    active={Math.min(activeIndex, Math.max(results.length - 1, 0))}
                    onPick={pick}
                    onDismiss={closeMention}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
