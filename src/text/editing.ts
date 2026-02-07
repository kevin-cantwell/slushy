/**
 * High-level text editing operations on span arrays.
 * Re-exports core operations from spans.ts.
 */

export {
  normalizeSpans,
  insertCharAtOffset,
  deleteCharAtOffset,
  toggleFormatOnRange,
  flattenSpansLength,
  flattenSpansText,
} from './spans.js';
