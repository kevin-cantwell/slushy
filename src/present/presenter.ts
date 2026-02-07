/**
 * Present mode: full-screen slide playback with terminal box activation.
 */

import type { EditorState, InputEvent, Rect, TerminalElement } from '../types.js';
import type { CellBuffer } from '../renderer/buffer.js';
import { hitTest } from '../core/selection.js';
import { paintBorder as paintBorderFn } from '../renderer/painter.js';
import { spawnPty, type PtyInstance, ensurePtyLoaded } from '../terminal/pty-manager.js';
import { createXtermInstance, isXtermAvailable, createTextBuffer, ensureXtermLoaded, type XtermInstance } from '../terminal/xterm-bridge.js';
import { createFocusState, focusTerminal, unfocusTerminal, type TerminalFocusState } from '../terminal/focus.js';
import { elementToCanvasRect } from '../renderer/layout.js';

interface ActiveTerminal {
  elementId: string;
  pty: PtyInstance | null;
  xterm: XtermInstance | null;
  exited: boolean;
  exitCode: number | null;
}

export class Presenter {
  private activeTerminals: ActiveTerminal[] = [];
  private focusState: TerminalFocusState = createFocusState();
  private markDirty: () => void;
  private loaded = false;

  constructor(markDirty: () => void) {
    this.markDirty = markDirty;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await Promise.all([ensurePtyLoaded(), ensureXtermLoaded()]);
  }

  /**
   * Activate terminals for the current slide.
   */
  activateSlide(state: EditorState, canvas: Rect): void {
    this.deactivateAll();

    const slide = state.file.slides[state.currentSlideIndex];
    if (!slide) return;

    // Ensure modules are loaded, then spawn terminals
    this.ensureLoaded().then(() => {
      this.spawnTerminals(slide.elements as any[], canvas);
      this.markDirty();
    });
  }

  private spawnTerminals(elements: any[], canvas: Rect): void {
    for (const el of elements) {
      if (el.type !== 'terminal') continue;

      const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);
      const cols = Math.max(1, rect.cols - 2);
      const rows = Math.max(1, rect.rows - 2);

      // Create xterm instance (or text buffer fallback)
      let xterm: XtermInstance | null = null;
      if (isXtermAvailable()) {
        xterm = createXtermInstance(cols, rows);
      }
      if (!xterm) {
        xterm = createTextBuffer(cols, rows);
      }

      // Spawn process
      const pty = spawnPty(el.command, cols, rows);

      const at: ActiveTerminal = {
        elementId: el.id,
        pty,
        xterm,
        exited: false,
        exitCode: null,
      };

      if (pty && xterm) {
        pty.onData((data) => {
          xterm!.write(data, () => this.markDirty());
        });
        pty.onExit((code) => {
          at.exited = true;
          at.exitCode = code;
          this.markDirty();
        });
      }

      this.activeTerminals.push(at);
    }
  }

  /**
   * Deactivate all terminals.
   */
  deactivateAll(): void {
    for (const at of this.activeTerminals) {
      at.pty?.kill();
      at.xterm?.dispose();
    }
    this.activeTerminals = [];
    this.focusState = createFocusState();
  }

  /**
   * Paint terminal output into the buffer.
   */
  paintTerminals(buf: CellBuffer, state: EditorState, canvas: Rect): void {
    const slide = state.file.slides[state.currentSlideIndex];
    if (!slide) return;
    const theme = state.file.theme;

    for (const at of this.activeTerminals) {
      const el = slide.elements.find(e => e.id === at.elementId) as TerminalElement | undefined;
      if (!el) continue;

      const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

      // Fill background
      buf.fillRect(rect.col, rect.row, rect.cols, rect.rows, ' ', null, theme.dimBg);

      // Border (highlight if focused)
      const isFocused = this.focusState.focusedElementId === el.id;
      const borderColor = isFocused ? theme.accent : '#585b70';
      paintBorderFn(buf, rect, 'single', borderColor, theme.dimBg);

      const innerCol = rect.col + 1;
      const innerRow = rect.row + 1;
      const innerCols = rect.cols - 2;
      const innerRows = rect.rows - 2;

      if (at.xterm && at.pty) {
        // Read xterm/text buffer into our cell buffer
        for (let r = 0; r < innerRows && r < at.xterm.rows; r++) {
          for (let c = 0; c < innerCols && c < at.xterm.cols; c++) {
            const cell = at.xterm.readCell(c, r);
            buf.writeChar(
              innerCol + c,
              innerRow + r,
              cell.char,
              cell.fg || theme.fg,
              cell.bg || theme.dimBg,
              cell.bold,
              cell.italic,
              cell.underline,
              cell.strikethrough,
              cell.dim,
            );
          }
        }

        // Draw cursor
        if (isFocused && !at.exited) {
          const cx = at.xterm.cursorX;
          const cy = at.xterm.cursorY;
          if (cx >= 0 && cx < innerCols && cy >= 0 && cy < innerRows) {
            const cursorCell = at.xterm.readCell(cx, cy);
            buf.writeChar(
              innerCol + cx,
              innerRow + cy,
              cursorCell.char === ' ' ? ' ' : cursorCell.char,
              theme.dimBg,
              theme.fg,
              cursorCell.bold,
              cursorCell.italic,
              cursorCell.underline,
            );
          }
        }

        // Show exit status if process ended
        if (at.exited) {
          const exitMsg = ` exited (${at.exitCode}) `;
          const msgCol = rect.col + Math.max(1, Math.floor((rect.cols - exitMsg.length) / 2));
          buf.writeString(msgCol, rect.row + rect.rows - 1, exitMsg, '#f38ba8', theme.dimBg, true);
        }

        // Focus indicator
        if (isFocused) {
          const hint = at.pty.isPty ? ' interactive ' : ' stdin → process ';
          buf.writeString(rect.col + 2, rect.row, hint, theme.accent, theme.dimBg, true);
        }
      } else {
        // No PTY spawned — show error
        const msg = 'Failed to start command';
        const cmdMsg = `$ ${el.command}`;
        const msgCol = rect.col + Math.max(1, Math.floor((rect.cols - msg.length) / 2));
        const cmdCol = rect.col + Math.max(1, Math.floor((rect.cols - cmdMsg.length) / 2));
        const midRow = rect.row + Math.floor(rect.rows / 2);
        buf.writeString(cmdCol, midRow - 1, cmdMsg.slice(0, rect.cols - 2), theme.fg, theme.dimBg);
        buf.writeString(msgCol, midRow + 1, msg.slice(0, rect.cols - 2), '#f38ba8', theme.dimBg);
      }
    }
  }

  /**
   * Handle input in present mode.
   */
  handleInput(event: InputEvent, state: EditorState, canvas: Rect): EditorState {
    if (event.type === 'key') {
      // Ctrl+P: force exit
      if (event.ctrl && event.key === 'p') {
        this.deactivateAll();
        return { ...state, mode: 'normal' };
      }

      // If a terminal is focused, forward keystrokes to it
      if (this.focusState.focusedElementId) {
        if (event.key === 'escape') {
          this.focusState = unfocusTerminal(this.focusState);
          return state;
        }

        const at = this.activeTerminals.find(t => t.elementId === this.focusState.focusedElementId);
        if (at?.pty) {
          const input = keyEventToTerminalInput(event);
          if (input) at.pty.write(input);
        }
        return state;
      }

      // Navigation
      if (event.key === 'right' || event.key === ' ' || event.key === 'enter') {
        if (state.currentSlideIndex < state.file.slides.length - 1) {
          const newState = { ...state, currentSlideIndex: state.currentSlideIndex + 1 };
          this.activateSlide(newState, canvas);
          return newState;
        }
        return state;
      }

      if (event.key === 'left') {
        if (state.currentSlideIndex > 0) {
          const newState = { ...state, currentSlideIndex: state.currentSlideIndex - 1 };
          this.activateSlide(newState, canvas);
          return newState;
        }
        return state;
      }

      // Escape / Q: exit present mode
      if (event.key === 'escape' || event.key === 'q') {
        this.deactivateAll();
        return { ...state, mode: 'normal' };
      }
    }

    // Mouse: click to focus/unfocus terminals
    if (event.type === 'mouse' && event.action === 'down') {
      const slide = state.file.slides[state.currentSlideIndex];
      if (!slide) return state;

      const hit = hitTest(slide.elements, event.col, event.row, canvas);
      if (hit?.type === 'terminal') {
        const at = this.activeTerminals.find(t => t.elementId === hit.id);
        if (at?.pty) {
          this.focusState = focusTerminal(this.focusState, hit.id);
        }
      } else {
        this.focusState = unfocusTerminal(this.focusState);
      }
    }

    return state;
  }

  get isFocused(): boolean {
    return this.focusState.focusedElementId !== null;
  }
}

/**
 * Convert a key event to terminal input bytes.
 */
function keyEventToTerminalInput(event: { type: 'key'; key: string; ctrl: boolean; shift: boolean; alt: boolean }): string | null {
  if (event.ctrl) {
    const code = event.key.charCodeAt(0) - 96; // a=1, b=2, etc.
    if (code >= 1 && code <= 26) return String.fromCharCode(code);
    return null;
  }

  switch (event.key) {
    case 'enter': return '\r';
    case 'backspace': return '\x7f';
    case 'tab': return '\t';
    case 'up': return '\x1b[A';
    case 'down': return '\x1b[B';
    case 'right': return '\x1b[C';
    case 'left': return '\x1b[D';
    case 'home': return '\x1b[H';
    case 'end': return '\x1b[F';
    case 'delete': return '\x1b[3~';
    default:
      if (event.key.length === 1) return event.key;
      return null;
  }
}
