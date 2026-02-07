/**
 * Main application: event loop, render scheduling, lifecycle.
 */

import type { EditorState, InputEvent, Rect } from './types.js';
import { CellBuffer } from './renderer/buffer.js';
import { enterScreen, exitScreen, registerCleanup, getTerminalSize } from './renderer/screen.js';
import { computeCanvasRect } from './renderer/layout.js';
import { paintTopBar, paintSlideList, paintBottomBar, CHROME_TOP, CHROME_BOTTOM, CHROME_LEFT } from './renderer/chrome.js';
import { paintElements, paintCreatingPreview, paintBorder } from './renderer/painter.js';
import { InputParser } from './input/parser.js';
import { routeInput, type InputContext } from './input/router.js';
import { CommandStack } from './core/commands.js';
import { createInitialState } from './core/state.js';
import { saveFile } from './file/io.js';
import { Presenter } from './present/presenter.js';
import { handlePaletteInput, createPaletteState, type PaletteState } from './input/palette.js';
import { handlePromptInput } from './input/prompt.js';
import { PRESET_COLORS, BORDER_STYLES } from './input/format-menu.js';
import type { SlushyFile } from './types.js';

export class App {
  private state: EditorState;
  private buf: CellBuffer;
  private canvas: Rect;
  private dirty = true;
  private commandStack = new CommandStack();
  private parser: InputParser;
  private presenter: Presenter;
  private enableMouse: boolean;
  private running = false;
  private paletteState: PaletteState | null = null;

  constructor(filePath: string, file: SlushyFile, enableMouse: boolean = true) {
    this.state = createInitialState(file, filePath);
    this.enableMouse = enableMouse;

    const { cols, rows } = getTerminalSize();
    this.buf = new CellBuffer(cols, rows);
    this.canvas = computeCanvasRect(cols, rows, CHROME_TOP, CHROME_BOTTOM, CHROME_LEFT);

    this.presenter = new Presenter(() => this.markDirty());

    this.parser = new InputParser((event) => this.handleInput(event));
  }

  startPresenting(): void {
    this.state = { ...this.state, mode: 'presenting' };
    this.start();
    this.presenter.activateSlide(this.state, this.canvas);
  }

  start(): void {
    this.running = true;
    enterScreen(this.enableMouse);
    registerCleanup(this.enableMouse);

    // Listen for stdin
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (data: string) => {
      this.parser.feed(data);
    });

    // Listen for resize
    process.stdout.on('resize', () => {
      const { cols, rows } = getTerminalSize();
      this.buf.resize(cols, rows);
      this.canvas = computeCanvasRect(cols, rows, CHROME_TOP, CHROME_BOTTOM, CHROME_LEFT);
      this.markDirty();
    });

    // Initial render
    this.render();
  }

  private getContext(): InputContext {
    return {
      canvas: this.canvas,
      commandStack: this.commandStack,
      save: () => this.save(),
      quit: () => this.quit(),
      markDirty: () => this.markDirty(),
    };
  }

  private handleInput(event: InputEvent): void {
    if (!this.running) return;

    // Command palette mode
    if (this.state.mode === 'command_palette' && this.paletteState) {
      const ctx = this.getContext();
      const result = handlePaletteInput(event, this.state, ctx, this.paletteState);
      this.state = result.state;
      this.paletteState = result.palette;
      if (!this.paletteState) {
        // Palette closed — check if we entered a new mode
        if (this.state.mode === 'presenting') {
          this.presenter.activateSlide(this.state, this.canvas);
        }
      }
      this.markDirty();
      return;
    }

    // Prompt mode
    if (this.state.mode === 'prompt' && this.state.promptState) {
      this.state = handlePromptInput(event, this.state);
      this.markDirty();
      return;
    }

    // Present mode has its own input handler
    if (this.state.mode === 'presenting') {
      this.state = this.presenter.handleInput(event, this.state, this.canvas);
      this.markDirty();
      return;
    }

    // Ctrl+K: open command palette (intercept before routeInput)
    if (event.type === 'key' && event.ctrl && event.key === 'k') {
      const ctx = this.getContext();
      this.paletteState = createPaletteState(this.state, ctx);
      this.state = { ...this.state, mode: 'command_palette' };
      this.markDirty();
      return;
    }

    const ctx = this.getContext();

    const prevMode: string = this.state.mode;
    this.state = routeInput(event, this.state, ctx);

    // If entering present mode, activate terminals
    if (this.state.mode === 'presenting' && prevMode !== 'presenting') {
      this.presenter.activateSlide(this.state, this.canvas);
    }

    this.markDirty();
  }

  private markDirty(): void {
    if (!this.dirty) {
      this.dirty = true;
      setImmediate(() => this.render());
    }
  }

  private render(): void {
    this.dirty = false;

    if (this.state.mode === 'presenting') {
      this.renderPresenting();
    } else {
      this.renderEditing();
    }

    this.buf.flush();
  }

  private renderEditing(): void {
    const theme = this.state.file.theme;
    const slide = this.state.file.slides[this.state.currentSlideIndex];

    // Clear with theme background
    this.buf.clear(theme.bg);

    // Paint canvas area (letterboxed)
    const slideBg = slide?.bg || theme.bg;
    this.buf.fillRect(
      this.canvas.col, this.canvas.row,
      this.canvas.cols, this.canvas.rows,
      ' ', null, slideBg,
    );

    // Paint elements
    paintElements(this.buf, this.state, this.canvas);

    // Paint creating preview
    paintCreatingPreview(this.buf, this.state, this.canvas);

    // Paint chrome (on top of everything)
    paintTopBar(this.buf, this.state, theme.bg, theme.fg, theme.accent);
    paintSlideList(this.buf, this.state, this.canvas, theme.bg, theme.fg, theme.accent, theme.dimBg);
    paintBottomBar(this.buf, this.state, theme.bg, theme.fg, theme.accent);

    // Paint command palette overlay
    if (this.state.mode === 'command_palette' && this.paletteState) {
      this.renderPalette();
    }

    // Paint format menu overlay
    if (this.state.mode === 'format_menu' && this.state.formatMenuState) {
      this.renderFormatMenu();
    }

    // Paint prompt in bottom bar
    if (this.state.mode === 'prompt' && this.state.promptState) {
      this.renderPrompt();
    }
  }

  private renderPalette(): void {
    if (!this.paletteState) return;
    const theme = this.state.file.theme;
    const p = this.paletteState;

    // Centered overlay
    const width = Math.min(50, this.buf.cols - 4);
    const maxItems = Math.min(8, p.filtered.length);
    const height = maxItems + 3; // query line + border + items
    const col = Math.floor((this.buf.cols - width) / 2);
    const row = Math.max(2, Math.floor((this.buf.rows - height) / 3));

    // Background
    this.buf.fillRect(col, row, width, height, ' ', theme.fg, '#313244');

    // Border
    paintBorder(this.buf, { col, row, cols: width, rows: height }, 'rounded', theme.accent, '#313244');

    // Query line
    const queryLabel = `> ${p.query}`;
    this.buf.writeString(col + 2, row + 1, queryLabel.slice(0, width - 4), theme.fg, '#313244', true);

    // Cursor
    const cursorCol = col + 2 + queryLabel.length;
    if (cursorCol < col + width - 2) {
      this.buf.writeChar(cursorCol, row + 1, '█', theme.accent, '#313244');
    }

    // Items
    for (let i = 0; i < maxItems; i++) {
      const action = p.filtered[i];
      if (!action) break;

      const itemRow = row + 2 + i;
      const isSelected = i === p.selectedIndex;
      const bg = isSelected ? '#45475a' : '#313244';
      const fg = isSelected ? theme.accent : theme.fg;

      this.buf.fillRect(col + 1, itemRow, width - 2, 1, ' ', fg, bg);
      this.buf.writeString(col + 2, itemRow, action.label.slice(0, width - 4), fg, bg, isSelected);
    }
  }

  private renderFormatMenu(): void {
    const menu = this.state.formatMenuState;
    if (!menu) return;
    const theme = this.state.file.theme;

    const sectionLabels = ['Background', 'Text Color', 'Border'];
    const width = Math.min(42, this.buf.cols - 4);
    const height = 10; // border + 3 sections * 2 lines + hint + border
    const col = Math.floor((this.buf.cols - width) / 2);
    const row = Math.max(2, Math.floor((this.buf.rows - height) / 3));
    const panelBg = '#1e1e2e';
    const dimBg = '#313244';
    const activeBg = '#45475a';

    // Background fill
    this.buf.fillRect(col, row, width, height, ' ', theme.fg, panelBg);

    // Border
    paintBorder(this.buf, { col, row, cols: width, rows: height }, 'rounded', theme.accent, panelBg);

    // Title
    const title = ' Format ';
    const titleCol = col + Math.floor((width - title.length) / 2);
    this.buf.writeString(titleCol, row, title, theme.accent, panelBg, true);

    // Render each section
    for (let s = 0; s < 3; s++) {
      const labelRow = row + 1 + s * 2;
      const swatchRow = labelRow + 1;
      const isActive = menu.section === s;

      // Section label with ▸ marker for active section
      const marker = isActive ? '▸ ' : '  ';
      const labelFg = isActive ? theme.accent : '#585b70';
      // Highlight the entire label row for active section
      if (isActive) {
        this.buf.fillRect(col + 1, labelRow, width - 2, 1, ' ', labelFg, dimBg);
      }
      this.buf.writeString(col + 2, labelRow, marker + sectionLabels[s], labelFg, isActive ? dimBg : panelBg, isActive);

      if (s < 2) {
        // Color swatches (bg and fg sections)
        for (let i = 0; i < PRESET_COLORS.length; i++) {
          const color = PRESET_COLORS[i];
          const swatchCol = col + 3 + i * 3;
          if (swatchCol + 2 >= col + width - 1) break;

          const isSelected = isActive && menu.itemIndex === i;

          if (color === null) {
            // "none" swatch
            const fg = isSelected ? '#1e1e2e' : '#585b70';
            const bg = isSelected ? theme.accent : panelBg;
            this.buf.writeString(swatchCol, swatchRow, ' ∅ ', fg, bg, isSelected);
          } else {
            // Color swatch — use the color as background for high visibility
            if (isSelected) {
              // Selected: bright accent brackets + color block bg
              this.buf.writeChar(swatchCol, swatchRow, '▸', theme.accent, panelBg);
              this.buf.writeChar(swatchCol + 1, swatchRow, ' ', null, color);
              this.buf.writeChar(swatchCol + 2, swatchRow, '◂', theme.accent, panelBg);
            } else {
              this.buf.writeChar(swatchCol, swatchRow, ' ', null, panelBg);
              this.buf.writeChar(swatchCol + 1, swatchRow, ' ', null, isActive ? color : activeBg);
              this.buf.writeChar(swatchCol + 2, swatchRow, ' ', null, panelBg);
            }
          }
        }
      } else {
        // Border styles section
        const borderLabels = ['none', ' ─ ', ' ═ ', ' ╭ ', ' ┏ '];
        let x = col + 3;
        for (let i = 0; i < BORDER_STYLES.length; i++) {
          const label = borderLabels[i];
          if (x + label.length >= col + width - 1) break;

          const isSelected = isActive && menu.itemIndex === i;
          const fg = isSelected ? '#1e1e2e' : (isActive ? theme.fg : '#585b70');
          const bg = isSelected ? theme.accent : panelBg;
          this.buf.writeString(x, swatchRow, label, fg, bg, isSelected);
          x += label.length + 1;
        }
      }
    }

    // Navigation hint at bottom
    const hint = '←→ pick  ↑↓ section  Esc close';
    const hintCol = col + Math.floor((width - hint.length) / 2);
    this.buf.writeString(hintCol, row + height - 1, hint, '#585b70', panelBg);
  }

  private renderPrompt(): void {
    if (!this.state.promptState) return;
    const ps = this.state.promptState;
    const theme = this.state.file.theme;
    const row = this.buf.rows - 1;

    // Fill bottom bar with prompt
    this.buf.fillRect(0, row, this.buf.cols, 1, ' ', theme.fg, '#45475a');

    const prefix = ` ${ps.label}: `;
    this.buf.writeString(0, row, prefix, theme.accent, '#45475a', true);
    this.buf.writeString(prefix.length, row, ps.value.slice(0, this.buf.cols - prefix.length - 2), theme.fg, '#45475a');

    // Cursor
    const cursorCol = prefix.length + ps.cursorPos;
    if (cursorCol < this.buf.cols - 1) {
      const cursorChar = ps.cursorPos < ps.value.length ? ps.value[ps.cursorPos] : ' ';
      this.buf.writeChar(cursorCol, row, cursorChar, '#1e1e2e', theme.accent);
    }

    // Help hint on the right
    const hint = ' Enter confirm  Esc cancel ';
    this.buf.writeString(this.buf.cols - hint.length, row, hint, '#a6adc8', '#45475a');
  }

  private renderPresenting(): void {
    const theme = this.state.file.theme;
    const slide = this.state.file.slides[this.state.currentSlideIndex];

    // Full-screen canvas (no chrome)
    const { cols, rows } = getTerminalSize();
    const fullCanvas = computeCanvasRect(cols, rows, 0, 0, 0);

    // Clear
    this.buf.clear(theme.bg);

    // Paint canvas
    const slideBg = slide?.bg || theme.bg;
    this.buf.fillRect(
      fullCanvas.col, fullCanvas.row,
      fullCanvas.cols, fullCanvas.rows,
      ' ', null, slideBg,
    );

    // Paint elements (using full canvas)
    paintElements(this.buf, this.state, fullCanvas);

    // Paint live terminals on top
    this.presenter.paintTerminals(this.buf, this.state, fullCanvas);

    // Minimal bottom hint
    const hint = ` ${this.state.currentSlideIndex + 1}/${this.state.file.slides.length} `;
    this.buf.writeString(cols - hint.length - 1, rows - 1, hint, '#585b70', null);
  }

  private save(): void {
    try {
      saveFile(this.state.filePath, this.state.file);
      this.state = { ...this.state, dirty: false };
    } catch {
      // Save error — will be visible by dirty flag remaining
    }
  }

  private quit(): void {
    this.running = false;
    this.presenter.deactivateAll();
    this.parser.destroy();
    exitScreen(this.enableMouse);
    process.exit(0);
  }
}
