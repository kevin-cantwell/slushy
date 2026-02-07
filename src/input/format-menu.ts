/**
 * Format menu input handler.
 * Navigates between bg/fg/border sections and applies changes live.
 */

import type { InputEvent, EditorState, TextElement, RectElement, Span, BorderStyle, FormatMenuState } from '../types.js';
import type { InputContext } from './router.js';
import { getSelectedElement } from '../core/state.js';
import { ChangePropertyCommand, SetTextContentCommand } from '../core/commands/text.js';

// Catppuccin Mocha preset colors for the format menu
export const PRESET_COLORS: (string | null)[] = [
  null,           // default (theme color)
  '#89b4fa',      // blue
  '#a6e3a1',      // green
  '#f9e2af',      // yellow
  '#fab387',      // peach
  '#f38ba8',      // red
  '#cba6f7',      // mauve
  '#94e2d5',      // teal
  '#74c7ec',      // sapphire
  '#f5c2e7',      // pink
];

export const BORDER_STYLES: BorderStyle[] = ['none', 'single', 'double', 'rounded', 'heavy'];

const SECTION_COUNT = 3; // bg, fg, border

function sectionItemCount(section: number): number {
  if (section === 2) return BORDER_STYLES.length;
  return PRESET_COLORS.length;
}

/** Get the current item index for a given section based on the element's current value. */
export function getCurrentIndex(el: TextElement | RectElement, section: number): number {
  if (section === 0) {
    // Background
    return Math.max(0, PRESET_COLORS.indexOf(el.bg));
  }
  if (section === 1) {
    // Foreground / text color / border color
    if (el.type === 'text') {
      const fg = el.content[0]?.fg || null;
      return Math.max(0, PRESET_COLORS.indexOf(fg));
    }
    if (el.type === 'rect') {
      return Math.max(0, PRESET_COLORS.indexOf(el.borderColor));
    }
  }
  if (section === 2) {
    // Border style
    return Math.max(0, BORDER_STYLES.indexOf(el.border));
  }
  return 0;
}

export function createFormatMenuState(el: TextElement | RectElement): FormatMenuState {
  return {
    section: 0,
    itemIndex: getCurrentIndex(el, 0),
  };
}

export function handleFormatMenuInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
): EditorState {
  if (event.type !== 'key') return state;
  if (!state.formatMenuState || !state.selection) return closeMenu(state);

  const el = getSelectedElement(state);
  if (!el || (el.type !== 'text' && el.type !== 'rect')) return closeMenu(state);

  const menu = state.formatMenuState;

  // Escape: close menu
  if (event.key === 'escape') {
    return closeMenu(state);
  }

  // Up/Down: navigate sections
  if (event.key === 'up' || event.key === 'down') {
    const dir = event.key === 'up' ? -1 : 1;
    const newSection = Math.max(0, Math.min(SECTION_COUNT - 1, menu.section + dir));
    if (newSection === menu.section) return state;
    // When switching sections, snap to the element's current value
    const newIndex = getCurrentIndex(el as TextElement | RectElement, newSection);
    return {
      ...state,
      formatMenuState: { section: newSection, itemIndex: newIndex },
    };
  }

  // Left/Right: navigate within section and apply
  if (event.key === 'left' || event.key === 'right') {
    const dir = event.key === 'left' ? -1 : 1;
    const max = sectionItemCount(menu.section);
    const newIndex = Math.max(0, Math.min(max - 1, menu.itemIndex + dir));
    if (newIndex === menu.itemIndex) return state;

    const newState = {
      ...state,
      formatMenuState: { ...menu, itemIndex: newIndex },
    };

    return applyChange(newState, el as TextElement | RectElement, menu.section, newIndex, ctx);
  }

  return state;
}

function applyChange(
  state: EditorState,
  el: TextElement | RectElement,
  section: number,
  itemIndex: number,
  ctx: InputContext,
): EditorState {
  if (section === 0) {
    // Background
    const newBg = PRESET_COLORS[itemIndex];
    const cmd = new ChangePropertyCommand(el.id, 'bg', el.bg, newBg);
    return ctx.commandStack.execute(cmd, state);
  }

  if (section === 1) {
    // Foreground
    if (el.type === 'text') {
      const newFg = PRESET_COLORS[itemIndex];
      const oldContent = el.content;
      const newContent = el.content.map(s => ({
        ...s,
        fg: newFg || undefined,
      })) as Span[];
      const cmd = new SetTextContentCommand(el.id, oldContent, newContent);
      return ctx.commandStack.execute(cmd, state);
    }
    if (el.type === 'rect') {
      const newColor = PRESET_COLORS[itemIndex];
      const cmd = new ChangePropertyCommand(el.id, 'borderColor', el.borderColor, newColor);
      return ctx.commandStack.execute(cmd, state);
    }
  }

  if (section === 2) {
    // Border style
    const newBorder = BORDER_STYLES[itemIndex];
    const cmd = new ChangePropertyCommand(el.id, 'border', el.border, newBorder);
    return ctx.commandStack.execute(cmd, state);
  }

  return state;
}

function closeMenu(state: EditorState): EditorState {
  return {
    ...state,
    mode: 'normal',
    formatMenuState: null,
  };
}
