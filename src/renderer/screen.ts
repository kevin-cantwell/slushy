/**
 * Low-level ANSI terminal output: alternate screen, cursor, raw mode, cleanup.
 */

const ESC = '\x1b';

// ─── Escape Sequences ───

export const ansi = {
  alternateScreenOn: `${ESC}[?1049h`,
  alternateScreenOff: `${ESC}[?1049l`,
  cursorHide: `${ESC}[?25l`,
  cursorShow: `${ESC}[?25h`,
  cursorTo: (col: number, row: number) => `${ESC}[${row + 1};${col + 1}H`,
  clear: `${ESC}[2J`,
  reset: `${ESC}[0m`,
  // SGR mouse mode (precise coordinates)
  mouseOn: `${ESC}[?1000h${ESC}[?1002h${ESC}[?1006h`,
  mouseOff: `${ESC}[?1006l${ESC}[?1002l${ESC}[?1000l`,
  // Bracketed paste
  bracketedPasteOn: `${ESC}[?2004h`,
  bracketedPasteOff: `${ESC}[?2004l`,
  // Styling
  bold: `${ESC}[1m`,
  dim: `${ESC}[2m`,
  italic: `${ESC}[3m`,
  underline: `${ESC}[4m`,
  strikethrough: `${ESC}[9m`,
  fg: (hex: string) => {
    const { r, g, b } = hexToRgb(hex);
    return `${ESC}[38;2;${r};${g};${b}m`;
  },
  bg: (hex: string) => {
    const { r, g, b } = hexToRgb(hex);
    return `${ESC}[48;2;${r};${g};${b}m`;
  },
};

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

// ─── Screen Manager ───

let rawModeWasEnabled = false;

export function enterScreen(enableMouse: boolean = true): void {
  // Enter raw mode
  if (process.stdin.isTTY) {
    rawModeWasEnabled = process.stdin.isRaw ?? false;
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();

  // Enter alternate screen, hide cursor
  let init = ansi.alternateScreenOn + ansi.cursorHide + ansi.clear;
  if (enableMouse) {
    init += ansi.mouseOn;
  }
  init += ansi.bracketedPasteOn;
  process.stdout.write(init);
}

export function exitScreen(enableMouse: boolean = true): void {
  let cleanup = ansi.reset + ansi.cursorShow + ansi.bracketedPasteOff;
  if (enableMouse) {
    cleanup += ansi.mouseOff;
  }
  cleanup += ansi.alternateScreenOff;
  process.stdout.write(cleanup);

  // Restore raw mode
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(rawModeWasEnabled);
  }
  process.stdin.pause();
}

// ─── Cleanup on Exit ───

let cleanupRegistered = false;
let cleanupFn: (() => void) | null = null;

export function registerCleanup(enableMouse: boolean = true): void {
  if (cleanupRegistered) return;
  cleanupRegistered = true;

  cleanupFn = () => {
    exitScreen(enableMouse);
  };

  process.on('exit', () => cleanupFn?.());
  process.on('SIGINT', () => {
    cleanupFn?.();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanupFn?.();
    process.exit(0);
  });
  process.on('uncaughtException', (err) => {
    cleanupFn?.();
    console.error(err);
    process.exit(1);
  });
}

// ─── Terminal Size ───

export function getTerminalSize(): { cols: number; rows: number } {
  return {
    cols: process.stdout.columns || 80,
    rows: process.stdout.rows || 24,
  };
}

// ─── Build ANSI string for a styled cell ───

import type { Cell } from '../types.js';

export function cellToAnsi(cell: Cell, col: number, row: number): string {
  let s = ansi.cursorTo(col, row) + ansi.reset;

  if (cell.bg) s += ansi.bg(cell.bg);
  if (cell.fg) s += ansi.fg(cell.fg);
  if (cell.bold) s += ansi.bold;
  if (cell.dim) s += ansi.dim;
  if (cell.italic) s += ansi.italic;
  if (cell.underline) s += ansi.underline;
  if (cell.strikethrough) s += ansi.strikethrough;

  s += cell.char;
  return s;
}
