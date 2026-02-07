/**
 * Raw stdin → InputEvent parser.
 * Handles key sequences, SGR mouse, bracketed paste, escape disambiguation.
 */

import type { InputEvent } from '../types.js';

const ESC = '\x1b';

// Escape timeout: 50ms to disambiguate bare Escape from escape sequences
const ESCAPE_TIMEOUT = 50;

export class InputParser {
  private buffer: string = '';
  private escapeTimer: ReturnType<typeof setTimeout> | null = null;
  private pasteBuffer: string | null = null;
  private callback: (event: InputEvent) => void;

  constructor(callback: (event: InputEvent) => void) {
    this.callback = callback;
  }

  feed(data: string): void {
    this.buffer += data;
    this.parse();
  }

  private parse(): void {
    while (this.buffer.length > 0) {
      // Check for bracketed paste start
      if (this.buffer.startsWith('\x1b[200~')) {
        this.buffer = this.buffer.slice(6);
        this.pasteBuffer = '';
        continue;
      }

      // Check for bracketed paste end
      if (this.pasteBuffer !== null) {
        const endIdx = this.buffer.indexOf('\x1b[201~');
        if (endIdx >= 0) {
          this.pasteBuffer += this.buffer.slice(0, endIdx);
          this.buffer = this.buffer.slice(endIdx + 6);
          this.callback({ type: 'paste', text: this.pasteBuffer });
          this.pasteBuffer = null;
        } else {
          this.pasteBuffer += this.buffer;
          this.buffer = '';
        }
        continue;
      }

      // SGR mouse event: \x1b[<btn;col;row[Mm]
      const mouseMatch = this.buffer.match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])/);
      if (mouseMatch) {
        const btnCode = parseInt(mouseMatch[1]);
        const col = parseInt(mouseMatch[2]) - 1; // 1-based → 0-based
        const row = parseInt(mouseMatch[3]) - 1;
        const isRelease = mouseMatch[4] === 'm';

        let button = btnCode & 3;
        const isMotion = !!(btnCode & 32);

        let action: 'down' | 'up' | 'move';
        if (isMotion) {
          action = 'move';
        } else if (isRelease) {
          action = 'up';
        } else {
          action = 'down';
        }

        this.buffer = this.buffer.slice(mouseMatch[0].length);
        this.callback({ type: 'mouse', action, button, col, row });
        continue;
      }

      // CSI sequences: \x1b[ ... letter
      const csiMatch = this.buffer.match(/^\x1b\[([0-9;]*)([A-Za-z~])/);
      if (csiMatch) {
        const params = csiMatch[1];
        const terminator = csiMatch[2];
        this.buffer = this.buffer.slice(csiMatch[0].length);
        const event = this.parseCsi(params, terminator);
        if (event) this.callback(event);
        continue;
      }

      // Lone escape — might be start of a sequence or bare Escape key
      if (this.buffer === ESC) {
        // Wait for more bytes
        if (this.escapeTimer) clearTimeout(this.escapeTimer);
        this.escapeTimer = setTimeout(() => {
          this.escapeTimer = null;
          if (this.buffer === ESC) {
            this.buffer = '';
            this.callback({ type: 'key', key: 'escape', ctrl: false, shift: false, alt: false });
          }
        }, ESCAPE_TIMEOUT);
        return; // Wait, don't consume
      }

      // Alt+key: \x1b followed by a printable char
      if (this.buffer.length >= 2 && this.buffer[0] === ESC && this.buffer[1] !== '[') {
        const ch = this.buffer[1];
        this.buffer = this.buffer.slice(2);
        if (this.escapeTimer) {
          clearTimeout(this.escapeTimer);
          this.escapeTimer = null;
        }
        this.callback({ type: 'key', key: ch, ctrl: false, shift: false, alt: true });
        continue;
      }

      // If buffer starts with ESC and might be an incomplete sequence, wait
      if (this.buffer[0] === ESC && this.buffer.length > 1 && !this.buffer.match(/^\x1b\[/)) {
        // Consume ESC + next char as alt
        const ch = this.buffer[1];
        this.buffer = this.buffer.slice(2);
        if (this.escapeTimer) {
          clearTimeout(this.escapeTimer);
          this.escapeTimer = null;
        }
        this.callback({ type: 'key', key: ch, ctrl: false, shift: false, alt: true });
        continue;
      }

      // If buffer starts with ESC[ but no full match, might be incomplete
      if (this.buffer.startsWith('\x1b[') && !csiMatch) {
        // Wait for more data
        return;
      }

      // Clear escape timer since we got more data
      if (this.escapeTimer) {
        clearTimeout(this.escapeTimer);
        this.escapeTimer = null;
      }

      // Single byte
      const byte = this.buffer.charCodeAt(0);
      const ch = this.buffer[0];
      this.buffer = this.buffer.slice(1);

      if (byte === 0x03) {
        // Ctrl+C
        this.callback({ type: 'key', key: 'c', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x01) {
        this.callback({ type: 'key', key: 'a', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x02) {
        this.callback({ type: 'key', key: 'b', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x04) {
        this.callback({ type: 'key', key: 'd', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x05) {
        this.callback({ type: 'key', key: 'e', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x06) {
        this.callback({ type: 'key', key: 'f', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x07) {
        this.callback({ type: 'key', key: 'g', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x08 || byte === 0x7f) {
        this.callback({ type: 'key', key: 'backspace', ctrl: false, shift: false, alt: false });
      } else if (byte === 0x09) {
        this.callback({ type: 'key', key: 'tab', ctrl: false, shift: false, alt: false });
      } else if (byte === 0x0a || byte === 0x0d) {
        this.callback({ type: 'key', key: 'enter', ctrl: false, shift: false, alt: false });
      } else if (byte === 0x0b) {
        this.callback({ type: 'key', key: 'k', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x0e) {
        this.callback({ type: 'key', key: 'n', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x0f) {
        this.callback({ type: 'key', key: 'o', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x10) {
        this.callback({ type: 'key', key: 'p', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x11) {
        this.callback({ type: 'key', key: 'q', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x12) {
        this.callback({ type: 'key', key: 'r', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x13) {
        this.callback({ type: 'key', key: 's', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x14) {
        this.callback({ type: 'key', key: 't', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x15) {
        this.callback({ type: 'key', key: 'u', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x16) {
        this.callback({ type: 'key', key: 'v', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x17) {
        this.callback({ type: 'key', key: 'w', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x18) {
        this.callback({ type: 'key', key: 'x', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x19) {
        this.callback({ type: 'key', key: 'y', ctrl: true, shift: false, alt: false });
      } else if (byte === 0x1a) {
        this.callback({ type: 'key', key: 'z', ctrl: true, shift: false, alt: false });
      } else if (byte >= 0x20 && byte < 0x7f) {
        this.callback({ type: 'key', key: ch, ctrl: false, shift: false, alt: false });
      } else if (byte > 0x7f) {
        // UTF-8 character (emoji, etc.)
        this.callback({ type: 'key', key: ch, ctrl: false, shift: false, alt: false });
      }
    }
  }

  private parseCsi(params: string, terminator: string): InputEvent | null {
    const parts = params.split(';').map(Number);
    // Modifier byte: 1=none, 2=shift, 3=alt, 4=shift+alt, 5=ctrl, 6=ctrl+shift, 7=ctrl+alt, 8=ctrl+shift+alt
    const mod = parts.length >= 2 ? parts[1] : 1;
    const shift = (mod & 1) !== 0 && mod !== 1; // bit 0 of (mod-1)
    const alt = ((mod - 1) & 2) !== 0;
    const ctrl = ((mod - 1) & 4) !== 0;

    // Actually: modifiers = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0)
    // So: shift = (mod - 1) & 1, alt = (mod - 1) & 2, ctrl = (mod - 1) & 4
    const modBits = mod - 1;
    const isShift = !!(modBits & 1);
    const isAlt = !!(modBits & 2);
    const isCtrl = !!(modBits & 4);

    switch (terminator) {
      case 'A': return { type: 'key', key: 'up', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'B': return { type: 'key', key: 'down', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'C': return { type: 'key', key: 'right', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'D': return { type: 'key', key: 'left', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'H': return { type: 'key', key: 'home', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'F': return { type: 'key', key: 'end', ctrl: isCtrl, shift: isShift, alt: isAlt };
      case 'Z': return { type: 'key', key: 'tab', ctrl: false, shift: true, alt: false }; // Shift+Tab
      case '~': {
        switch (parts[0]) {
          case 3: return { type: 'key', key: 'delete', ctrl: isCtrl, shift: isShift, alt: isAlt };
          case 5: return { type: 'key', key: 'pageup', ctrl: isCtrl, shift: isShift, alt: isAlt };
          case 6: return { type: 'key', key: 'pagedown', ctrl: isCtrl, shift: isShift, alt: isAlt };
          default: return null;
        }
      }
      default: return null;
    }
  }

  destroy(): void {
    if (this.escapeTimer) {
      clearTimeout(this.escapeTimer);
      this.escapeTimer = null;
    }
  }
}
