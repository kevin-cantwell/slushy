/**
 * Canvas layout: 16:9 aspect ratio fitting with letterboxing/pillarboxing.
 */

import type { Rect } from '../types.js';

// Terminal cells are roughly 2:1 (height:width in pixels)
const CELL_ASPECT = 2.0;
const TARGET_ASPECT = 16 / 9;

/**
 * Compute the canvas rectangle (in cell coordinates) that fits a 16:9
 * logical canvas into the available terminal area.
 *
 * chromeTop/chromeBottom/chromeLeft are the rows/cols reserved for UI chrome.
 */
export function computeCanvasRect(
  termCols: number,
  termRows: number,
  chromeTop: number = 0,
  chromeBottom: number = 0,
  chromeLeft: number = 0,
): Rect {
  const availCols = termCols - chromeLeft;
  const availRows = termRows - chromeTop - chromeBottom;

  if (availCols <= 0 || availRows <= 0) {
    return { col: chromeLeft, row: chromeTop, cols: 0, rows: 0 };
  }

  const effectiveWidth = availCols;
  const effectiveHeight = availRows * CELL_ASPECT;

  let canvasCols: number;
  let canvasRows: number;
  let offsetCol: number;
  let offsetRow: number;

  if (effectiveWidth / effectiveHeight > TARGET_ASPECT) {
    // Terminal is wider than 16:9 → pillarbox (bars on sides)
    canvasRows = availRows;
    canvasCols = Math.floor(TARGET_ASPECT * availRows * CELL_ASPECT);
    if (canvasCols > availCols) canvasCols = availCols;
    offsetCol = chromeLeft + Math.floor((availCols - canvasCols) / 2);
    offsetRow = chromeTop;
  } else {
    // Terminal is taller than 16:9 → letterbox (bars top/bottom)
    canvasCols = availCols;
    canvasRows = Math.floor(availCols / (TARGET_ASPECT * CELL_ASPECT));
    if (canvasRows > availRows) canvasRows = availRows;
    offsetCol = chromeLeft;
    offsetRow = chromeTop + Math.floor((availRows - canvasRows) / 2);
  }

  return {
    col: offsetCol,
    row: offsetRow,
    cols: canvasCols,
    rows: canvasRows,
  };
}

/**
 * Convert element percentage coordinates to cell coordinates within the canvas.
 */
export function percentToCell(
  pct: number,
  total: number,
): number {
  return Math.round((pct / 100) * total);
}

/**
 * Convert element bounds (percentage) to a cell rect within the canvas.
 */
export function elementToCanvasRect(
  ex: number, ey: number, ew: number, eh: number,
  canvas: Rect,
): Rect {
  const col = canvas.col + percentToCell(ex, canvas.cols);
  const row = canvas.row + percentToCell(ey, canvas.rows);
  const cols = percentToCell(ew, canvas.cols);
  const rows = percentToCell(eh, canvas.rows);
  return { col, row, cols, rows };
}

/**
 * Convert cell coordinates (relative to terminal) to percentage of canvas.
 */
export function cellToPercent(
  cellPos: number,
  canvasOffset: number,
  canvasSize: number,
): number {
  if (canvasSize <= 0) return 0;
  const rel = cellPos - canvasOffset;
  return Math.round((rel / canvasSize) * 100);
}
