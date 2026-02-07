/**
 * Paints elements into the cell buffer, dispatching by element type.
 */

import type { Element, Rect, Span, TextElement, RectElement, TerminalElement, EditorState, BorderStyle } from '../types.js';
import type { CellBuffer } from './buffer.js';
import { elementToCanvasRect } from './layout.js';

// ─── Border Characters ───

const BORDERS: Record<BorderStyle, { tl: string; tr: string; bl: string; br: string; h: string; v: string } | null> = {
  none: null,
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  rounded: { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
  heavy: { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
};

/**
 * Paint a border around a rectangle.
 */
export function paintBorder(
  buf: CellBuffer,
  rect: Rect,
  style: BorderStyle,
  fg: string | null,
  bg: string | null,
): void {
  const chars = BORDERS[style];
  if (!chars) return;

  const { col, row, cols, rows } = rect;
  if (cols < 2 || rows < 2) return;

  // Corners
  buf.writeChar(col, row, chars.tl, fg, bg);
  buf.writeChar(col + cols - 1, row, chars.tr, fg, bg);
  buf.writeChar(col, row + rows - 1, chars.bl, fg, bg);
  buf.writeChar(col + cols - 1, row + rows - 1, chars.br, fg, bg);

  // Top/bottom edges
  for (let c = col + 1; c < col + cols - 1; c++) {
    buf.writeChar(c, row, chars.h, fg, bg);
    buf.writeChar(c, row + rows - 1, chars.h, fg, bg);
  }

  // Left/right edges
  for (let r = row + 1; r < row + rows - 1; r++) {
    buf.writeChar(col, r, chars.v, fg, bg);
    buf.writeChar(col + cols - 1, r, chars.v, fg, bg);
  }
}

/**
 * Paint a selection highlight (dashed border) around a rect.
 */
export function paintSelectionHighlight(
  buf: CellBuffer,
  rect: Rect,
  accent: string,
): void {
  const { col, row, cols, rows } = rect;
  if (cols < 1 || rows < 1) return;

  const highlightFg = accent;

  // Top/bottom edges
  for (let c = col; c < col + cols; c++) {
    if (row - 1 >= 0) {
      buf.writeChar(c, row - 1, '─', highlightFg, null);
    }
    if (row + rows < buf.rows) {
      buf.writeChar(c, row + rows, '─', highlightFg, null);
    }
  }

  // Left/right edges
  for (let r = row; r < row + rows; r++) {
    if (col - 1 >= 0) {
      buf.writeChar(col - 1, r, '│', highlightFg, null);
    }
    if (col + cols < buf.cols) {
      buf.writeChar(col + cols, r, '│', highlightFg, null);
    }
  }

  // Corners
  if (row - 1 >= 0 && col - 1 >= 0) buf.writeChar(col - 1, row - 1, '┌', highlightFg, null);
  if (row - 1 >= 0 && col + cols < buf.cols) buf.writeChar(col + cols, row - 1, '┐', highlightFg, null);
  if (row + rows < buf.rows && col - 1 >= 0) buf.writeChar(col - 1, row + rows, '└', highlightFg, null);
  if (row + rows < buf.rows && col + cols < buf.cols) buf.writeChar(col + cols, row + rows, '┘', highlightFg, null);
}

/**
 * Paint a rectangle element.
 */
export function paintRect(
  buf: CellBuffer,
  el: RectElement,
  canvas: Rect,
  _theme: { fg: string; bg: string; accent: string },
): void {
  const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

  // Fill background
  if (el.bg) {
    buf.fillRect(rect.col, rect.row, rect.cols, rect.rows, ' ', null, el.bg);
  }

  // Draw border
  if (el.border !== 'none') {
    paintBorder(buf, rect, el.border, el.borderColor || _theme.fg, el.bg);
  }
}

/**
 * Paint a text box element (basic version — full rich text in Phase 4).
 */
export function paintTextBox(
  buf: CellBuffer,
  el: TextElement,
  canvas: Rect,
  theme: { fg: string; bg: string; accent: string },
  cursor?: { offset: number } | null,
  showGuide: boolean = false,
): void {
  const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

  // Fill background
  const bgColor = el.bg || null;
  if (bgColor) {
    buf.fillRect(rect.col, rect.row, rect.cols, rect.rows, ' ', null, bgColor);
  }

  // Draw border
  const hasBorder = el.border !== 'none';
  if (hasBorder) {
    paintBorder(buf, rect, el.border, theme.fg, bgColor);
  }

  // Draw dim guide border for text boxes with no visible border (edit mode only)
  if (!hasBorder && showGuide) {
    const guideFg = '#585b70';
    for (let c = rect.col; c < rect.col + rect.cols; c++) {
      const ch = (c % 2 === 0) ? '·' : ' ';
      buf.writeChar(c, rect.row, ch, guideFg, bgColor);
      if (rect.rows > 1) {
        buf.writeChar(c, rect.row + rect.rows - 1, ch, guideFg, bgColor);
      }
    }
    for (let r = rect.row + 1; r < rect.row + rect.rows - 1; r++) {
      const ch = (r % 2 === 0) ? '·' : ' ';
      buf.writeChar(rect.col, r, ch, guideFg, bgColor);
      if (rect.cols > 1) {
        buf.writeChar(rect.col + rect.cols - 1, r, ch, guideFg, bgColor);
      }
    }
  }

  // Inner area (inside border)
  const innerCol = rect.col + (hasBorder ? 1 : 0);
  const innerRow = rect.row + (hasBorder ? 1 : 0);
  const innerCols = rect.cols - (hasBorder ? 2 : 0);
  const innerRows = rect.rows - (hasBorder ? 2 : 0);

  if (innerCols <= 0 || innerRows <= 0) return;

  // Flatten spans to styled characters
  const flatChars: { char: string; fg: string | null; bold: boolean; italic: boolean; underline: boolean; strikethrough: boolean; dim: boolean }[] = [];
  for (const span of el.content) {
    for (const ch of span.text) {
      flatChars.push({
        char: ch,
        fg: span.fg || theme.fg,
        bold: span.bold || false,
        italic: span.italic || false,
        underline: span.underline || false,
        strikethrough: span.strikethrough || false,
        dim: span.dim || false,
      });
    }
  }

  // Word wrap
  const lines: typeof flatChars[] = [];
  let currentLine: typeof flatChars = [];
  let lineWidth = 0;
  let wordBuffer: typeof flatChars = [];
  let wordWidth = 0;

  for (let i = 0; i < flatChars.length; i++) {
    const fc = flatChars[i];
    if (fc.char === '\n') {
      // Flush word then newline
      if (wordBuffer.length > 0) {
        currentLine.push(...wordBuffer);
        lineWidth += wordWidth;
        wordBuffer = [];
        wordWidth = 0;
      }
      lines.push(currentLine);
      currentLine = [];
      lineWidth = 0;
    } else if (fc.char === ' ') {
      // Space: flush word
      if (wordBuffer.length > 0) {
        currentLine.push(...wordBuffer);
        lineWidth += wordWidth;
        wordBuffer = [];
        wordWidth = 0;
      }
      if (lineWidth < innerCols) {
        currentLine.push(fc);
        lineWidth++;
      }
    } else {
      wordBuffer.push(fc);
      wordWidth++;
      // If word alone exceeds line width, force break
      if (wordWidth > innerCols) {
        if (currentLine.length > 0) {
          lines.push(currentLine);
          currentLine = [];
          lineWidth = 0;
        }
        currentLine.push(...wordBuffer);
        lineWidth += wordWidth;
        wordBuffer = [];
        wordWidth = 0;
      } else if (lineWidth + wordWidth > innerCols) {
        // Word doesn't fit on current line
        lines.push(currentLine);
        currentLine = [];
        lineWidth = 0;
      }
    }
  }
  // Flush remaining
  if (wordBuffer.length > 0) {
    if (lineWidth + wordWidth > innerCols && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = [...wordBuffer];
    } else {
      currentLine.push(...wordBuffer);
    }
  }
  if (currentLine.length > 0 || lines.length === 0) {
    lines.push(currentLine);
  }

  // Vertical alignment
  let startRow = 0;
  if (el.valign === 'center') {
    startRow = Math.max(0, Math.floor((innerRows - lines.length) / 2));
  } else if (el.valign === 'bottom') {
    startRow = Math.max(0, innerRows - lines.length);
  }

  // Track if we have overflow
  let overflow = false;

  // Render lines
  for (let li = 0; li < lines.length; li++) {
    const rowIdx = startRow + li;
    if (rowIdx >= innerRows) {
      overflow = true;
      // Paint overflow indicator on last visible row
      if (innerRows > 0) {
        const overflowRow = innerRow + innerRows - 1;
        buf.writeString(innerCol, overflowRow, '…'.padEnd(Math.min(3, innerCols)), theme.fg, bgColor, false, false);
      }
      break;
    }

    const line = lines[li];
    const lineLen = line.length;

    // Horizontal alignment
    let startCol = 0;
    if (el.align === 'center') {
      startCol = Math.max(0, Math.floor((innerCols - lineLen) / 2));
    } else if (el.align === 'right') {
      startCol = Math.max(0, innerCols - lineLen);
    }

    for (let ci = 0; ci < line.length && startCol + ci < innerCols; ci++) {
      const fc = line[ci];
      buf.writeChar(
        innerCol + startCol + ci,
        innerRow + rowIdx,
        fc.char,
        fc.fg,
        bgColor,
        fc.bold,
        fc.italic,
        fc.underline,
        fc.strikethrough,
        fc.dim,
      );
    }
  }

  // Paint cursor in text edit mode
  if (cursor) {
    // Map cursor offset to (line, col) position
    let remaining = cursor.offset;
    let cursorLine = 0;
    let cursorCol = 0;
    for (let li = 0; li < lines.length; li++) {
      if (remaining <= lines[li].length) {
        cursorLine = li;
        cursorCol = remaining;
        break;
      }
      remaining -= lines[li].length;
      // account for the newline/space-wrap
      if (li < lines.length - 1) {
        // wrapped lines don't consume extra character
      }
    }

    const rowIdx = startRow + cursorLine;
    if (rowIdx < innerRows) {
      let startColForLine = 0;
      const lineLen = lines[cursorLine]?.length || 0;
      if (el.align === 'center') {
        startColForLine = Math.max(0, Math.floor((innerCols - lineLen) / 2));
      } else if (el.align === 'right') {
        startColForLine = Math.max(0, innerCols - lineLen);
      }

      const absCol = innerCol + startColForLine + cursorCol;
      const absRow = innerRow + rowIdx;
      if (absCol < innerCol + innerCols && absRow < innerRow + innerRows) {
        const cell = buf.cells[absRow]?.[absCol];
        if (cell) {
          // Accent background with dark text for high-visibility cursor
          cell.bg = theme.accent;
          cell.fg = '#1e1e2e';
        }
      }
    }
  }
}

/**
 * Paint a terminal box placeholder (edit mode).
 */
export function paintTerminalPlaceholder(
  buf: CellBuffer,
  el: TerminalElement,
  canvas: Rect,
  theme: { fg: string; bg: string; accent: string; dimBg: string },
): void {
  const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

  // Fill with dim background
  buf.fillRect(rect.col, rect.row, rect.cols, rect.rows, ' ', null, theme.dimBg);

  // Border
  paintBorder(buf, rect, 'single', theme.accent, theme.dimBg);

  // Label
  const modeIcon = el.mode === 'interactive' ? '▶' : el.mode === 'runOnce' ? '⏵' : '↻';
  const label = ` ${modeIcon} ${el.command} `;
  const labelCol = rect.col + Math.max(1, Math.floor((rect.cols - label.length) / 2));
  const labelRow = rect.row + Math.max(1, Math.floor(rect.rows / 2));

  if (labelRow > rect.row && labelRow < rect.row + rect.rows - 1) {
    buf.writeString(labelCol, labelRow, label.slice(0, rect.cols - 2), theme.accent, theme.dimBg, true);
  }
}

/**
 * Paint all elements on the current slide.
 */
export function paintElements(
  buf: CellBuffer,
  state: EditorState,
  canvas: Rect,
): void {
  const slide = state.file.slides[state.currentSlideIndex];
  if (!slide) return;

  const theme = {
    fg: state.file.theme.fg,
    bg: state.file.theme.bg,
    accent: state.file.theme.accent,
    dimBg: state.file.theme.dimBg,
  };

  // Paint elements in z-order (array order, first = bottom)
  for (const el of slide.elements) {
    const isSelected = state.selection?.elementId === el.id;
    const isEditing = state.mode === 'text_editing' && state.textEditState?.elementId === el.id;

    switch (el.type) {
      case 'rect':
        paintRect(buf, el, canvas, theme);
        break;
      case 'text':
        paintTextBox(
          buf,
          el,
          canvas,
          theme,
          isEditing ? state.textEditState?.cursor : null,
          state.mode !== 'presenting' && el.border === 'none',
        );
        break;
      case 'terminal':
        paintTerminalPlaceholder(buf, el, canvas, theme);
        break;
    }

    // Selection highlight
    if (isSelected && state.mode !== 'text_editing') {
      const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);
      paintSelectionHighlight(buf, rect, theme.accent);
    }
  }
}

/**
 * Paint the creating mode preview outline.
 */
export function paintCreatingPreview(
  buf: CellBuffer,
  state: EditorState,
  canvas: Rect,
): void {
  if (state.mode !== 'creating' || !state.creatingState) return;

  const cs = state.creatingState;
  const rect = elementToCanvasRect(cs.x, cs.y, cs.width, cs.height, canvas);

  // Draw dashed outline
  const accent = state.file.theme.accent;

  // Top/bottom
  for (let c = rect.col; c < rect.col + rect.cols; c++) {
    const ch = (c % 2 === 0) ? '─' : ' ';
    buf.writeChar(c, rect.row, ch, accent, null);
    if (rect.rows > 1) {
      buf.writeChar(c, rect.row + rect.rows - 1, ch, accent, null);
    }
  }

  // Left/right
  for (let r = rect.row + 1; r < rect.row + rect.rows - 1; r++) {
    const ch = (r % 2 === 0) ? '│' : ' ';
    buf.writeChar(rect.col, r, ch, accent, null);
    if (rect.cols > 1) {
      buf.writeChar(rect.col + rect.cols - 1, r, ch, accent, null);
    }
  }

  // Label
  const typeLabel = cs.elementType === 'text' ? 'Text' : cs.elementType === 'rect' ? 'Rect' : 'Terminal';
  const label = ` New ${typeLabel} `;
  const labelCol = rect.col + Math.max(0, Math.floor((rect.cols - label.length) / 2));
  const labelRow = rect.row + Math.max(0, Math.floor(rect.rows / 2));
  buf.writeString(labelCol, labelRow, label, accent, null, true);
}
