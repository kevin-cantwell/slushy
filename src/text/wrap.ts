/**
 * Word wrap algorithm for text boxes.
 * Greedy line-breaking: break at spaces, force-break words wider than the box.
 */

import type { Span } from '../types.js';

export interface WrappedLine {
  spans: { span: Span; startIdx: number; endIdx: number }[];
  width: number;
}

/**
 * Wrap spans into lines that fit within the given column width.
 * Returns an array of lines, each containing references back to the original spans.
 */
export function wrapSpans(spans: Span[], maxWidth: number): WrappedLine[] {
  if (maxWidth <= 0) return [];

  const lines: WrappedLine[] = [];
  let currentLine: WrappedLine = { spans: [], width: 0 };

  for (const span of spans) {
    let i = 0;
    while (i < span.text.length) {
      const ch = span.text[i];

      if (ch === '\n') {
        lines.push(currentLine);
        currentLine = { spans: [], width: 0 };
        i++;
        continue;
      }

      // Try to fit the character
      if (currentLine.width >= maxWidth) {
        // Line is full, wrap
        lines.push(currentLine);
        currentLine = { spans: [], width: 0 };
      }

      // Add character to current line
      const lastEntry = currentLine.spans[currentLine.spans.length - 1];
      if (lastEntry && lastEntry.span === span && lastEntry.endIdx === i) {
        lastEntry.endIdx = i + 1;
      } else {
        currentLine.spans.push({ span, startIdx: i, endIdx: i + 1 });
      }
      currentLine.width++;
      i++;
    }
  }

  // Don't forget the last line
  lines.push(currentLine);

  return lines;
}
