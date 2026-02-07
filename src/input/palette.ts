/**
 * Command palette input handler.
 * Fuzzy search over available actions.
 */

import type { InputEvent, EditorState, Mode } from '../types.js';
import type { InputContext } from './router.js';

export interface PaletteAction {
  label: string;
  description: string;
  action: (state: EditorState, ctx: InputContext) => EditorState;
}

export interface PaletteState {
  query: string;
  selectedIndex: number;
  actions: PaletteAction[];
  filtered: PaletteAction[];
}

export function createPaletteState(state: EditorState, ctx: InputContext): PaletteState {
  const actions = getAllActions(state, ctx);
  return {
    query: '',
    selectedIndex: 0,
    actions,
    filtered: actions,
  };
}

function getAllActions(_state: EditorState, _ctx: InputContext): PaletteAction[] {
  return [
    { label: 'New Text Box', description: 'Create a text box element', action: (s) => ({ ...s, mode: 'creating' as const, creatingState: { elementType: 'text' as const, x: 35, y: 40, width: 30, height: 20, dragging: false } }) },
    { label: 'New Rectangle', description: 'Create a rectangle element', action: (s) => ({ ...s, mode: 'creating' as const, creatingState: { elementType: 'rect' as const, x: 35, y: 40, width: 30, height: 20, dragging: false } }) },
    { label: 'New Terminal Box', description: 'Create a terminal box element', action: (s) => ({ ...s, mode: 'creating' as const, creatingState: { elementType: 'terminal' as const, x: 35, y: 40, width: 30, height: 20, dragging: false } }) },
    { label: 'New Slide (N)', description: 'Add a slide after current', action: (s) => s },
    { label: 'Delete Slide', description: 'Remove current slide', action: (s) => s },
    { label: 'Present (P)', description: 'Start presentation mode', action: (s) => ({ ...s, mode: 'presenting' as const, selection: null, textEditState: null }) },
    { label: 'Edit Title (E)', description: 'Change presentation title', action: (s) => ({
      ...s,
      mode: 'prompt' as Mode,
      promptState: {
        label: 'Title',
        value: s.file.meta.title || '',
        cursorPos: (s.file.meta.title || '').length,
        purpose: { type: 'title' as const },
      },
    }) },
    { label: 'Save (S)', description: 'Save the file', action: (s, ctx) => { ctx.save(); return { ...s, dirty: false }; } },
    { label: 'Quit (Ctrl+Q)', description: 'Exit Slushy', action: (s, ctx) => { ctx.quit(); return s; } },
  ];
}

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

function filterActions(actions: PaletteAction[], query: string): PaletteAction[] {
  if (!query) return actions;
  return actions.filter(a => fuzzyMatch(query, a.label) || fuzzyMatch(query, a.description));
}

export function handlePaletteInput(
  event: InputEvent,
  state: EditorState,
  ctx: InputContext,
  palette: PaletteState,
): { state: EditorState; palette: PaletteState | null } {
  if (event.type !== 'key') return { state, palette };

  // Escape: close
  if (event.key === 'escape') {
    return { state: { ...state, mode: 'normal' }, palette: null };
  }

  // Enter: execute selected action
  if (event.key === 'enter') {
    const action = palette.filtered[palette.selectedIndex];
    if (action) {
      const newState = action.action(state, ctx);
      return { state: { ...newState, mode: newState.mode === 'presenting' || newState.mode === 'creating' || newState.mode === 'prompt' ? newState.mode : 'normal' }, palette: null };
    }
    return { state: { ...state, mode: 'normal' }, palette: null };
  }

  // Up/Down: navigate
  if (event.key === 'up') {
    return {
      state,
      palette: {
        ...palette,
        selectedIndex: Math.max(0, palette.selectedIndex - 1),
      },
    };
  }
  if (event.key === 'down') {
    return {
      state,
      palette: {
        ...palette,
        selectedIndex: Math.min(palette.filtered.length - 1, palette.selectedIndex + 1),
      },
    };
  }

  // Backspace
  if (event.key === 'backspace') {
    const newQuery = palette.query.slice(0, -1);
    const filtered = filterActions(palette.actions, newQuery);
    return {
      state,
      palette: {
        ...palette,
        query: newQuery,
        filtered,
        selectedIndex: 0,
      },
    };
  }

  // Printable character: add to query
  if (!event.ctrl && !event.alt && event.key.length === 1) {
    const newQuery = palette.query + event.key;
    const filtered = filterActions(palette.actions, newQuery);
    return {
      state,
      palette: {
        ...palette,
        query: newQuery,
        filtered,
        selectedIndex: 0,
      },
    };
  }

  return { state, palette };
}
