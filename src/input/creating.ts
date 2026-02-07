/**
 * Creating mode input handler.
 * Handles element placement via keyboard and mouse.
 */

import type { InputEvent, EditorState, Element, TextElement, RectElement, TerminalElement } from '../types.js';
import type { InputContext } from './router.js';
import { generateId } from '../core/state.js';
import { AddElementCommand } from '../core/commands/element.js';
import { cellToPercent } from '../renderer/layout.js';

export function handleCreatingInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
): EditorState {
  if (!state.creatingState) return { ...state, mode: 'normal' };

  const cs = state.creatingState;

  if (event.type === 'key') {
    // Escape: cancel
    if (event.key === 'escape') {
      return { ...state, mode: 'normal', creatingState: null };
    }

    // Enter: confirm placement
    if (event.key === 'enter') {
      return confirmCreation(state, ctx);
    }

    // Arrow keys: move position
    if (!event.shift && ['up', 'down', 'left', 'right'].includes(event.key)) {
      const step = 1;
      let { x, y } = cs;
      if (event.key === 'up') y -= step;
      if (event.key === 'down') y += step;
      if (event.key === 'left') x -= step;
      if (event.key === 'right') x += step;
      x = Math.max(0, Math.min(100 - cs.width, x));
      y = Math.max(0, Math.min(100 - cs.height, y));
      return {
        ...state,
        creatingState: { ...cs, x, y },
      };
    }

    // Shift+Arrow: resize
    if (event.shift && ['up', 'down', 'left', 'right'].includes(event.key)) {
      const step = 1;
      let { width, height } = cs;
      if (event.key === 'up') height -= step;
      if (event.key === 'down') height += step;
      if (event.key === 'left') width -= step;
      if (event.key === 'right') width += step;
      width = Math.max(2, Math.min(100, width));
      height = Math.max(2, Math.min(100, height));
      return {
        ...state,
        creatingState: { ...cs, width, height },
      };
    }
  }

  // Mouse: click+drag to draw bounds
  if (event.type === 'mouse') {
    if (event.action === 'down') {
      const x = cellToPercent(event.col, ctx.canvas.col, ctx.canvas.cols);
      const y = cellToPercent(event.row, ctx.canvas.row, ctx.canvas.rows);
      return {
        ...state,
        creatingState: {
          ...cs,
          x,
          y,
          width: 2,
          height: 2,
          dragging: true,
          dragStartCol: event.col,
          dragStartRow: event.row,
        },
      };
    }

    if (event.action === 'move' && cs.dragging && cs.dragStartCol !== undefined && cs.dragStartRow !== undefined) {
      const startX = cellToPercent(cs.dragStartCol, ctx.canvas.col, ctx.canvas.cols);
      const startY = cellToPercent(cs.dragStartRow, ctx.canvas.row, ctx.canvas.rows);
      const endX = cellToPercent(event.col, ctx.canvas.col, ctx.canvas.cols);
      const endY = cellToPercent(event.row, ctx.canvas.row, ctx.canvas.rows);

      const x = Math.min(startX, endX);
      const y = Math.min(startY, endY);
      const width = Math.max(2, Math.abs(endX - startX));
      const height = Math.max(2, Math.abs(endY - startY));

      return {
        ...state,
        creatingState: { ...cs, x, y, width, height },
      };
    }

    if (event.action === 'up' && cs.dragging) {
      if (cs.width >= 2 && cs.height >= 2) {
        return confirmCreation(state, ctx);
      }
      return { ...state, creatingState: { ...cs, dragging: false } };
    }
  }

  return state;
}

function confirmCreation(state: EditorState, ctx: InputContext): EditorState {
  const cs = state.creatingState!;
  const id = generateId();
  const theme = state.file.theme;

  let element: Element;

  switch (cs.elementType) {
    case 'text':
      element = {
        type: 'text',
        id,
        x: cs.x,
        y: cs.y,
        width: cs.width,
        height: cs.height,
        content: [{ text: '' }],
        bg: null,
        align: 'left',
        valign: 'top',
        border: 'none',
      };
      break;
    case 'rect':
      element = {
        type: 'rect',
        id,
        x: cs.x,
        y: cs.y,
        width: cs.width,
        height: cs.height,
        bg: theme.dimBg,
        border: 'single',
        borderColor: theme.accent,
      };
      break;
    case 'terminal':
      element = {
        type: 'terminal',
        id,
        x: cs.x,
        y: cs.y,
        width: cs.width,
        height: cs.height,
        command: 'bash',
        mode: 'interactive',
      };
      break;
  }

  const cmd = new AddElementCommand(element, state.currentSlideIndex);
  const newState = ctx.commandStack.execute(cmd, state);

  return {
    ...newState,
    mode: 'normal',
    creatingState: null,
    selection: { elementId: id },
  };
}
