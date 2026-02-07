/**
 * Text editing mode input handler.
 */

import type { InputEvent, EditorState, Span, TextElement } from '../types.js';
import type { InputContext } from './router.js';
import { getSelectedElement, updateElement } from '../core/state.js';
import { SetTextContentCommand } from '../core/commands/text.js';
import { normalizeSpans, insertCharAtOffset, deleteCharAtOffset, toggleFormatOnRange, flattenSpansLength } from '../text/spans.js';

export function handleTextEditInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
): EditorState {
  if (!state.textEditState) return { ...state, mode: 'normal' };

  const el = getSelectedElement(state) as TextElement | null;
  if (!el || el.type !== 'text') return { ...state, mode: 'normal', textEditState: null };

  const tes = state.textEditState;
  const cursor = tes.cursor;

  if (event.type === 'key') {
    // Escape: exit text editing
    if (event.key === 'escape') {
      return {
        ...state,
        mode: 'normal',
        textEditState: null,
      };
    }

    // Formatting toggles: Ctrl+B (bold), Ctrl+U (underline), Tab (italic — Ctrl+I sends 0x09)
    const isItalicToggle = event.key === 'tab' && !event.shift;
    if ((event.ctrl && (event.key === 'b' || event.key === 'u')) || isItalicToggle) {
      const attr = isItalicToggle ? 'italic' : event.key === 'b' ? 'bold' : 'underline';

      if (cursor.anchorOffset !== null) {
        // Selection: toggle format on range
        const start = Math.min(cursor.offset, cursor.anchorOffset);
        const end = Math.max(cursor.offset, cursor.anchorOffset);
        const oldContent = el.content;
        const newContent = toggleFormatOnRange(el.content, start, end, attr);

        const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
        return ctx.commandStack.execute(cmd, state);
      } else {
        // No selection: toggle pending style
        const currentPending = cursor.pendingStyle || {};
        const newPending = { ...currentPending, [attr]: !(currentPending as any)[attr] };
        return {
          ...state,
          textEditState: {
            ...tes,
            cursor: { ...cursor, pendingStyle: newPending },
          },
        };
      }
    }

    // Select all
    if (event.ctrl && event.key === 'a') {
      const totalLen = flattenSpansLength(el.content);
      return {
        ...state,
        textEditState: {
          ...tes,
          cursor: { ...cursor, offset: totalLen, anchorOffset: 0 },
        },
      };
    }

    // Arrow keys: move cursor
    if (event.key === 'left') {
      const newOffset = Math.max(0, cursor.offset - 1);
      return {
        ...state,
        textEditState: {
          ...tes,
          cursor: {
            offset: newOffset,
            anchorOffset: event.shift ? (cursor.anchorOffset ?? cursor.offset) : null,
            pendingStyle: null,
          },
        },
      };
    }
    if (event.key === 'right') {
      const totalLen = flattenSpansLength(el.content);
      const newOffset = Math.min(totalLen, cursor.offset + 1);
      return {
        ...state,
        textEditState: {
          ...tes,
          cursor: {
            offset: newOffset,
            anchorOffset: event.shift ? (cursor.anchorOffset ?? cursor.offset) : null,
            pendingStyle: null,
          },
        },
      };
    }
    if (event.key === 'home') {
      return {
        ...state,
        textEditState: {
          ...tes,
          cursor: {
            offset: 0,
            anchorOffset: event.shift ? (cursor.anchorOffset ?? cursor.offset) : null,
            pendingStyle: null,
          },
        },
      };
    }
    if (event.key === 'end') {
      const totalLen = flattenSpansLength(el.content);
      return {
        ...state,
        textEditState: {
          ...tes,
          cursor: {
            offset: totalLen,
            anchorOffset: event.shift ? (cursor.anchorOffset ?? cursor.offset) : null,
            pendingStyle: null,
          },
        },
      };
    }

    // Backspace
    if (event.key === 'backspace') {
      if (cursor.anchorOffset !== null) {
        // Delete selection
        const start = Math.min(cursor.offset, cursor.anchorOffset);
        const end = Math.max(cursor.offset, cursor.anchorOffset);
        const oldContent = el.content;
        let newContent = [...oldContent];
        for (let i = end - 1; i >= start; i--) {
          newContent = deleteCharAtOffset(newContent, i);
        }
        newContent = normalizeSpans(newContent);

        const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
        const newState = ctx.commandStack.executeCoalesced(cmd, state);
        return {
          ...newState,
          textEditState: {
            ...tes,
            cursor: { offset: start, anchorOffset: null, pendingStyle: null },
          },
        };
      } else if (cursor.offset > 0) {
        const oldContent = el.content;
        let newContent = deleteCharAtOffset(oldContent, cursor.offset - 1);
        newContent = normalizeSpans(newContent);

        const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
        const newState = ctx.commandStack.executeCoalesced(cmd, state);
        return {
          ...newState,
          textEditState: {
            ...tes,
            cursor: { offset: cursor.offset - 1, anchorOffset: null, pendingStyle: cursor.pendingStyle },
          },
        };
      }
      return state;
    }

    // Delete key
    if (event.key === 'delete') {
      const totalLen = flattenSpansLength(el.content);
      if (cursor.anchorOffset !== null) {
        // Same as backspace with selection
        const start = Math.min(cursor.offset, cursor.anchorOffset);
        const end = Math.max(cursor.offset, cursor.anchorOffset);
        const oldContent = el.content;
        let newContent = [...oldContent];
        for (let i = end - 1; i >= start; i--) {
          newContent = deleteCharAtOffset(newContent, i);
        }
        newContent = normalizeSpans(newContent);

        const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
        const newState = ctx.commandStack.executeCoalesced(cmd, state);
        return {
          ...newState,
          textEditState: {
            ...tes,
            cursor: { offset: start, anchorOffset: null, pendingStyle: null },
          },
        };
      } else if (cursor.offset < totalLen) {
        const oldContent = el.content;
        let newContent = deleteCharAtOffset(oldContent, cursor.offset);
        newContent = normalizeSpans(newContent);

        const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
        return ctx.commandStack.executeCoalesced(cmd, state);
      }
      return state;
    }

    // Enter: insert newline
    if (event.key === 'enter') {
      return insertChar(state, tes, el, ctx, '\n');
    }

    // Printable characters
    if (!event.ctrl && !event.alt && event.key.length === 1) {
      return insertChar(state, tes, el, ctx, event.key);
    }
  }

  // Paste
  if (event.type === 'paste') {
    let s = state;
    let currentTes = tes;
    const el2 = el;

    // Delete selection first
    if (cursor.anchorOffset !== null) {
      const start = Math.min(cursor.offset, cursor.anchorOffset);
      const end = Math.max(cursor.offset, cursor.anchorOffset);
      const oldContent = el2.content;
      let newContent = [...oldContent];
      for (let i = end - 1; i >= start; i--) {
        newContent = deleteCharAtOffset(newContent, i);
      }
      newContent = normalizeSpans(newContent);

      const cmd = new SetTextContentCommand(el2.id, oldContent, newContent);
      s = ctx.commandStack.execute(cmd, s);
      currentTes = {
        ...currentTes,
        cursor: { offset: start, anchorOffset: null, pendingStyle: null },
      };
    }

    // Insert each character
    for (const ch of event.text) {
      const currentEl = (s.file.slides[s.currentSlideIndex]?.elements.find(e => e.id === el2.id) as TextElement) || el2;
      const oldContent = currentEl.content;
      const { content: newContent } = insertCharAtOffset(
        oldContent,
        currentTes.cursor.offset,
        ch,
        currentTes.cursor.pendingStyle,
      );

      s = updateElement(s, el2.id, e => ({ ...e, content: normalizeSpans(newContent) }));
      currentTes = {
        ...currentTes,
        cursor: { ...currentTes.cursor, offset: currentTes.cursor.offset + 1 },
      };
    }

    return {
      ...s,
      textEditState: currentTes,
      dirty: true,
    };
  }

  return state;
}

function insertChar(
  state: EditorState,
  tes: NonNullable<EditorState['textEditState']>,
  el: TextElement,
  ctx: InputContext,
  char: string,
): EditorState {
  const cursor = tes.cursor;

  // Delete selection first
  let currentContent = el.content;
  let insertOffset = cursor.offset;

  if (cursor.anchorOffset !== null) {
    const start = Math.min(cursor.offset, cursor.anchorOffset);
    const end = Math.max(cursor.offset, cursor.anchorOffset);
    for (let i = end - 1; i >= start; i--) {
      currentContent = deleteCharAtOffset(currentContent, i);
    }
    currentContent = normalizeSpans(currentContent);
    insertOffset = start;
  }

  const oldContent = el.content;
  const { content: newContent } = insertCharAtOffset(
    currentContent,
    insertOffset,
    char,
    cursor.pendingStyle,
  );
  const normalizedContent = normalizeSpans(newContent);

  const cmd = new SetTextContentCommand(el.id, oldContent, normalizedContent);
  const newState = ctx.commandStack.executeCoalesced(cmd, state);

  return {
    ...newState,
    textEditState: {
      ...tes,
      cursor: {
        offset: insertOffset + 1,
        anchorOffset: null,
        pendingStyle: cursor.pendingStyle,
      },
    },
  };
}
