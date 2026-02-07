/**
 * Span array operations: normalize, split, merge, insert, delete, format.
 */

import type { Span } from '../types.js';

// ─── Style Comparison ───

function spanStylesEqual(a: Span, b: Span): boolean {
  return (
    (a.bold || false) === (b.bold || false) &&
    (a.italic || false) === (b.italic || false) &&
    (a.underline || false) === (b.underline || false) &&
    (a.strikethrough || false) === (b.strikethrough || false) &&
    (a.dim || false) === (b.dim || false) &&
    (a.fg || undefined) === (b.fg || undefined)
  );
}

// ─── Normalize ───

/**
 * Enforce span invariants:
 * 1. No empty spans (except: keep at least one span for empty text boxes)
 * 2. No adjacent spans with identical formatting → merge them
 */
export function normalizeSpans(spans: Span[]): Span[] {
  // Remove empty spans
  let result = spans.filter(s => s.text.length > 0);

  // Merge adjacent spans with same style
  const merged: Span[] = [];
  for (const span of result) {
    if (merged.length > 0 && spanStylesEqual(merged[merged.length - 1], span)) {
      merged[merged.length - 1] = {
        ...merged[merged.length - 1],
        text: merged[merged.length - 1].text + span.text,
      };
    } else {
      merged.push({ ...span });
    }
  }

  // Keep at least one span
  if (merged.length === 0) {
    return [{ text: '' }];
  }

  return merged;
}

// ─── Offset Mapping ───

/**
 * Map a flat character offset to (spanIndex, charIndexWithinSpan).
 */
export function offsetToSpanPosition(
  spans: Span[],
  offset: number,
): { spanIndex: number; charIndex: number } {
  let remaining = offset;
  for (let i = 0; i < spans.length; i++) {
    if (remaining <= spans[i].text.length) {
      return { spanIndex: i, charIndex: remaining };
    }
    remaining -= spans[i].text.length;
  }
  // Past end — return end of last span
  const lastIdx = Math.max(0, spans.length - 1);
  return {
    spanIndex: lastIdx,
    charIndex: spans[lastIdx]?.text.length || 0,
  };
}

/**
 * Total flattened text length.
 */
export function flattenSpansLength(spans: Span[]): number {
  return spans.reduce((sum, s) => sum + s.text.length, 0);
}

/**
 * Flatten spans to a single string.
 */
export function flattenSpansText(spans: Span[]): string {
  return spans.map(s => s.text).join('');
}

// ─── Insert ───

/**
 * Insert a character at a flat offset, respecting pending style.
 * Returns the new span array (not normalized).
 */
export function insertCharAtOffset(
  spans: Span[],
  offset: number,
  char: string,
  pendingStyle: Partial<Span> | null,
): { content: Span[] } {
  const { spanIndex, charIndex } = offsetToSpanPosition(spans, offset);
  const result = spans.map(s => ({ ...s }));

  if (result.length === 0) {
    // Empty content
    return {
      content: [{
        text: char,
        ...pendingStyle,
      }],
    };
  }

  const targetSpan = result[spanIndex];

  if (!pendingStyle || spanStylesEqual({ text: '', ...pendingStyle } as Span, targetSpan)) {
    // Insert into existing span
    targetSpan.text = targetSpan.text.slice(0, charIndex) + char + targetSpan.text.slice(charIndex);
    return { content: result };
  }

  // Different style: split span and insert new one
  const before = targetSpan.text.slice(0, charIndex);
  const after = targetSpan.text.slice(charIndex);

  const newSpan: Span = {
    text: char,
    bold: pendingStyle.bold,
    italic: pendingStyle.italic,
    underline: pendingStyle.underline,
    strikethrough: pendingStyle.strikethrough,
    dim: pendingStyle.dim,
    fg: pendingStyle.fg,
  };

  const newSpans: Span[] = [];
  for (let i = 0; i < result.length; i++) {
    if (i === spanIndex) {
      if (before.length > 0) newSpans.push({ ...targetSpan, text: before });
      newSpans.push(newSpan);
      if (after.length > 0) newSpans.push({ ...targetSpan, text: after });
    } else {
      newSpans.push(result[i]);
    }
  }

  return { content: newSpans };
}

// ─── Delete ───

/**
 * Delete a character at a flat offset.
 * Returns the new span array (not normalized).
 */
export function deleteCharAtOffset(spans: Span[], offset: number): Span[] {
  const { spanIndex, charIndex } = offsetToSpanPosition(spans, offset);
  const result = spans.map(s => ({ ...s }));

  if (spanIndex >= result.length) return result;

  const span = result[spanIndex];
  if (charIndex >= span.text.length) return result;

  span.text = span.text.slice(0, charIndex) + span.text.slice(charIndex + 1);
  return result;
}

// ─── Format ───

/**
 * Toggle a formatting attribute on a range [start, end) of flat offsets.
 * Returns the new span array (not normalized).
 */
export function toggleFormatOnRange(
  spans: Span[],
  start: number,
  end: number,
  attr: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'dim',
): Span[] {
  if (start >= end) return spans;

  // Determine if we should turn it on or off
  // If all characters in range already have the attribute, turn it off. Otherwise, turn it on.
  let allHaveAttr = true;
  let offset = 0;
  for (const span of spans) {
    const spanEnd = offset + span.text.length;
    if (spanEnd > start && offset < end) {
      if (!span[attr]) {
        allHaveAttr = false;
        break;
      }
    }
    offset = spanEnd;
  }
  const targetValue = !allHaveAttr;

  // Split spans at range boundaries, then apply
  let result = splitAtOffset([...spans.map(s => ({ ...s }))], start);
  result = splitAtOffset(result, end);

  // Apply to all spans in range
  offset = 0;
  for (const span of result) {
    const spanEnd = offset + span.text.length;
    if (offset >= start && spanEnd <= end && span.text.length > 0) {
      (span as any)[attr] = targetValue;
    }
    offset = spanEnd;
  }

  return result;
}

/**
 * Split spans at a flat offset, so that a span boundary exists at that offset.
 */
function splitAtOffset(spans: Span[], offset: number): Span[] {
  let cumulative = 0;
  const result: Span[] = [];

  for (const span of spans) {
    const spanEnd = cumulative + span.text.length;

    if (cumulative < offset && offset < spanEnd) {
      // Split this span
      const splitAt = offset - cumulative;
      result.push({ ...span, text: span.text.slice(0, splitAt) });
      result.push({ ...span, text: span.text.slice(splitAt) });
    } else {
      result.push(span);
    }

    cumulative = spanEnd;
  }

  return result;
}
