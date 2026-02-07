/**
 * Editor chrome: top bar, slide list sidebar, bottom bar.
 */

import type { EditorState, Rect } from '../types.js';
import type { CellBuffer } from './buffer.js';

// Chrome dimensions
export const CHROME_TOP = 1;
export const CHROME_BOTTOM = 1;
export const CHROME_LEFT = 6;

/**
 * Paint the top bar into the buffer.
 */
export function paintTopBar(
  buf: CellBuffer,
  state: EditorState,
  themeBg: string,
  themeFg: string,
  accent: string,
): void {
  const { file, currentSlideIndex, mode, dirty } = state;
  const slideCount = file.slides.length;
  const title = file.meta.title || 'Untitled';

  // Fill top bar background
  buf.fillRect(0, 0, buf.cols, 1, ' ', themeFg, accent);

  // Left: title + slide info
  const dirtyMark = dirty ? ' *' : '';
  const left = ` ${title}${dirtyMark} — slide ${currentSlideIndex + 1}/${slideCount}`;
  buf.writeString(0, 0, left, '#1e1e2e', accent, true);

  // Center: mode
  const modeLabel = mode.toUpperCase().replace('_', ' ');
  const modeCol = Math.floor((buf.cols - modeLabel.length) / 2);
  buf.writeString(modeCol, 0, modeLabel, '#1e1e2e', accent, true);

  // Right: help hint
  const right = 'Ctrl+K help ';
  buf.writeString(buf.cols - right.length, 0, right, '#1e1e2e', accent);
}

/**
 * Paint the slide list sidebar.
 */
export function paintSlideList(
  buf: CellBuffer,
  state: EditorState,
  canvas: Rect,
  themeBg: string,
  themeFg: string,
  accent: string,
  dimBg: string,
): void {
  const { file, currentSlideIndex } = state;

  // Fill sidebar background
  buf.fillRect(0, CHROME_TOP, CHROME_LEFT, buf.rows - CHROME_TOP - CHROME_BOTTOM, ' ', themeFg, dimBg);

  // Draw slide numbers
  for (let i = 0; i < file.slides.length; i++) {
    const row = CHROME_TOP + i;
    if (row >= buf.rows - CHROME_BOTTOM) break;

    const isCurrent = i === currentSlideIndex;
    const marker = isCurrent ? '▸' : ' ';
    const label = `${marker}${i + 1}`.padStart(3).padEnd(CHROME_LEFT);
    const fg = isCurrent ? accent : themeFg;
    const bg = isCurrent ? '#45475a' : dimBg;
    buf.writeString(0, row, label, fg, bg, isCurrent);
  }
}

/**
 * Paint the bottom bar with context-sensitive shortcuts.
 */
export function paintBottomBar(
  buf: CellBuffer,
  state: EditorState,
  themeBg: string,
  themeFg: string,
  accent: string,
): void {
  const row = buf.rows - 1;

  // Fill bottom bar background
  buf.fillRect(0, row, buf.cols, 1, ' ', themeFg, '#45475a');

  let text = '';

  switch (state.mode) {
    case 'normal': {
      if (state.selection) {
        const slide = state.file.slides[state.currentSlideIndex];
        const el = slide?.elements.find(e => e.id === state.selection!.elementId);
        if (el) {
          const typeLabel = el.type === 'text' ? 'Text' : el.type === 'rect' ? 'Rect' : 'Terminal';
          text = ` ${typeLabel} | ←↑↓→ move  Shift+Arrow resize  Del delete  [ ] z-order  f format  g bg`;
          if (el.type === 'text') text += '  Enter edit';
          if (el.type === 'terminal') text += '  Enter command';
        }
      } else {
        text = ' T text  R rect  B term  N slide  P present  S save  E title  Tab select';
      }
      break;
    }
    case 'text_editing':
      text = ' Type to edit  Ctrl+B bold  Ctrl+I italic  Ctrl+U underline  Esc exit';
      break;
    case 'creating':
      text = ' ←↑↓→ position  Shift+Arrow size  Enter confirm  Esc cancel';
      break;
    case 'presenting':
      text = ' ←→ navigate  Esc exit  Click terminal to focus';
      break;
    case 'format_menu':
      text = ' ↑↓ section  ←→ pick  Esc close';
      break;
    case 'command_palette':
      text = ' Type to search  Enter select  Esc cancel';
      break;
    case 'prompt':
      // Prompt renders its own bottom bar content
      break;
  }

  buf.writeString(0, row, text.slice(0, buf.cols), themeFg, '#45475a');
}
