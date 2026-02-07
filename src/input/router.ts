/**
 * Mode-based input dispatch.
 * Each mode handler is a pure function: (event, state) => state.
 */

import type { InputEvent, EditorState } from '../types.js';
import { handleNormalInput } from './normal.js';
import { handleTextEditInput } from './text-edit.js';
import { handleCreatingInput } from './creating.js';
import { handleFormatMenuInput } from './format-menu.js';
import type { Rect } from '../types.js';
import type { CommandStack } from '../core/commands.js';

export interface InputContext {
  canvas: Rect;
  commandStack: CommandStack;
  save: () => void;
  quit: () => void;
  markDirty: () => void;
}

export function routeInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
): EditorState {
  // Global shortcuts (work in every mode except presenting)
  if (event.type === 'key') {
    if (event.ctrl && event.key === 's') {
      ctx.save();
      return { ...state, dirty: false };
    }
    if (event.ctrl && event.key === 'q') {
      ctx.quit();
      return state;
    }
    if (event.ctrl && event.key === 'z') {
      if (event.shift) {
        return ctx.commandStack.redo(state);
      }
      return ctx.commandStack.undo(state);
    }
    if (event.ctrl && event.key === 'y') {
      return ctx.commandStack.redo(state);
    }
  }

  switch (state.mode) {
    case 'normal':
      return handleNormalInput(event, state, ctx);
    case 'text_editing':
      return handleTextEditInput(event, state, ctx);
    case 'creating':
      return handleCreatingInput(event, state, ctx);
    case 'format_menu':
      return handleFormatMenuInput(event, state, ctx);
    case 'presenting':
      // Handled separately in presenter
      return state;
    case 'command_palette':
      // Handled separately when implemented
      return state;
    default:
      return state;
  }
}
