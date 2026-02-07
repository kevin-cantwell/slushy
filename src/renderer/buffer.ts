/**
 * Cell buffer: 2D grid of styled characters. Supports clear, write, diff, flush.
 */

import type { Cell } from '../types.js';
import { defaultCell, cellsEqual } from '../types.js';
import { cellToAnsi, ansi } from './screen.js';

export class CellBuffer {
  cols: number;
  rows: number;
  cells: Cell[][];
  prev: Cell[][];

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.cells = this.allocate(cols, rows, null);
    this.prev = this.allocate(cols, rows, null);
  }

  private allocate(cols: number, rows: number, bg: string | null): Cell[][] {
    const grid: Cell[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: Cell[] = [];
      for (let c = 0; c < cols; c++) {
        row.push(defaultCell(bg));
      }
      grid.push(row);
    }
    return grid;
  }

  resize(cols: number, rows: number): void {
    this.cols = cols;
    this.rows = rows;
    this.cells = this.allocate(cols, rows, null);
    this.prev = this.allocate(cols, rows, null);
    // Force full redraw by making prev differ from cells
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.prev[r][c].char = '\0';
      }
    }
  }

  clear(bg: string | null = null): void {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.cells[r][c];
        cell.char = ' ';
        cell.fg = null;
        cell.bg = bg;
        cell.bold = false;
        cell.italic = false;
        cell.underline = false;
        cell.strikethrough = false;
        cell.dim = false;
      }
    }
  }

  /**
   * Write a single cell at (col, row). Bounds-checked.
   */
  set(col: number, row: number, cell: Partial<Cell>): void {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return;
    const target = this.cells[row][col];
    if (cell.char !== undefined) target.char = cell.char;
    if (cell.fg !== undefined) target.fg = cell.fg;
    if (cell.bg !== undefined) target.bg = cell.bg;
    if (cell.bold !== undefined) target.bold = cell.bold;
    if (cell.italic !== undefined) target.italic = cell.italic;
    if (cell.underline !== undefined) target.underline = cell.underline;
    if (cell.strikethrough !== undefined) target.strikethrough = cell.strikethrough;
    if (cell.dim !== undefined) target.dim = cell.dim;
  }

  /**
   * Write a character with style at (col, row).
   */
  writeChar(
    col: number,
    row: number,
    char: string,
    fg: string | null = null,
    bg: string | null = null,
    bold = false,
    italic = false,
    underline = false,
    strikethrough = false,
    dim = false,
  ): void {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return;
    const cell = this.cells[row][col];
    cell.char = char;
    cell.fg = fg;
    cell.bg = bg;
    cell.bold = bold;
    cell.italic = italic;
    cell.underline = underline;
    cell.strikethrough = strikethrough;
    cell.dim = dim;
  }

  /**
   * Write a plain string at (col, row) with uniform style.
   */
  writeString(
    col: number,
    row: number,
    text: string,
    fg: string | null = null,
    bg: string | null = null,
    bold = false,
    italic = false,
  ): void {
    for (let i = 0; i < text.length; i++) {
      this.writeChar(col + i, row, text[i], fg, bg, bold, italic);
    }
  }

  /**
   * Fill a rectangular region with a character and style.
   */
  fillRect(
    col: number,
    row: number,
    width: number,
    height: number,
    char: string = ' ',
    fg: string | null = null,
    bg: string | null = null,
  ): void {
    for (let r = row; r < row + height; r++) {
      for (let c = col; c < col + width; c++) {
        this.writeChar(c, r, char, fg, bg);
      }
    }
  }

  /**
   * Diff current vs previous buffer and flush only changed cells to stdout.
   */
  flush(): void {
    let output = '';
    // Track current ANSI state to minimize escape sequences
    let lastFg: string | null = null;
    let lastBg: string | null = null;
    let lastBold = false;
    let lastItalic = false;
    let lastUnderline = false;
    let lastStrikethrough = false;
    let lastDim = false;
    let needsReset = true;

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const curr = this.cells[r][c];
        const prev = this.prev[r][c];

        if (cellsEqual(curr, prev)) continue;

        // Move cursor
        output += ansi.cursorTo(c, r);

        // Reset and apply styles
        output += ansi.reset;
        if (curr.bg) output += ansi.bg(curr.bg);
        if (curr.fg) output += ansi.fg(curr.fg);
        if (curr.bold) output += ansi.bold;
        if (curr.dim) output += ansi.dim;
        if (curr.italic) output += ansi.italic;
        if (curr.underline) output += ansi.underline;
        if (curr.strikethrough) output += ansi.strikethrough;
        output += curr.char;

        // Update prev
        prev.char = curr.char;
        prev.fg = curr.fg;
        prev.bg = curr.bg;
        prev.bold = curr.bold;
        prev.italic = curr.italic;
        prev.underline = curr.underline;
        prev.strikethrough = curr.strikethrough;
        prev.dim = curr.dim;
      }
    }

    if (output.length > 0) {
      output += ansi.reset;
      process.stdout.write(output);
    }
  }

  /**
   * Force a full redraw on next flush.
   */
  invalidate(): void {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this.prev[r][c].char = '\0';
      }
    }
  }
}
