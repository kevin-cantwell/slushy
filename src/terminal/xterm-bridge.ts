/**
 * Bridge between xterm-headless and Slushy's cell buffer.
 * Parses PTY output via xterm-headless, reads its buffer into our Cell format.
 */

import type { Cell } from '../types.js';
import { defaultCell } from '../types.js';

let XtermModule: any = null;
let xtermLoaded = false;

async function loadXterm(): Promise<void> {
  if (xtermLoaded) return;
  xtermLoaded = true;
  try {
    XtermModule = await import('@xterm/headless');
  } catch {
    XtermModule = null;
  }
}

// Kick off loading immediately
loadXterm();

export function isXtermAvailable(): boolean {
  return XtermModule !== null;
}

export async function ensureXtermLoaded(): Promise<void> {
  await loadXterm();
}

export interface XtermInstance {
  write(data: string, callback?: () => void): void;
  resize(cols: number, rows: number): void;
  readCell(col: number, row: number): Cell;
  dispose(): void;
  cols: number;
  rows: number;
  cursorX: number;
  cursorY: number;
}

// Map xterm color index to hex
const XTERM_COLORS: string[] = [
  '#000000', '#cd0000', '#00cd00', '#cdcd00', '#0000ee', '#cd00cd', '#00cdcd', '#e5e5e5',
  '#7f7f7f', '#ff0000', '#00ff00', '#ffff00', '#5c5cff', '#ff00ff', '#00ffff', '#ffffff',
];

function xtermColorToHex(colorNumber: number): string | null {
  if (colorNumber < 0 || colorNumber === undefined) return null;
  if (colorNumber < 16) return XTERM_COLORS[colorNumber];
  if (colorNumber < 232) {
    // 216 color cube (indices 16-231)
    const idx = colorNumber - 16;
    const r = Math.floor(idx / 36) * 51;
    const g = Math.floor((idx % 36) / 6) * 51;
    const b = (idx % 6) * 51;
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }
  // Grayscale (indices 232-255)
  const gray = (colorNumber - 232) * 10 + 8;
  return `#${gray.toString(16).padStart(2, '0')}${gray.toString(16).padStart(2, '0')}${gray.toString(16).padStart(2, '0')}`;
}

export function createXtermInstance(cols: number, rows: number): XtermInstance | null {
  if (!XtermModule) return null;

  const Terminal = XtermModule.Terminal || XtermModule.default?.Terminal;
  if (!Terminal) return null;

  try {
    const terminal = new Terminal({
      cols,
      rows,
      allowProposedApi: true,
    });

    return {
      get cols() { return terminal.cols; },
      get rows() { return terminal.rows; },
      get cursorX() { return terminal.buffer.active.cursorX; },
      get cursorY() { return terminal.buffer.active.cursorY; },

      write(data: string, callback?: () => void) {
        terminal.write(data, callback);
      },

      resize(c: number, r: number) {
        try { terminal.resize(c, r); } catch {}
      },

      readCell(col: number, row: number): Cell {
        try {
          const buffer = terminal.buffer.active;
          const line = buffer.getLine(row + buffer.viewportY);
          if (!line) return defaultCell();

          const cell = line.getCell(col);
          if (!cell) return defaultCell();

          const char = cell.getChars() || ' ';

          // Extract foreground color
          let fg: string | null = null;
          const fgMode = cell.isFgRGB();
          const fgPalette = cell.isFgPalette();
          if (fgMode) {
            const r = (cell.getFgColor() >> 16) & 0xFF;
            const g = (cell.getFgColor() >> 8) & 0xFF;
            const b = cell.getFgColor() & 0xFF;
            fg = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
          } else if (fgPalette) {
            fg = xtermColorToHex(cell.getFgColor());
          }

          // Extract background color
          let bg: string | null = null;
          const bgMode = cell.isBgRGB();
          const bgPalette = cell.isBgPalette();
          if (bgMode) {
            const r = (cell.getBgColor() >> 16) & 0xFF;
            const g = (cell.getBgColor() >> 8) & 0xFF;
            const b = cell.getBgColor() & 0xFF;
            bg = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
          } else if (bgPalette) {
            bg = xtermColorToHex(cell.getBgColor());
          }

          // Extract attributes
          const bold = cell.isBold() === 1;
          const italic = cell.isItalic() === 1;
          const underline = cell.isUnderline() === 1;
          const strikethrough = cell.isStrikethrough?.() === 1 || false;
          const dim = cell.isDim() === 1;

          return { char, fg, bg, bold, italic, underline, strikethrough, dim };
        } catch {
          return defaultCell();
        }
      },

      dispose() {
        terminal.dispose();
      },
    };
  } catch {
    return null;
  }
}

/**
 * Simple text buffer for use when xterm-headless isn't available.
 * Just stores lines of plain text — no ANSI parsing.
 */
export function createTextBuffer(cols: number, rows: number): XtermInstance {
  const lines: string[] = [];
  let lineBuffer = '';
  let _cursorX = 0;
  let _cursorY = 0;

  function getLines(): string[] {
    const all = [...lines];
    if (lineBuffer.length > 0) all.push(lineBuffer);
    // Return last `rows` lines, wrapped to `cols`
    const wrapped: string[] = [];
    for (const line of all) {
      // Strip ANSI escape sequences for plain display
      const clean = line.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\x1b\].*?\x07/g, '');
      if (clean.length <= cols) {
        wrapped.push(clean);
      } else {
        for (let i = 0; i < clean.length; i += cols) {
          wrapped.push(clean.slice(i, i + cols));
        }
      }
    }
    return wrapped.slice(-rows);
  }

  return {
    get cols() { return cols; },
    get rows() { return rows; },
    get cursorX() { return _cursorX; },
    get cursorY() { return _cursorY; },

    write(data: string, callback?: () => void) {
      // Split on newlines, accumulate into line buffer
      const parts = data.split(/\r?\n|\r/);
      for (let i = 0; i < parts.length; i++) {
        lineBuffer += parts[i];
        if (i < parts.length - 1) {
          lines.push(lineBuffer);
          lineBuffer = '';
        }
      }
      const displayLines = getLines();
      _cursorY = Math.max(0, displayLines.length - 1);
      _cursorX = lineBuffer.length;
      if (callback) callback();
    },

    resize() {},

    readCell(col: number, row: number): Cell {
      const displayLines = getLines();
      const line = displayLines[row];
      if (!line || col >= line.length) return defaultCell();
      return {
        char: line[col],
        fg: null,
        bg: null,
        bold: false,
        italic: false,
        underline: false,
        strikethrough: false,
        dim: false,
      };
    },

    dispose() {
      lines.length = 0;
      lineBuffer = '';
    },
  };
}
