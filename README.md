# Slushy

Terminal-based WYSIWYG presentation editor. Think PowerPoint, but in the terminal.

```
┌──────────────────────────────────────────────────────────┐
│ Slushy — slide 1/3           NORMAL         Ctrl+K help  │
├─────┬────────────────────────────────────────────────────┤
│ 1 ▸ │                                                     │
│ 2   │    ╭──────────────────────────╮                     │
│ 3   │    │   Welcome to Slushy      │                     │
│     │    ╰──────────────────────────╯                     │
│     │         ┌────────────────┐                          │
│     │         │  ▶ python3     │                          │
│     │         └────────────────┘                          │
│     │                                                     │
├─────┴────────────────────────────────────────────────────┤
│ Ctrl+T text  Ctrl+R rect  Ctrl+B term │ ← arrows move    │
└──────────────────────────────────────────────────────────┘
```

## Install

```bash
npm install
npm run build
```

For live terminal boxes in present mode, also install the optional native dependency:

```bash
npm install node-pty
```

Slushy works fine without it — terminal boxes just show a placeholder instead of a live shell.

## Usage

```bash
# Create a new presentation
npx slushy new deck.slushy

# Edit an existing presentation
npx slushy edit deck.slushy

# Present (full-screen, no editor chrome)
npx slushy present deck.slushy

# Keyboard-only mode (for tmux/SSH without mouse passthrough)
npx slushy edit deck.slushy --no-mouse
```

During development:

```bash
npm run dev -- new deck.slushy
npm run dev -- edit deck.slushy
```

## Keyboard Controls

### Global

| Key | Action |
|-----|--------|
| `Ctrl+S` | Save |
| `Ctrl+Q` | Quit |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Redo |
| `Ctrl+K` | Command palette |

### Normal Mode (nothing selected)

| Key | Action |
|-----|--------|
| `T` | New text box |
| `R` | New rectangle |
| `B` | New terminal box |
| `P` | Present |
| `N` | New slide |
| `S` | Save |
| `E` | Edit title |
| `Tab` | Select first element |
| `PageUp` / `PageDown` | Previous / next slide |

### Normal Mode (element selected)

| Key | Action |
|-----|--------|
| `Arrow keys` | Move selected element |
| `Shift+Arrow` | Resize selected element |
| `Enter` | Edit text content / terminal command |
| `Delete` | Delete element |
| `f` | Cycle foreground/text color |
| `g` | Cycle background color |
| `Ctrl+C` / `Ctrl+V` | Copy / paste element |
| `[` / `]` | Send backward / bring forward |
| `Ctrl+D` | Delete slide |
| `Tab` / `Shift+Tab` | Cycle selection |

### Text Editing

| Key | Action |
|-----|--------|
| `Ctrl+B` | Toggle bold |
| `Ctrl+I` / `Tab` | Toggle italic |
| `Ctrl+U` | Toggle underline |
| `Ctrl+A` | Select all |
| `Shift+Arrow` | Extend selection |
| `Escape` | Exit text editing |

### Present Mode

| Key | Action |
|-----|--------|
| `Right` / `Space` / `Enter` | Next slide |
| `Left` | Previous slide |
| `Escape` | Unfocus terminal / exit |
| `Ctrl+P` | Force-exit (always works) |
| Click terminal box | Focus it (keys forward to shell) |

### Mouse

Click to select, drag to move, drag edges to resize, double-click text to edit, click slide numbers to switch.

## Elements

**Text Box** — Rich text with per-span bold, italic, underline, strikethrough, dim, and color. Word wrap, text alignment (left/center/right), vertical alignment, five border styles, overflow clipping.

**Rectangle** — Colored fill with optional styled border. Use for visual grouping and decoration.

**Terminal Box** — Embeds a live shell command in present mode. Three modes: `interactive` (default, full PTY), `runOnce` (execute on slide enter), `refreshInterval` (re-run every N seconds). Click to focus, type to interact, click outside or Escape to unfocus.

## File Format

Presentations are stored as JSON `.slushy` files. Positions are percentages (0–100) of a logical 16:9 canvas, so slides look consistent across terminal sizes.

```json
{
  "version": 1,
  "meta": { "title": "My Deck" },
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
          "x": 10, "y": 10, "width": 80, "height": 20,
          "content": [
            { "text": "Hello, ", "bold": true },
            { "text": "world!", "fg": "#89b4fa" }
          ],
          "align": "center",
          "border": "rounded"
        }
      ]
    }
  ]
}
```

## Architecture

- **Rendering:** Custom cell buffer (2D grid of styled characters) with diff-based flushing. Only changed cells emit ANSI sequences.
- **Canvas:** 16:9 aspect ratio with letterboxing. Terminal cell aspect ratio (2:1) is corrected so elements look proportional.
- **State:** Immutable state tree with command pattern for undo/redo. Every document mutation is reversible.
- **Input:** Raw stdin parser with SGR mouse, bracketed paste, and 50ms escape disambiguation. Strict modal routing — no ambiguous keystrokes.
- **Text engine:** Span-based rich text with normalize/split/merge operations. Word wrap computed at render time.
- **Terminal boxes:** PTY via optional `node-pty`, output parsed through `xterm-headless` (same engine as VS Code's terminal).

## Demo

A demo presentation is included:

```bash
npx slushy edit examples/demo.slushy
```

## License

MIT
