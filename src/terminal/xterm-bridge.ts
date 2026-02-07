/**
 * Bridge between xterm-headless and Slushy's cell buffer.
 * Parses PTY output via xterm-headless, reads its buffer into our Cell format.
 */

import type { Cell } from '../types.js';
import { defaultCell } from '../types.js';

let XtermModule: any = null;
try {
  const mod = '@xterm/headless';
  XtermModule = await import(mod).catch(() => null);
} catch {
  // xterm-headless not available
}

export function isXtermAvailable(): boolean {
  return XtermModule !== null;
}

export interface XtermInstance {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  readCell(col: number, row: number): Cell;
  dispose(): void;
  cols: number;
  rows: number;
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

      write(data: string) {
        terminal.write(data);
      },

      resize(c: number, r: number) {
        terminal.resize(c, r);
      },

      readCell(col: number, row: number): Cell {
        try {
          const buffer = terminal.buffer.active;
          const line = buffer.getLine(row);
          if (!line) return defaultCell();

          const cell = line.getCell(col);
          if (!cell) return defaultCell();

          return {
            char: cell.getChars() || ' ',
            fg: null, // xterm-headless color API varies by version
            bg: null,
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            dim: false,
          };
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
