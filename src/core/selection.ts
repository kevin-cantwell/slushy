/**
 * Hit testing and selection logic.
 */

import type { Element, Rect, Selection } from '../types.js';
import { elementToCanvasRect } from '../renderer/layout.js';

/**
 * Find the topmost element under a click position (in terminal cell coordinates).
 * Returns the element or null. Elements are tested in reverse z-order (top first).
 */
export function hitTest(
  elements: Element[],
  col: number,
  row: number,
  canvas: Rect,
): Element | null {
  // Reverse iterate — last element is topmost
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

    if (
      col >= rect.col &&
      col < rect.col + rect.cols &&
      row >= rect.row &&
      row < rect.row + rect.rows
    ) {
      return el;
    }
  }
  return null;
}

/**
 * Determine if a click is on the edge of an element (for resize).
 * Returns the edge type or null.
 */
export type EdgeType = 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | null;

export function hitTestEdge(
  el: Element,
  col: number,
  row: number,
  canvas: Rect,
  edgeWidth: number = 1,
): EdgeType {
  const rect = elementToCanvasRect(el.x, el.y, el.width, el.height, canvas);

  const onLeft = col >= rect.col && col < rect.col + edgeWidth;
  const onRight = col >= rect.col + rect.cols - edgeWidth && col < rect.col + rect.cols;
  const onTop = row >= rect.row && row < rect.row + edgeWidth;
  const onBottom = row >= rect.row + rect.rows - edgeWidth && row < rect.row + rect.rows;

  if (onTop && onLeft) return 'top-left';
  if (onTop && onRight) return 'top-right';
  if (onBottom && onLeft) return 'bottom-left';
  if (onBottom && onRight) return 'bottom-right';
  if (onTop) return 'top';
  if (onBottom) return 'bottom';
  if (onLeft) return 'left';
  if (onRight) return 'right';
  return null;
}

/**
 * Get the next element ID for Tab cycling.
 */
export function getNextElementId(
  elements: Element[],
  currentId: string | null,
  reverse: boolean = false,
): string | null {
  if (elements.length === 0) return null;

  if (!currentId) {
    return reverse ? elements[elements.length - 1].id : elements[0].id;
  }

  const idx = elements.findIndex(e => e.id === currentId);
  if (idx < 0) return elements[0].id;

  if (reverse) {
    return elements[(idx - 1 + elements.length) % elements.length].id;
  }
  return elements[(idx + 1) % elements.length].id;
}
