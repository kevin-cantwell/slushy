# Slushy — Terminal Presentation Editor

A terminal-based WYSIWYG presentation editor. Think PowerPoint, but in the terminal.

---

## Architecture

### Tech Stack

- **Language:** TypeScript (strict mode)
- **Runtime:** Node.js >=20 (via tsx for dev, tsup for distribution)
- **Terminal rendering:** Direct ANSI escape sequences via custom cell buffer
- **Styling:** chalk for color/formatting helpers
- **Mouse handling:** SGR mouse mode (xterm-style) via raw stdin parsing
- **Terminal emulation:** xterm-headless (from the xterm.js project) for parsing PTY output
- **PTY:** node-pty for terminal box command execution — **optional dependency**, gracefully degraded
- **File format:** JSON (`.slushy` files)
- **Key handling:** Raw stdin with custom keypress parser
- **CLI framework:** commander for subcommands (`slushy new`, `slushy edit`, `slushy present`)

### Why raw ANSI instead of Ink?

Ink is great for structured CLI layouts, but a freeform canvas editor needs:
- **Exact cursor positioning** — place characters at arbitrary (col, row) positions
- **Mouse coordinate tracking** — SGR mouse mode gives exact cell coordinates for click/drag
- **Overlapping elements** — elements overlap with z-order, requiring a compositing buffer
- **Per-cell styling** — each character cell has independent fg/bg/attributes

Our approach: maintain an in-memory **cell buffer** (2D array of styled characters) the size of the terminal. Each render cycle: clear the buffer, paint elements back-to-front by z-order, then diff against the previous frame and emit only the changed cells to stdout.

---

## Rendering Architecture

### Cell Buffer

The renderer maintains a 2D grid of `Cell` objects matching the terminal dimensions:

```typescript
interface Cell {
  char: string;       // single character (or space)
  fg: string | null;  // foreground color (hex)
  bg: string | null;  // background color (hex)
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  dim: boolean;
}
```

Cells are compared by value. Two cells with identical fields produce no diff output. The buffer is allocated once and reused — clear means overwriting every cell with the background default, not reallocating.

### Render Pipeline

1. **Resize** — on SIGWINCH, update terminal dimensions and reallocate the buffer
2. **Clear** — fill buffer with slide background color
3. **Layout** — convert each element's grid coords to cell coords based on terminal size (see Coordinate System)
4. **Paint** — iterate elements in z-order (lowest first), stamp each into the buffer
5. **Diff** — compare current buffer to previous frame, cell by cell
6. **Flush** — emit ANSI sequences only for changed cells (cursor positioning + styled characters)

We use the alternate screen buffer (`\x1b[?1049h`) and hide the cursor during flush to prevent flicker.

### Event Loop & Render Scheduling

The app uses a single-threaded event loop with **batched rendering**:

```
stdin data → parse input events → enqueue state mutations → mark dirty → schedule render
```

Rendering is **not** triggered per-event. Instead, we use a dirty flag + `setImmediate`:

```typescript
let dirty = false;

function markDirty() {
  if (!dirty) {
    dirty = true;
    setImmediate(render);  // coalesce: one render per event loop tick
  }
}

function render() {
  dirty = false;
  // clear → layout → paint → diff → flush
}
```

This means rapid input (typing, PTY output bursts) coalesces into a single render per tick. No frame rate cap needed — we render exactly once after each batch of events settles. For PTY output, the `data` event handler writes into the xterm-headless instance and calls `markDirty()`. Even if a child process produces 10KB of output in one tick, we render once.

### Chrome Rendering

The editor UI chrome (top bar, slide list, bottom toolbar) is painted into the buffer as fixed regions. The slide canvas occupies the remaining space. Chrome regions are painted first, then the canvas is painted into its bounded area — no element can bleed into chrome.

```
┌──────────────────────────────────────────────────────┐
│ top bar (1 row)                                       │
├─────┬────────────────────────────────────────────────┤
│slide│                                                 │
│list │           canvas area                           │
│(6c) │                                                 │
├─────┴────────────────────────────────────────────────┤
│ bottom bar (1 row)                                    │
└──────────────────────────────────────────────────────┘
```

---

## Coordinate System

### The Problem with Raw Percentages

Terminal cells are not square. A typical cell is roughly 2:1 (height:width in pixels). Storing positions as raw percentages of (cols, rows) means a "50% x 50%" box renders as a wide rectangle, and the distortion ratio varies across terminals and font sizes. This breaks the WYSIWYG promise.

### The Solution: Aspect-Ratio-Corrected Virtual Grid

We define a **virtual canvas** with a fixed logical aspect ratio of **16:9** (matching standard presentation slides). Element positions and sizes are stored as percentages of this logical canvas.

At render time, we fit the 16:9 logical canvas into the available terminal cell area using letterboxing/pillarboxing:

```typescript
function computeCanvasRect(termCols: number, termRows: number): Rect {
  // Terminal cells are ~2:1 (each cell is about twice as tall as wide)
  // So effective pixel-like width = termCols, effective height = termRows * 2
  const cellAspect = 2.0; // height/width ratio of a terminal cell
  const targetAspect = 16 / 9;

  const effectiveWidth = termCols;
  const effectiveHeight = termRows * cellAspect;

  if (effectiveWidth / effectiveHeight > targetAspect) {
    // Terminal is wider than 16:9 → pillarbox (black bars on sides)
    const canvasRows = termRows;
    const canvasCols = Math.floor(targetAspect * termRows * cellAspect);
    const offsetCol = Math.floor((termCols - canvasCols) / 2);
    return { col: offsetCol, row: 0, cols: canvasCols, rows: canvasRows };
  } else {
    // Terminal is taller than 16:9 → letterbox (black bars top/bottom)
    const canvasCols = termCols;
    const canvasRows = Math.floor(termCols / (targetAspect * cellAspect));
    const offsetRow = Math.floor((termRows - canvasRows) / 2);
    return { col: 0, row: offsetRow, cols: canvasCols, rows: canvasRows };
  }
}
```

**The cellAspect ratio (2.0) is a reasonable default.** We don't try to detect the actual cell size — that's fragile and unreliable. 2.0 works well across the vast majority of monospace fonts and terminal emulators. If we're wrong by 10%, a circle looks slightly oval. That's acceptable. Trying to be pixel-perfect in a terminal is a fool's errand.

Elements stored at `(x: 50, y: 50, width: 20, height: 20)` will always appear centered and approximately square on any terminal size. The letterbox/pillarbox bars are painted with the theme's background color.

### Grid Snapping

In edit mode, element positions snap to a **1% grid** (100x100 logical positions). This is coarse enough to prevent fiddly pixel-pushing and fine enough for any layout. Snapping is applied on move/resize, not on render.

---

## Core Concepts

### Modes

The editor has a strict modal hierarchy. At any moment, exactly one mode is active. Input routing is determined entirely by the current mode — there is no ambiguity about what a keystroke does.

```
NORMAL → TEXT_EDITING (Enter on text box)
NORMAL → CREATING    (Ctrl+T / Ctrl+R / Ctrl+B)
NORMAL → PRESENTING  (Ctrl+P)
NORMAL → COMMAND_PALETTE (Ctrl+K)

TEXT_EDITING → NORMAL (Escape)
CREATING    → NORMAL (Escape, or placement completes)
PRESENTING  → NORMAL (Q or Escape)
COMMAND_PALETTE → NORMAL (Escape, or action selected)
```

| Mode | Description | Input routing |
|------|-------------|---------------|
| **Normal** | Default. Select, move, resize elements. | Arrow keys move/resize, Tab cycles, Delete removes. Single-letter keys are DEAD (no accidental actions). |
| **Text editing** | Cursor inside a text box. | All keystrokes go to the text editor. Only Escape exits. |
| **Creating** | Placing a new element. | Arrow keys position, Shift+Arrow sizes, Enter confirms, Escape cancels. Mouse click+drag also works. |
| **Presenting** | Full-screen playback. | Left/Right navigate slides. If a terminal box is focused, keys forward to it. |
| **Command palette** | Fuzzy action search. | Keys go to the search input. |

**Critical decision: no bare single-letter hotkeys in Normal mode.** The old plan used `T`, `R`, `B` for element creation. These conflict with any future feature that uses letter keys and train users to fear their keyboard. All actions use `Ctrl+` prefixes or the command palette.

### Elements

Every slide is a flat, ordered list of positioned elements. The order determines z-index (last element in the array paints on top).

**1. Text Box**
- Position: (x%, y%, width%, height%) of the logical canvas
- Content: array of styled spans (see Rich Text Model below)
- Box-level properties: background color, text alignment (left/center/right), border style (none/single/double/rounded/heavy), vertical alignment (top/center/bottom)
- **Overflow behavior:** text that exceeds the box height is **clipped with a fade indicator** (the bottom row renders as dimmed "…" characters). In edit mode, the bottom bar shows "⚠ overflow" when content is clipped. There is no scrolling — if it doesn't fit, make the box bigger or trim the text. This is a presentation tool, not a document editor.

**2. Rectangle**
- Position: (x%, y%, width%, height%)
- Background fill color, border style, border color
- Used for visual grouping, decoration, slide dividers

**3. Terminal Box**
- Position: (x%, y%, width%, height%)
- Shell command to execute
- Mode: `interactive` (default), `runOnce`, or `refreshInterval` (with interval in seconds)
- In edit mode: renders a styled placeholder showing the command and mode
- In present mode: spawns a PTY and renders live output (see Terminal Box Architecture)
- **Optional feature.** If node-pty is not installed, terminal boxes render a message: "node-pty not installed — run `npm install node-pty` to enable live terminals." The editor and all other features work normally.

### Slides

- Ordered array, each slide owns an array of elements
- Per-slide background color (inherits from theme if not set)
- No transitions in v1 — slides cut instantly. Transition infrastructure is not worth building until the core is solid.

---

## State Management

This is the core of the editor. Getting it wrong means either a buggy undo system or a complete rewrite.

### Immutable State Tree

The entire editor state lives in a single immutable tree:

```typescript
interface EditorState {
  slides: Slide[];
  currentSlideIndex: number;
  selection: Selection | null;    // which element is selected, if any
  mode: Mode;
  clipboard: Element | null;
  textEditState: TextEditState | null;  // only set when mode === TEXT_EDITING
  creatingState: CreatingState | null;  // only set when mode === CREATING
}

interface Slide {
  bg: string;
  elements: Element[];
}

interface Selection {
  elementId: string;
}

type Mode = 'normal' | 'text_editing' | 'creating' | 'presenting' | 'command_palette';
```

State is **never mutated in place**. Every change produces a new state object. This makes undo/redo trivial and eliminates an entire class of bugs (stale references, partial updates, render-before-commit).

### Command Pattern for Undo/Redo

Every user action that modifies the document (not UI-only state like selection) is a **Command**:

```typescript
interface Command {
  type: string;
  // Enough data to apply and reverse
  apply(state: EditorState): EditorState;
  reverse(state: EditorState): EditorState;
}
```

Examples:
- `MoveElementCommand { elementId, fromX, fromY, toX, toY }`
- `ResizeElementCommand { elementId, fromBounds, toBounds }`
- `InsertTextCommand { elementId, position, text, style }`
- `DeleteElementCommand { elementId, element, index }` (stores the deleted element for undo)
- `ChangePropertyCommand { elementId, property, oldValue, newValue }`

The undo stack is an array of applied commands. Redo stack is an array of reversed commands. On undo, pop from undo stack, call `reverse()`, push to redo. On redo, the opposite. Any new command clears the redo stack.

**Coalescing:** Typing individual characters produces one command per keystroke, but we coalesce consecutive `InsertTextCommand`s into a single undo entry. A 500ms debounce timer groups character insertions. Moving an element with arrow keys similarly coalesces until the key is released (or a 300ms pause).

### What Is NOT Undoable

- Slide navigation (switching slides)
- Selection changes
- Mode transitions
- Clipboard operations (copy)
- Saving to disk

These are UI state changes, not document mutations.

---

## Rich Text Editing

This is the hardest part of the editor. It is effectively a miniature rich text engine.

### Data Model

Text content is an array of **spans**:

```typescript
interface Span {
  text: string;        // The text content (non-empty)
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  dim?: boolean;
  fg?: string;         // hex color, or omit for theme default
}
```

Invariants (enforced after every edit operation):
1. No empty spans. If a span's text becomes `""`, remove it.
2. No adjacent spans with identical formatting. If two neighbors have the same style, merge them.
3. Content array is never empty for a text box. Minimum: `[{ text: "" }]` (empty box with cursor).

### Cursor Model

The cursor is a **position** within the flattened text:

```typescript
interface TextCursor {
  offset: number;         // character offset in the flattened text (0 = before first char)
  anchorOffset: number | null;  // non-null when there's a selection
  pendingStyle: SpanStyle | null; // style to apply to next typed character
}
```

To map `offset` to a specific span: walk the spans, accumulating lengths, until we find which span contains the offset. This gives us `(spanIndex, charIndexWithinSpan)`.

### Editing Operations

**Insert character at cursor:**
1. Find the span containing the cursor offset
2. If the cursor's `pendingStyle` matches the span's style (or pendingStyle is null): insert the character into the span at the local offset
3. If styles differ: split the span at the cursor position, insert a new span with the pending style between the two halves
4. Normalize (remove empty spans, merge adjacent same-style spans)

**Delete character (backspace/delete):**
1. Find the span containing the target character
2. Remove the character from the span
3. Normalize

**Toggle formatting on selection:**
1. Determine the range `[anchorOffset, offset)` (sorted)
2. Find all spans overlapping the range
3. For each span: if partially overlapping, split at the range boundary
4. For each fully-covered span: toggle the formatting attribute
5. Normalize

**Key insight:** every operation is: locate spans → possibly split → modify → normalize. The `normalize()` function is the safety net that keeps invariants intact. It runs after every edit. It is small and fast (linear scan of the span array).

### Word Wrap

Word wrap is computed at render time, not stored in the model. Given a text box's cell width (from layout), we:

1. Flatten all spans into a single string
2. Run a greedy line-breaking algorithm (break at spaces, hyphenate words wider than the box)
3. Map each line back to span ranges for styled rendering

Word wrap is recomputed on every render for the visible slide only. For a typical slide with <10 text boxes and <500 characters each, this is sub-millisecond.

---

## Terminal Box Architecture

A terminal box in present mode is a **bounded terminal emulator**. This is the most complex feature in Slushy and we handle it by standing on the shoulders of xterm.js rather than writing our own VT100 parser.

### Why xterm-headless

The child PTY produces raw VT100 output (cursor movement, colors, clearing, scrolling). Parsing this correctly is writing a terminal emulator. We don't. We use **xterm-headless** — the same parser that powers VS Code's terminal — in headless mode. It maintains a virtual screen buffer that we read from on each render.

### Lifecycle

1. **Slide enter (present mode):** For each terminal box on the slide, create an `xterm-headless` Terminal instance sized to match the element's cell dimensions. If node-pty is available, spawn the configured command and pipe its output into the xterm instance.
2. **Render:** On each render, read the xterm instance's buffer (row by row, cell by cell) and stamp it into Slushy's cell buffer at the element's position. The xterm buffer gives us characters with attributes (fg, bg, bold, etc.) that we map directly to our Cell format.
3. **Input (interactive mode):** When a terminal box is focused, keystrokes are forwarded to the PTY's stdin. Mouse events within the box are converted to xterm mouse sequences if the child process has requested mouse tracking.
4. **Resize:** On terminal resize, recompute the element's cell dimensions, resize the xterm instance (`terminal.resize(cols, rows)`), and send SIGWINCH to the PTY.
5. **Slide leave / exit:** Kill the PTY process (SIGHUP), dispose the xterm instance. Use a 2-second grace period, then SIGKILL.

### Modes

| Mode | Behavior |
|------|----------|
| `interactive` | PTY stays open. User can focus and type. Default. |
| `runOnce` | Execute command on slide enter. PTY closes when command exits. Output remains visible. |
| `refreshInterval` | Execute command immediately, then re-execute every N seconds. Non-interactive. |

### Focus Model (Present Mode)

- By default, no terminal box is focused. Navigation keys (Left/Right) control slide advancement.
- Click inside a terminal box → focus it. A visible border highlight indicates focus. All keystrokes now forward to the PTY.
- Click outside all terminal boxes → unfocus. Navigation keys work again.
- `Escape` also unfocuses the active terminal box.
- `Ctrl+P` always exits present mode, even with a focused terminal box — this is the panic exit.

### Graceful Degradation

If `node-pty` is not installed (native dependency, may fail to compile):
- `slushy edit` works fully. Terminal box elements are created, positioned, and configured.
- `slushy present` works. Terminal boxes render a static message: "Install node-pty for live terminals."
- No crash, no error. Just a missing feature with a clear message.

Detection: at startup, try `require('node-pty')` in a try/catch. Cache the result.

---

## File Format (`.slushy`)

```json
{
  "version": 1,
  "meta": {
    "title": "My Presentation",
    "author": "Kevin",
    "created": "2026-02-07T00:00:00Z",
    "modified": "2026-02-07T12:00:00Z"
  },
  "theme": {
    "bg": "#1e1e2e",
    "fg": "#cdd6f4",
    "accent": "#89b4fa",
    "dimBg": "#313244"
  },
  "slides": [
    {
      "bg": null,
      "elements": [
        {
          "type": "text",
          "id": "el_1",
          "x": 10,
          "y": 8,
          "width": 80,
          "height": 15,
          "content": [
            { "text": "Hello, ", "bold": true },
            { "text": "Slushy!", "bold": true, "italic": true, "fg": "#89b4fa" }
          ],
          "bg": null,
          "align": "center",
          "valign": "center",
          "border": "rounded"
        },
        {
          "type": "rect",
          "id": "el_2",
          "x": 5,
          "y": 30,
          "width": 90,
          "height": 60,
          "bg": "#313244",
          "border": "single",
          "borderColor": "#89b4fa"
        },
        {
          "type": "terminal",
          "id": "el_3",
          "x": 7,
          "y": 33,
          "width": 86,
          "height": 55,
          "command": "python3",
          "mode": "interactive"
        }
      ]
    }
  ]
}
```

### Schema Rules

- `version`: integer, currently `1`. Used for forward migration.
- `meta.title`, `meta.author`: optional strings.
- `meta.created`, `meta.modified`: ISO 8601 timestamps. `modified` updated on every save.
- `theme`: required. All colors are hex strings.
- `slides[].bg`: hex string or `null` (inherit from `theme.bg`).
- `slides[].elements[]`: ordered array. Array index = z-order (last element on top).
- Element `id`: unique string within the file. Generated as `el_${nanoid(8)}`.
- Element coordinates: `x`, `y`, `width`, `height` are numbers 0–100 (percentage of logical canvas).
- Text `content`: array of spans. Omitted style fields inherit from `theme.fg` / default false.
- Text `align`: `"left"` | `"center"` | `"right"`, default `"left"`.
- Text `valign`: `"top"` | `"center"` | `"bottom"`, default `"top"`.
- Text `border`: `"none"` | `"single"` | `"double"` | `"rounded"` | `"heavy"`, default `"none"`.
- Terminal `mode`: `"interactive"` | `"runOnce"` | `"refreshInterval"`, default `"interactive"`.
- Terminal `interval`: number (seconds), only used when mode is `"refreshInterval"`.

### Validation

On load, validate the file against the schema. If invalid, show a clear error with the path to the invalid field and exit. Don't try to auto-fix corrupt files — that's how you silently eat data.

Unknown keys are **preserved** (round-tripped through load/save). This allows forward compatibility: a v2 file opened in v1 keeps its v2 fields even though v1 doesn't understand them. This is critical for not destroying data when users downgrade.

### Migration

When `version` is less than the current version, run migrations sequentially (v1→v2, v2→v3, etc.). Each migration is a pure function: `(oldDoc) => newDoc`. Migrations are tested with snapshot fixtures — one sample file per version.

---

## Input Architecture

Input handling is the second hardest problem (after text editing). The key challenge: the same physical keystroke means different things depending on the mode, and raw terminal input is ambiguous (escape sequences overlap with the Escape key).

### Stdin Parsing

Raw mode stdin produces byte sequences. We parse these into structured events:

```typescript
type InputEvent =
  | { type: 'key'; key: string; ctrl: boolean; shift: boolean; alt: boolean }
  | { type: 'mouse'; action: 'down' | 'up' | 'move'; button: number; col: number; row: number }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'paste'; text: string };
```

**Escape key ambiguity:** A bare `\x1b` byte could be the Escape key or the start of an escape sequence (`\x1b[A` = Up arrow). We use a **50ms timeout**: if no more bytes arrive within 50ms of a lone `\x1b`, it's the Escape key. If more bytes arrive, it's a sequence. This is the standard approach (used by vim, tmux, etc.).

**Bracketed paste:** We enable bracketed paste mode (`\x1b[?2004h`) so we can distinguish pasted text from typed text. Pasted text arrives wrapped in `\x1b[200~...\x1b[201~` and is treated as a single insertion operation (one undo entry).

### Input Routing

```typescript
function handleInput(event: InputEvent, state: EditorState): EditorState {
  switch (state.mode) {
    case 'normal':       return handleNormalInput(event, state);
    case 'text_editing': return handleTextEditInput(event, state);
    case 'creating':     return handleCreatingInput(event, state);
    case 'presenting':   return handlePresentInput(event, state);
    case 'command_palette': return handlePaletteInput(event, state);
  }
}
```

Each handler is a pure function. No handler ever calls another mode's handler. There is exactly one code path for each (mode, event) pair. This is verbose but eliminates the modal ambiguity bugs that plague editors.

### Mouse Event Handling

We enable SGR mouse mode (`\x1b[?1006h`) for precise coordinate tracking. This gives:
- Button press/release with exact (col, row)
- Mouse motion while button held (drag)
- Works in most modern terminals (iTerm2, Kitty, Alacritty, Windows Terminal, GNOME Terminal)

**Hit testing:** On mouse click, we iterate elements in reverse z-order (top first) and check if the click coordinate falls within the element's rendered bounds. First hit wins. If no element is hit, deselect.

**Drag tracking:** On mousedown, we record the start position and target (element body → move, element edge → resize, empty canvas during creation → draw bounds). On mousemove, we update. On mouseup, we commit.

### tmux / SSH Degradation

If mouse tracking doesn't work (detected by: we enable it but get no mouse events after a test click prompt, or the user passes `--no-mouse`), the editor falls back to **keyboard-only mode**. This is not a degraded experience — it's a first-class mode:

- `Tab` / `Shift+Tab` cycles element selection
- Arrow keys move the selected element
- `Shift+Arrow` resizes
- `Ctrl+T/R/B` creates elements at a default position (center of canvas, 30% x 20% size) which the user then moves/resizes with keys
- The bottom bar always shows the available keyboard shortcuts for the current context

---

## UI Layout (Edit Mode)

```
┌──────────────────────────────────────────────────────────┐
│ Slushy — slide 1/5           NORMAL         Ctrl+K help  │
├─────┬────────────────────────────────────────────────────┤
│ 1 ▸ │                                                     │
│ 2   │    ┌──────────────────────────┐                     │
│ 3   │    │  Hello, Slushy!          │                     │
│ 4   │    └──────────────────────────┘                     │
│ 5   │         ┌────────────────┐                          │
│     │         │  ▶ python3     │                          │
│     │         └────────────────┘                          │
│     │                                                     │
├─────┴────────────────────────────────────────────────────┤
│ Ctrl+T text  Ctrl+R rect  Ctrl+B term │ ← arrows move    │
└──────────────────────────────────────────────────────────┘
```

- **Top bar (1 row):** File name, slide position, **current mode in bold** (the single most important piece of information on screen), help shortcut.
- **Left sidebar (5 cols):** Slide list — just numbers. The current slide gets a `▸` marker. Click a number to switch. This is not a thumbnail — terminal "thumbnails" are useless at 5 columns wide. A numbered list is honest and functional.
- **Canvas:** The main editing area. Letterboxed/pillarboxed to maintain 16:9 (see Coordinate System).
- **Bottom bar (1 row):** Context-sensitive shortcuts for the current mode and selection state. When an element is selected, shows its properties (position, size, type). When text is being edited, shows formatting state (bold, italic, etc.). This bar is the primary discoverability mechanism — it changes with every mode/selection change.

---

## Keyboard Controls

### Global (work in every mode)
| Key | Action |
|-----|--------|
| `Ctrl+S` | Save |
| `Ctrl+Q` | Quit (prompts if unsaved changes) |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` or `Ctrl+Y` | Redo |
| `Ctrl+K` | Open command palette |

### Normal Mode
| Key | Action |
|-----|--------|
| `Ctrl+P` | Enter present mode |
| `Ctrl+N` | New slide (after current) |
| `Ctrl+D` | Delete current slide (confirm if non-empty) |
| `PageUp` / `Ctrl+Left` | Previous slide |
| `PageDown` / `Ctrl+Right` | Next slide |
| `Tab` / `Shift+Tab` | Cycle element selection forward/backward |
| `Escape` | Deselect element |
| `Ctrl+T` | Create text box |
| `Ctrl+R` | Create rectangle |
| `Ctrl+B` | Create terminal box |
| `Arrow keys` | Move selected element (1% per press) |
| `Shift+Arrow` | Resize selected element (1% per press) |
| `Enter` | Edit text (on text box) / configure command (on terminal box) |
| `Delete` or `Backspace` | Delete selected element |
| `Ctrl+C` | Copy selected element |
| `Ctrl+V` | Paste element |
| `[` / `]` | Send backward / bring forward (z-order) |

### Creating Mode (after Ctrl+T/R/B)
| Key | Action |
|-----|--------|
| `Arrow keys` | Move the creation cursor |
| `Shift+Arrow` | Adjust the element size |
| `Enter` | Confirm placement |
| `Escape` | Cancel |
| Mouse drag | Draw bounds directly |

A preview outline of the element follows the cursor/keyboard as the user positions it. Default size: 30% x 20%. Default position: center of canvas.

### Text Editing Mode
| Key | Action |
|-----|--------|
| All printable characters | Insert text |
| `Backspace` / `Delete` | Delete character |
| `Arrow keys` | Move cursor |
| `Shift+Arrow` | Extend selection |
| `Home` / `End` | Start/end of line |
| `Ctrl+A` | Select all |
| `Ctrl+B` | Toggle bold |
| `Ctrl+I` | Toggle italic |
| `Ctrl+U` | Toggle underline |
| `Escape` | Exit text editing → Normal mode |

### Present Mode
| Key | Action |
|-----|--------|
| `Right` / `Space` / `Enter` | Next slide |
| `Left` | Previous slide |
| `Escape` | Unfocus terminal box (if focused) or exit present mode |
| `Ctrl+P` | Force-exit present mode (always works, even with focused terminal) |
| Click on terminal box | Focus it (keys forward to PTY) |
| Click outside terminal boxes | Unfocus |

### Mouse Controls (Edit Mode)
| Action | Effect |
|--------|--------|
| Click element | Select it |
| Click empty canvas | Deselect |
| Click + drag element body | Move element |
| Click + drag element edge | Resize element |
| Double-click text box | Enter text editing mode |
| Click slide number | Switch to that slide |

---

## Project Structure

```
slushy/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts                  # CLI entry (commander: new, edit, present)
│   ├── types.ts                  # All shared type definitions
│   │
│   ├── core/
│   │   ├── state.ts              # EditorState type, initial state factory
│   │   ├── commands.ts           # Command interface, undo/redo stack, coalescing
│   │   ├── commands/
│   │   │   ├── element.ts        # Move, resize, delete, reorder commands
│   │   │   ├── text.ts           # Insert, delete, format text commands
│   │   │   ├── slide.ts          # Add, delete, reorder slide commands
│   │   │   └── property.ts       # Change element property commands
│   │   └── selection.ts          # Hit testing, selection logic
│   │
│   ├── text/
│   │   ├── spans.ts              # Span array operations: split, merge, normalize
│   │   ├── cursor.ts             # Cursor positioning, offset ↔ (span, index) mapping
│   │   ├── editing.ts            # Insert/delete/format operations on span arrays
│   │   └── wrap.ts               # Word wrap algorithm
│   │
│   ├── renderer/
│   │   ├── buffer.ts             # Cell buffer: alloc, clear, read, write, diff
│   │   ├── painter.ts            # Paint elements into buffer (dispatch by type)
│   │   ├── screen.ts             # ANSI output: alternate screen, cursor, flush
│   │   ├── layout.ts             # Canvas rect calculation, percentage → cell mapping
│   │   └── chrome.ts             # Top bar, slide list, bottom bar rendering
│   │
│   ├── input/
│   │   ├── parser.ts             # Raw stdin → InputEvent (keys, mouse, paste)
│   │   ├── router.ts             # Mode-based input dispatch
│   │   ├── normal.ts             # Normal mode input handler
│   │   ├── text-edit.ts          # Text editing mode input handler
│   │   ├── creating.ts           # Element creation mode input handler
│   │   └── palette.ts            # Command palette input handler
│   │
│   ├── elements/
│   │   ├── text-box.ts           # Text box rendering (spans → cells with wrap)
│   │   ├── rect.ts               # Rectangle rendering (fill + border)
│   │   └── terminal-box.ts       # Terminal box: placeholder (edit) + PTY bridge (present)
│   │
│   ├── terminal/
│   │   ├── pty-manager.ts        # Spawn/kill PTY processes, lifecycle management
│   │   ├── xterm-bridge.ts       # xterm-headless instance ↔ cell buffer bridge
│   │   └── focus.ts              # Terminal focus model in present mode
│   │
│   ├── file/
│   │   ├── schema.ts             # JSON schema validation
│   │   ├── io.ts                 # Load/save with unknown-key preservation
│   │   └── migrate.ts            # Version migration functions
│   │
│   ├── present/
│   │   └── presenter.ts          # Present mode controller (slide nav, terminal activation)
│   │
│   └── app.ts                    # Top-level: init, event loop, shutdown
```

Key differences from the original structure:
- `text/` is its own module — the rich text engine is complex enough to isolate
- `input/` separates parsing from routing from per-mode handlers
- `terminal/` isolates all PTY/xterm complexity
- `core/commands/` splits command types into files instead of one megafile
- `app.ts` is the orchestrator, not buried inside `editor/`

---

## Implementation Plan

Phases are ordered so that **every phase produces a working, testable artifact**. No phase builds something you can't see or interact with.

### Phase 1: Skeleton (renders a colored rectangle on screen)
1. Project scaffolding: package.json, tsconfig, tsup build config, tsx dev script
2. `screen.ts`: alternate screen mode, raw mode, cursor hiding, cleanup on exit (SIGINT, SIGTERM, uncaughtException)
3. `buffer.ts`: cell buffer allocation, clear, write cell, diff, flush
4. `layout.ts`: terminal size detection, canvas rect calculation (16:9 aspect ratio, letterboxing)
5. `app.ts`: event loop scaffold — listen for stdin, SIGWINCH, render on dirty flag
6. **Milestone:** run `slushy edit test.slushy` and see a colored 16:9 canvas with letterbox bars. Resize the terminal and watch it refit. Ctrl+Q exits cleanly.

### Phase 2: File Format + Slide Model
7. `types.ts`: all shared types (Cell, Element, Slide, EditorState, Span, etc.)
8. `schema.ts` + `io.ts`: load/save `.slushy` files with validation and unknown-key round-tripping
9. `state.ts`: EditorState factory, slide add/delete/navigate
10. `chrome.ts`: top bar (file name, slide index, mode), slide list sidebar, bottom bar (static shortcuts)
11. `index.ts`: commander CLI — `slushy new` creates a file with one blank slide, `slushy edit <file>` opens it
12. **Milestone:** create a file, open it, see the chrome UI, navigate between slides.

### Phase 3: Rectangle Element + Selection + Manipulation
13. `rect.ts` element renderer: fill a rectangular region of the buffer with a bg color and optional border
14. `painter.ts`: dispatch element rendering by type, iterate in z-order
15. `selection.ts`: hit testing (click coordinates → element), visual selection indicator (highlighted border)
16. `input/parser.ts`: raw stdin parsing for keys and SGR mouse events
17. `input/router.ts` + `input/normal.ts`: mode-based dispatch, normal mode handler (select, deselect, Tab cycle)
18. Element manipulation: move (arrow keys + drag), resize (Shift+Arrow + edge drag), delete (Delete key)
19. `commands.ts` + `core/commands/element.ts`: command pattern, undo/redo stack, move/resize/delete commands
20. Element creation flow: `Ctrl+R` → creating mode → position with keys or mouse → Enter to confirm
21. Z-order: `[` and `]` to reorder, stored as array position
22. **Milestone:** open a file, add rectangles, move/resize/delete them, undo/redo, save and reopen.

### Phase 4: Text Box Element + Rich Text Editing
23. `text/spans.ts`: span normalize, split at offset, merge adjacent
24. `text/cursor.ts`: offset ↔ (spanIndex, charIndex) mapping
25. `text/wrap.ts`: greedy word wrap given a column width
26. `text-box.ts` renderer: render spans with word wrap into a bounded buffer region, handle overflow clipping
27. `text/editing.ts`: insert character, delete character, toggle formatting on range — all return new span arrays
28. `input/text-edit.ts`: text editing mode handler — cursor movement, character insertion, selection, formatting toggles
29. `core/commands/text.ts`: text editing commands with coalescing (group keystrokes within 500ms)
30. **Milestone:** create text boxes, type text, apply bold/italic/underline, select and reformat, undo/redo text edits.

### Phase 5: Terminal Box (Edit Mode Placeholder + Present Mode PTY)
31. `terminal-box.ts` placeholder renderer: show command name and mode icon in a styled box
32. Terminal box creation flow and property editing (enter command via bottom bar prompt)
33. `terminal/pty-manager.ts`: spawn PTY, pipe data, resize, kill with grace period
34. `terminal/xterm-bridge.ts`: xterm-headless instance, feed PTY data, read cell buffer
35. `elements/terminal-box.ts` live renderer: read xterm-headless buffer → stamp into Slushy cell buffer
36. `terminal/focus.ts`: click-to-focus, Escape-to-unfocus, keystroke forwarding
37. Lifecycle: spawn on slide enter, kill on slide leave, cleanup on exit
38. **Milestone:** in present mode, terminal boxes run live commands. Click to focus, type, click out.

### Phase 6: Present Mode
39. `present/presenter.ts`: full-screen renderer (no chrome, canvas fills terminal)
40. Slide navigation (arrow keys, space, enter)
41. Terminal box activation on slide enter, deactivation on leave
42. Input routing: unfocused → slide nav; focused terminal → PTY forwarding; Ctrl+P → force exit
43. **Milestone:** `slushy present deck.slushy` plays through slides with live terminal boxes.

### Phase 7: Polish
44. Command palette (`Ctrl+K`): fuzzy search over all available actions
45. Copy/paste elements (`Ctrl+C/V`)
46. Bottom bar: context-sensitive — shows different shortcuts and properties per mode/selection
47. `--no-mouse` flag and keyboard-only mode verification
48. Graceful node-pty degradation (try/catch on require, fallback messages)
49. Edge cases: empty slides, zero-size elements, rapid resize, PTY crash recovery
50. `slushy present` without `slushy edit` (present-only mode reads file, no editing state needed)

---

## Decisions Log

| # | Decision | Rationale |
|---|----------|-----------|
| 1 | Keyboard-first, mouse-enhanced | Terminal mouse is lossy and unavailable over SSH/tmux without passthrough. Every action must be possible via keyboard. Mouse is a convenience, not a requirement. |
| 2 | `Ctrl+` prefixed element creation, no bare letter hotkeys | Bare letters (`T`, `R`, `B`) create modal confusion and preclude future letter-key features. `Ctrl+T/R/B` are unambiguous in every mode. |
| 3 | 16:9 logical canvas with aspect ratio correction | Raw percentage-of-terminal coordinates produce distorted output because cells aren't square. A fixed logical aspect ratio with letterboxing gives consistent output across terminals. |
| 4 | xterm-headless for PTY rendering | Parsing VT100 output correctly is writing a terminal emulator. xterm-headless is battle-tested (powers VS Code's terminal) and gives us a cell buffer we can read directly. |
| 5 | node-pty as optional dependency | Native dependencies cause install failures. The editor must work without it. Terminal boxes degrade to a "not available" message. |
| 6 | Immutable state + command pattern | Undo/redo requires reversible state transitions. Immutable state makes this trivial and eliminates mutation bugs. The verbosity cost is worth it. |
| 7 | No slide transitions in v1 | Transitions are visual sugar. The terminal's character grid makes smooth animation impossible anyway. Hard cut is honest. |
| 8 | Numbered slide list, not thumbnails | A 5-column-wide "thumbnail" is meaningless in a terminal. Numbers with a current-slide marker are honest, fast to render, and easy to click/keyboard-navigate. |
| 9 | Overflow clips with indicator, no scrolling | This is a presentation tool. If text doesn't fit, the user needs to know so they can fix it. Scrolling hides the problem. |
| 10 | Unknown keys preserved on round-trip | Forward compatibility. A v2 file opened in v1 keeps its v2 data intact through save. Critical for not destroying user data. |
| 11 | 50ms escape timeout for key disambiguation | Industry standard (vim, tmux). Trade-off: 50ms latency on bare Escape press. Acceptable — Escape is not a rapid-fire key. |
| 12 | Speaker notes, slide transitions, templates, images: all out of scope for v1 | Scope discipline. Ship the core loop (create → edit → present) before expanding surface area. |
