/**
 * Normal mode input handler.
 */

import type { InputEvent, EditorState, Element, TextElement, RectElement, TerminalElement, CreatingType, Slide, Span, Mode } from '../types.js';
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
import { SetTextContentCommand, ChangePropertyCommand } from '../core/commands/text.js';
import { cellToPercent } from '../renderer/layout.js';

// Catppuccin Mocha preset colors for cycling
const PRESET_COLORS: (string | null)[] = [
  null,           // default (theme color)
  '#89b4fa',      // blue
  '#a6e3a1',      // green
  '#f9e2af',      // yellow
  '#fab387',      // peach
  '#f38ba8',      // red
  '#cba6f7',      // mauve
  '#94e2d5',      // teal
  '#74c7ec',      // sapphire
  '#f5c2e7',      // pink
];

function nextColor(current: string | null | undefined): string | null {
  const normalized = current || null;
  const idx = PRESET_COLORS.indexOf(normalized);
  const nextIdx = (idx + 1) % PRESET_COLORS.length;
  return PRESET_COLORS[nextIdx];
}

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
    // Present mode: Ctrl+P always, bare P when nothing selected
    if ((event.ctrl && event.key === 'p') || (!event.ctrl && !state.selection && event.key === 'p')) {
      return { ...state, mode: 'presenting', selection: null, textEditState: null };
    }

    // New slide: Ctrl+N always, bare N when nothing selected
    if ((event.ctrl && event.key === 'n') || (!event.ctrl && !state.selection && event.key === 'n')) {
      const newSlide: Slide = { bg: null, elements: [] };
      const cmd = new AddSlideCommand(state.currentSlideIndex, newSlide);
      return ctx.commandStack.execute(cmd, state);
    }

    // Delete slide: Ctrl+D
    if (event.ctrl && event.key === 'd') {
      if (state.file.slides.length <= 1) return state;
      const cmd = new DeleteSlideCommand(state.currentSlideIndex, slide);
      return ctx.commandStack.execute(cmd, state);
    }

    // Bare S: save (when nothing selected)
    if (!event.ctrl && !state.selection && event.key === 's') {
      ctx.save();
      return { ...state, dirty: false };
    }

    // Bare E: edit title (when nothing selected)
    if (!event.ctrl && !state.selection && event.key === 'e') {
      const currentTitle = state.file.meta.title || '';
      return {
        ...state,
        mode: 'prompt' as Mode,
        promptState: {
          label: 'Title',
          value: currentTitle,
          cursorPos: currentTitle.length,
          purpose: { type: 'title' },
        },
      };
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

    // Element creation: Ctrl+T/R/B always, bare T/R/B when nothing selected
    const isCreateKey = event.key === 't' || event.key === 'r' || event.key === 'b';
    if (isCreateKey && (event.ctrl || !state.selection)) {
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

      // Enter: edit text / configure terminal command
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
        if (el.type === 'terminal') {
          const term = el as TerminalElement;
          return {
            ...state,
            mode: 'prompt' as Mode,
            promptState: {
              label: 'Command',
              value: term.command,
              cursorPos: term.command.length,
              purpose: { type: 'terminalCommand', elementId: el.id },
            },
          };
        }
      }

      // f: cycle foreground/text color
      if (!event.ctrl && event.key === 'f') {
        if (el.type === 'text') {
          const textEl = el as TextElement;
          const currentFg = textEl.content[0]?.fg || null;
          const newFg = nextColor(currentFg);
          const oldContent = textEl.content;
          const newContent = textEl.content.map(s => ({
            ...s,
            fg: newFg || undefined,
          })) as Span[];
          const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
          return ctx.commandStack.execute(cmd, state);
        }
        if (el.type === 'rect') {
          const rectEl = el as RectElement;
          const currentColor = rectEl.borderColor;
          const newColor = nextColor(currentColor);
          const cmd = new ChangePropertyCommand(el.id, 'borderColor', currentColor, newColor);
          return ctx.commandStack.execute(cmd, state);
        }
      }

      // g: cycle background color
      if (!event.ctrl && event.key === 'g') {
        if (el.type === 'text' || el.type === 'rect') {
          const currentBg = el.bg;
          const newBg = nextColor(currentBg);
          const cmd = new ChangePropertyCommand(el.id, 'bg', currentBg, newBg);
          return ctx.commandStack.execute(cmd, state);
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
