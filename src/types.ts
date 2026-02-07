// ─── Cell Buffer ───

export interface Cell {
  char: string;
  fg: string | null;
  bg: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  dim: boolean;
}

// ─── Geometry ───

export interface Rect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

// ─── Rich Text ───

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  dim?: boolean;
  fg?: string;
}

export type TextAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'center' | 'bottom';
export type BorderStyle = 'none' | 'single' | 'double' | 'rounded' | 'heavy';

// ─── Elements ───

export interface BaseElement {
  type: string;
  id: string;
  x: number;      // 0-100 percentage of logical canvas
  y: number;
  width: number;
  height: number;
}

export interface TextElement extends BaseElement {
  type: 'text';
  content: Span[];
  bg: string | null;
  align: TextAlign;
  valign: VAlign;
  border: BorderStyle;
}

export interface RectElement extends BaseElement {
  type: 'rect';
  bg: string | null;
  border: BorderStyle;
  borderColor: string | null;
}

export interface TerminalElement extends BaseElement {
  type: 'terminal';
  command: string;
  mode: 'interactive' | 'runOnce' | 'refreshInterval';
  interval?: number;
}

export type Element = TextElement | RectElement | TerminalElement;

// ─── Slides ───

export interface Slide {
  bg: string | null;
  elements: Element[];
}

// ─── Theme ───

export interface Theme {
  bg: string;
  fg: string;
  accent: string;
  dimBg: string;
}

// ─── File Format ───

export interface SlushyFile {
  version: number;
  meta: {
    title?: string;
    author?: string;
    created?: string;
    modified?: string;
  };
  theme: Theme;
  slides: Slide[];
  [key: string]: unknown; // preserve unknown keys
}

// ─── Editor State ───

export type Mode = 'normal' | 'text_editing' | 'creating' | 'presenting' | 'command_palette' | 'prompt' | 'format_menu';

export type CreatingType = 'text' | 'rect' | 'terminal';

export interface Selection {
  elementId: string;
}

export interface TextCursor {
  offset: number;
  anchorOffset: number | null;
  pendingStyle: Partial<Span> | null;
}

export interface TextEditState {
  elementId: string;
  cursor: TextCursor;
}

export interface CreatingState {
  elementType: CreatingType;
  x: number;
  y: number;
  width: number;
  height: number;
  dragging: boolean;
  dragStartCol?: number;
  dragStartRow?: number;
}

export type PromptPurpose =
  | { type: 'terminalCommand'; elementId: string }
  | { type: 'title' };

export interface PromptState {
  label: string;
  value: string;
  cursorPos: number;
  purpose: PromptPurpose;
}

export interface FormatMenuState {
  section: number;    // 0=bg, 1=fg, 2=border
  itemIndex: number;  // index within current section
}

export interface EditorState {
  file: SlushyFile;
  filePath: string;
  currentSlideIndex: number;
  selection: Selection | null;
  mode: Mode;
  clipboard: Element | null;
  textEditState: TextEditState | null;
  creatingState: CreatingState | null;
  promptState: PromptState | null;
  formatMenuState: FormatMenuState | null;
  dirty: boolean; // unsaved changes
}

// ─── Input Events ───

export type MouseAction = 'down' | 'up' | 'move';

export type InputEvent =
  | { type: 'key'; key: string; ctrl: boolean; shift: boolean; alt: boolean }
  | { type: 'mouse'; action: MouseAction; button: number; col: number; row: number }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'paste'; text: string };

// ─── Commands (Undo/Redo) ───

export interface Command {
  type: string;
  apply(state: EditorState): EditorState;
  reverse(state: EditorState): EditorState;
}

// ─── Helpers ───

export function defaultCell(bg: string | null = null): Cell {
  return {
    char: ' ',
    fg: null,
    bg,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    dim: false,
  };
}

export function cellsEqual(a: Cell, b: Cell): boolean {
  return (
    a.char === b.char &&
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strikethrough === b.strikethrough &&
    a.dim === b.dim
  );
}

export const DEFAULT_THEME: Theme = {
  bg: '#1e1e2e',
  fg: '#cdd6f4',
  accent: '#89b4fa',
  dimBg: '#313244',
};
