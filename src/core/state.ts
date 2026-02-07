/**
 * EditorState factory and helpers.
 */

import type { EditorState, SlushyFile, Slide, Element, DEFAULT_THEME } from '../types.js';
import { nanoid } from 'nanoid';

export function createInitialState(file: SlushyFile, filePath: string): EditorState {
  return {
    file,
    filePath,
    currentSlideIndex: 0,
    selection: null,
    mode: 'normal',
    clipboard: null,
    textEditState: null,
    creatingState: null,
    promptState: null,
    formatMenuState: null,
    dirty: false,
  };
}

export function getCurrentSlide(state: EditorState): Slide | null {
  return state.file.slides[state.currentSlideIndex] || null;
}

export function getSelectedElement(state: EditorState): Element | null {
  if (!state.selection) return null;
  const slide = getCurrentSlide(state);
  if (!slide) return null;
  return slide.elements.find(e => e.id === state.selection!.elementId) || null;
}

export function generateId(): string {
  return `el_${nanoid(8)}`;
}

/**
 * Return a new state with an updated slide (immutable).
 */
export function updateSlide(
  state: EditorState,
  slideIndex: number,
  updater: (slide: Slide) => Slide,
): EditorState {
  const slides = [...state.file.slides];
  const slide = slides[slideIndex];
  if (!slide) return state;
  slides[slideIndex] = updater(slide);
  return {
    ...state,
    file: { ...state.file, slides },
    dirty: true,
  };
}

/**
 * Return a new state with an updated element (immutable).
 */
export function updateElement(
  state: EditorState,
  elementId: string,
  updater: (el: Element) => Element,
): EditorState {
  return updateSlide(state, state.currentSlideIndex, slide => ({
    ...slide,
    elements: slide.elements.map(el =>
      el.id === elementId ? updater(el) : el,
    ),
  }));
}

/**
 * Clamp element coordinates to valid range.
 */
export function clampElement(el: Element): Element {
  return {
    ...el,
    x: Math.max(0, Math.min(100 - el.width, el.x)),
    y: Math.max(0, Math.min(100 - el.height, el.y)),
    width: Math.max(2, Math.min(100, el.width)),
    height: Math.max(2, Math.min(100, el.height)),
  } as Element;
}
