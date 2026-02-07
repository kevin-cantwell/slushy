/**
 * Text editing commands for undo/redo.
 */

import type { Command, EditorState, Span, TextElement } from '../../types.js';
import { updateElement } from '../state.js';

// ─── Set Text Content (atomic: captures before and after) ───

export class SetTextContentCommand implements Command {
  type = 'set_text_content';

  constructor(
    private elementId: string,
    private oldContent: Span[],
    private newContent: Span[],
  ) {}

  apply(state: EditorState): EditorState {
    return updateElement(state, this.elementId, el => ({
      ...el,
      content: this.newContent,
    }));
  }

  reverse(state: EditorState): EditorState {
    return updateElement(state, this.elementId, el => ({
      ...el,
      content: this.oldContent,
    }));
  }
}

// ─── Change Element Property ───

export class ChangePropertyCommand implements Command {
  type = 'change_property';

  constructor(
    private elementId: string,
    private property: string,
    private oldValue: unknown,
    private newValue: unknown,
  ) {}

  apply(state: EditorState): EditorState {
    return updateElement(state, this.elementId, el => ({
      ...el,
      [this.property]: this.newValue,
    }));
  }

  reverse(state: EditorState): EditorState {
    return updateElement(state, this.elementId, el => ({
      ...el,
      [this.property]: this.oldValue,
    }));
  }
}
