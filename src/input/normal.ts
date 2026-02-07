/**
 * Normal mode input handler.
 */

import type { InputEvent, EditorState, Element, TextElement, RectElement, TerminalElement, CreatingType, Slide } from '../types.js';
import type { InputContext } from './router.js';
import { hitTest, getNextElementId, hitTestEdge } from '../core/selection.js';
import { getCurrentSlide, getSelectedElement, generateId, clampElement, updateSlide, updateElement } from '../core/state.js';
import {
  MoveElementCommand,
  ResizeElementCommand,
  DeleteElementCommand,
  AddElementCommand,
  ReorderElementCommand,
  AddSlideCommand,
  DeleteSlideCommand,
} from '../core/commands/element.js';
import { cellToPercent } from '../renderer/layout.js';

// ─── Drag State (module-level, not in EditorState since it's transient UI) ───

interface DragState {
  type: 'move' | 'resize';
  elementId: string;
  startX: number;
  startY: number;
  startElX: number;
  startElY: number;
  startElW: number;
  startElH: number;
  edge?: string;
}

let dragState: DragState | null = null;
let lastClickTime = 0;
let lastClickId: string | null = null;

export function handleNormalInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
): EditorState {
  const slide = getCurrentSlide(state);
  if (!slide) return state;

  // ─── Keyboard ───
  if (event.type === 'key') {
    // Ctrl+P: present mode
    if (event.ctrl && event.key === 'p') {
      return { ...state, mode: 'presenting', selection: null, textEditState: null };
    }

    // Ctrl+N: new slide
    if (event.ctrl && event.key === 'n') {
      const newSlide: Slide = { bg: null, elements: [] };
      const cmd = new AddSlideCommand(state.currentSlideIndex, newSlide);
      return ctx.commandStack.execute(cmd, state);
    }

    // Ctrl+D: delete slide
    if (event.ctrl && event.key === 'd') {
      if (state.file.slides.length <= 1) return state;
      const cmd = new DeleteSlideCommand(state.currentSlideIndex, slide);
      return ctx.commandStack.execute(cmd, state);
    }

    // Slide navigation
    if (event.key === 'pagedown' || (event.ctrl && event.key === 'right')) {
      const next = Math.min(state.currentSlideIndex + 1, state.file.slides.length - 1);
      return { ...state, currentSlideIndex: next, selection: null };
    }
    if (event.key === 'pageup' || (event.ctrl && event.key === 'left')) {
      const prev = Math.max(state.currentSlideIndex - 1, 0);
      return { ...state, currentSlideIndex: prev, selection: null };
    }

    // Tab: cycle selection
    if (event.key === 'tab') {
      const nextId = getNextElementId(
        slide.elements,
        state.selection?.elementId || null,
        event.shift,
      );
      return {
        ...state,
        selection: nextId ? { elementId: nextId } : null,
      };
    }

    // Escape: deselect
    if (event.key === 'escape') {
      return { ...state, selection: null };
    }

    // Element creation: Ctrl+T, Ctrl+R, Ctrl+B
    if (event.ctrl && (event.key === 't' || event.key === 'r' || event.key === 'b')) {
      const typeMap: Record<string, CreatingType> = { t: 'text', r: 'rect', b: 'terminal' };
      return {
        ...state,
        mode: 'creating',
        selection: null,
        creatingState: {
          elementType: typeMap[event.key],
          x: 35,
          y: 40,
          width: 30,
          height: 20,
          dragging: false,
        },
      };
    }

    // Element manipulation (when selected)
    if (state.selection) {
      const el = getSelectedElement(state);
      if (!el) return state;

      // Arrow keys: move
      if (!event.ctrl && !event.shift && ['up', 'down', 'left', 'right'].includes(event.key)) {
        const step = 1;
        let { x, y } = el;
        if (event.key === 'up') y -= step;
        if (event.key === 'down') y += step;
        if (event.key === 'left') x -= step;
        if (event.key === 'right') x += step;
        x = Math.max(0, Math.min(100 - el.width, x));
        y = Math.max(0, Math.min(100 - el.height, y));

        const cmd = new MoveElementCommand(
          el.id, state.currentSlideIndex,
          el.x, el.y, x, y,
        );
        return ctx.commandStack.executeCoalesced(cmd, state, 300);
      }

      // Shift+Arrow: resize
      if (event.shift && ['up', 'down', 'left', 'right'].includes(event.key)) {
        const step = 1;
        let { width, height } = el;
        if (event.key === 'up') height -= step;
        if (event.key === 'down') height += step;
        if (event.key === 'left') width -= step;
        if (event.key === 'right') width += step;
        width = Math.max(2, Math.min(100, width));
        height = Math.max(2, Math.min(100, height));

        const cmd = new ResizeElementCommand(
          el.id, state.currentSlideIndex,
          el.x, el.y, el.width, el.height,
          el.x, el.y, width, height,
        );
        return ctx.commandStack.executeCoalesced(cmd, state, 300);
      }

      // Enter: edit text / configure terminal
      if (event.key === 'enter') {
        if (el.type === 'text') {
          const totalLen = el.content.reduce((sum, s) => sum + s.text.length, 0);
          return {
            ...state,
            mode: 'text_editing',
            textEditState: {
              elementId: el.id,
              cursor: {
                offset: totalLen,
                anchorOffset: null,
                pendingStyle: null,
              },
            },
          };
        }
      }

      // Delete/Backspace: delete element
      if (event.key === 'delete' || event.key === 'backspace') {
        const idx = slide.elements.findIndex(e => e.id === el.id);
        const cmd = new DeleteElementCommand(el.id, state.currentSlideIndex, el, idx);
        const newState = ctx.commandStack.execute(cmd, state);
        return { ...newState, selection: null };
      }

      // Copy
      if (event.ctrl && event.key === 'c') {
        return { ...state, clipboard: JSON.parse(JSON.stringify(el)) };
      }

      // Z-order: [ and ]
      if (event.key === '[' || event.key === ']') {
        const idx = slide.elements.findIndex(e => e.id === el.id);
        if (idx < 0) return state;
        const newIdx = event.key === '[' ? Math.max(0, idx - 1) : Math.min(slide.elements.length - 1, idx + 1);
        if (newIdx === idx) return state;
        const cmd = new ReorderElementCommand(el.id, state.currentSlideIndex, idx, newIdx);
        return ctx.commandStack.execute(cmd, state);
      }
    }

    // Paste
    if (event.ctrl && event.key === 'v' && state.clipboard) {
      const pasted = {
        ...JSON.parse(JSON.stringify(state.clipboard)),
        id: generateId(),
        x: state.clipboard.x + 2,
        y: state.clipboard.y + 2,
      } as Element;
      const cmd = new AddElementCommand(pasted, state.currentSlideIndex);
      const newState = ctx.commandStack.execute(cmd, state);
      return { ...newState, selection: { elementId: pasted.id } };
    }
  }

  // ─── Mouse ───
  if (event.type === 'mouse') {
    if (event.action === 'down') {
      // Check if clicking on the slide list
      if (event.col < ctx.canvas.col) {
        const slideIdx = event.row - 1; // CHROME_TOP = 1
        if (slideIdx >= 0 && slideIdx < state.file.slides.length) {
          return { ...state, currentSlideIndex: slideIdx, selection: null };
        }
        return state;
      }

      // Hit test elements
      const hit = hitTest(slide.elements, event.col, event.row, ctx.canvas);

      if (hit) {
        // Double-click detection for text editing
        const now = Date.now();
        if (hit.type === 'text' && hit.id === lastClickId && now - lastClickTime < 400) {
          lastClickTime = 0;
          lastClickId = null;
          const totalLen = (hit as TextElement).content.reduce((sum, s) => sum + s.text.length, 0);
          return {
            ...state,
            mode: 'text_editing',
            selection: { elementId: hit.id },
            textEditState: {
              elementId: hit.id,
              cursor: { offset: totalLen, anchorOffset: null, pendingStyle: null },
            },
          };
        }
        lastClickTime = now;
        lastClickId = hit.id;

        // Check for edge (resize) vs body (move)
        const edge = hitTestEdge(hit, event.col, event.row, ctx.canvas);
        const isEdge = edge && edge !== null;

        dragState = {
          type: isEdge ? 'resize' : 'move',
          elementId: hit.id,
          startX: event.col,
          startY: event.row,
          startElX: hit.x,
          startElY: hit.y,
          startElW: hit.width,
          startElH: hit.height,
          edge: edge || undefined,
        };

        return { ...state, selection: { elementId: hit.id } };
      } else {
        // Click on empty canvas
        dragState = null;
        return { ...state, selection: null };
      }
    }

    if (event.action === 'move' && dragState) {
      const el = slide.elements.find(e => e.id === dragState!.elementId);
      if (!el) return state;

      const dx = cellToPercent(event.col, ctx.canvas.col, ctx.canvas.cols) -
                 cellToPercent(dragState.startX, ctx.canvas.col, ctx.canvas.cols);
      const dy = cellToPercent(event.row, ctx.canvas.row, ctx.canvas.rows) -
                 cellToPercent(dragState.startY, ctx.canvas.row, ctx.canvas.rows);

      if (dragState.type === 'move') {
        const newX = Math.max(0, Math.min(100 - el.width, dragState.startElX + dx));
        const newY = Math.max(0, Math.min(100 - el.height, dragState.startElY + dy));
        return updateElement(state, el.id, e => ({ ...e, x: newX, y: newY } as Element));
      }

      if (dragState.type === 'resize') {
        let { startElX: x, startElY: y, startElW: w, startElH: h } = dragState;
        const edge = dragState.edge || '';

        if (edge.includes('right')) w = Math.max(2, dragState.startElW + dx);
        if (edge.includes('left')) { x = dragState.startElX + dx; w = Math.max(2, dragState.startElW - dx); }
        if (edge.includes('bottom')) h = Math.max(2, dragState.startElH + dy);
        if (edge.includes('top')) { y = dragState.startElY + dy; h = Math.max(2, dragState.startElH - dy); }

        return updateElement(state, el.id, e => clampElement({ ...e, x, y, width: w, height: h } as Element));
      }
    }

    if (event.action === 'up' && dragState) {
      // Commit move/resize as a command
      const el = slide.elements.find(e => e.id === dragState!.elementId);
      if (el) {
        if (dragState.type === 'move' &&
            (el.x !== dragState.startElX || el.y !== dragState.startElY)) {
          const cmd = new MoveElementCommand(
            el.id, state.currentSlideIndex,
            dragState.startElX, dragState.startElY,
            el.x, el.y,
          );
          // Don't apply (already applied during drag), just push to undo stack
          ctx.commandStack.execute(cmd, { ...state, file: { ...state.file, slides: state.file.slides.map((s, i) =>
            i === state.currentSlideIndex ? { ...s, elements: s.elements.map(e =>
              e.id === el.id ? { ...e, x: dragState!.startElX, y: dragState!.startElY } as Element : e
            )} : s
          )}});
        }
      }
      dragState = null;
    }

  }

  return state;
}
