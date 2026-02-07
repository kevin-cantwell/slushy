/**
 * Prompt mode: inline text input for terminal commands, title editing, etc.
 */

import type { InputEvent, EditorState, PromptState, Mode } from '../types.js';
import { updateElement } from '../core/state.js';

export function handlePromptInput(
  event: InputEvent,
  state: EditorState,
): EditorState {
  if (!state.promptState) return { ...state, mode: 'normal' as Mode, promptState: null };
  if (event.type !== 'key') return state;

  const ps = state.promptState;

  // Escape: cancel
  if (event.key === 'escape') {
    return { ...state, mode: 'normal' as Mode, promptState: null };
  }

  // Enter: confirm
  if (event.key === 'enter') {
    return confirmPrompt(state, ps);
  }

  // Backspace
  if (event.key === 'backspace') {
    if (ps.cursorPos > 0) {
      const newValue = ps.value.slice(0, ps.cursorPos - 1) + ps.value.slice(ps.cursorPos);
      return {
        ...state,
        promptState: { ...ps, value: newValue, cursorPos: ps.cursorPos - 1 },
      };
    }
    return state;
  }

  // Delete
  if (event.key === 'delete') {
    if (ps.cursorPos < ps.value.length) {
      const newValue = ps.value.slice(0, ps.cursorPos) + ps.value.slice(ps.cursorPos + 1);
      return {
        ...state,
        promptState: { ...ps, value: newValue },
      };
    }
    return state;
  }

  // Left/Right
  if (event.key === 'left') {
    return {
      ...state,
      promptState: { ...ps, cursorPos: Math.max(0, ps.cursorPos - 1) },
    };
  }
  if (event.key === 'right') {
    return {
      ...state,
      promptState: { ...ps, cursorPos: Math.min(ps.value.length, ps.cursorPos + 1) },
    };
  }

  // Home/End
  if (event.key === 'home') {
    return { ...state, promptState: { ...ps, cursorPos: 0 } };
  }
  if (event.key === 'end') {
    return { ...state, promptState: { ...ps, cursorPos: ps.value.length } };
  }

  // Printable character
  if (!event.ctrl && !event.alt && event.key.length === 1) {
    const newValue = ps.value.slice(0, ps.cursorPos) + event.key + ps.value.slice(ps.cursorPos);
    return {
      ...state,
      promptState: { ...ps, value: newValue, cursorPos: ps.cursorPos + 1 },
    };
  }

  return state;
}

function confirmPrompt(state: EditorState, ps: PromptState): EditorState {
  let newState: EditorState = { ...state, mode: 'normal' as Mode, promptState: null };

  switch (ps.purpose.type) {
    case 'terminalCommand': {
      newState = updateElement(newState, ps.purpose.elementId, el => ({
        ...el,
        command: ps.value,
      }));
      newState = { ...newState, dirty: true };
      break;
    }
    case 'title': {
      newState = {
        ...newState,
        file: {
          ...newState.file,
          meta: { ...newState.file.meta, title: ps.value },
        },
        dirty: true,
      };
      break;
    }
  }

  return newState;
}
