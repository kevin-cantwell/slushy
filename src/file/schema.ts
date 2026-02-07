/**
 * .slushy file schema validation.
 */

import type { SlushyFile, Theme, Slide, Element, Span } from '../types.js';
import { DEFAULT_THEME } from '../types.js';

export class ValidationError extends Error {
  constructor(public path: string, public reason: string) {
    super(`Invalid .slushy file at ${path}: ${reason}`);
    this.name = 'ValidationError';
  }
}

function assertString(val: unknown, path: string): asserts val is string {
  if (typeof val !== 'string') throw new ValidationError(path, `expected string, got ${typeof val}`);
}

function assertNumber(val: unknown, path: string): asserts val is number {
  if (typeof val !== 'number' || isNaN(val)) throw new ValidationError(path, `expected number, got ${typeof val}`);
}

function assertArray(val: unknown, path: string): asserts val is unknown[] {
  if (!Array.isArray(val)) throw new ValidationError(path, `expected array, got ${typeof val}`);
}

function assertObject(val: unknown, path: string): asserts val is Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) throw new ValidationError(path, `expected object, got ${typeof val}`);
}

export function validateSlushyFile(data: unknown): SlushyFile {
  assertObject(data, '');

  // version
  assertNumber(data.version, 'version');

  // meta (optional fields)
  const meta: SlushyFile['meta'] = {};
  if (data.meta) {
    assertObject(data.meta, 'meta');
    if (data.meta.title !== undefined) {
      assertString(data.meta.title, 'meta.title');
      meta.title = data.meta.title;
    }
    if (data.meta.author !== undefined) {
      assertString(data.meta.author, 'meta.author');
      meta.author = data.meta.author;
    }
    if (data.meta.created !== undefined) {
      assertString(data.meta.created, 'meta.created');
      meta.created = data.meta.created;
    }
    if (data.meta.modified !== undefined) {
      assertString(data.meta.modified, 'meta.modified');
      meta.modified = data.meta.modified;
    }
  }

  // theme
  let theme: Theme = { ...DEFAULT_THEME };
  if (data.theme) {
    assertObject(data.theme, 'theme');
    if (data.theme.bg) { assertString(data.theme.bg, 'theme.bg'); theme.bg = data.theme.bg; }
    if (data.theme.fg) { assertString(data.theme.fg, 'theme.fg'); theme.fg = data.theme.fg; }
    if (data.theme.accent) { assertString(data.theme.accent, 'theme.accent'); theme.accent = data.theme.accent; }
    if (data.theme.dimBg) { assertString(data.theme.dimBg, 'theme.dimBg'); theme.dimBg = data.theme.dimBg; }
  }

  // slides
  assertArray(data.slides, 'slides');
  const slides: Slide[] = data.slides.map((slideData: unknown, si: number) => {
    assertObject(slideData, `slides[${si}]`);
    assertArray(slideData.elements, `slides[${si}].elements`);

    const elements: Element[] = slideData.elements.map((elData: unknown, ei: number) => {
      return validateElement(elData, `slides[${si}].elements[${ei}]`);
    });

    return {
      bg: typeof slideData.bg === 'string' ? slideData.bg : null,
      elements,
    };
  });

  // Build result, preserving unknown keys
  const result: SlushyFile = {
    ...data as Record<string, unknown>,
    version: data.version as number,
    meta,
    theme,
    slides,
  };

  return result;
}

function validateElement(data: unknown, path: string): Element {
  assertObject(data, path);
  assertString(data.type, `${path}.type`);
  assertString(data.id, `${path}.id`);
  assertNumber(data.x, `${path}.x`);
  assertNumber(data.y, `${path}.y`);
  assertNumber(data.width, `${path}.width`);
  assertNumber(data.height, `${path}.height`);

  switch (data.type) {
    case 'text': {
      const content: Span[] = [];
      if (data.content) {
        assertArray(data.content, `${path}.content`);
        for (let i = 0; i < data.content.length; i++) {
          const spanData = data.content[i];
          assertObject(spanData, `${path}.content[${i}]`);
          assertString(spanData.text, `${path}.content[${i}].text`);
          content.push({
            text: spanData.text,
            bold: spanData.bold === true,
            italic: spanData.italic === true,
            underline: spanData.underline === true,
            strikethrough: spanData.strikethrough === true,
            dim: spanData.dim === true,
            fg: typeof spanData.fg === 'string' ? spanData.fg : undefined,
          });
        }
      }
      if (content.length === 0) content.push({ text: '' });

      return {
        type: 'text',
        id: data.id,
        x: data.x,
        y: data.y,
        width: data.width,
        height: data.height,
        content,
        bg: typeof data.bg === 'string' ? data.bg : null,
        align: (['left', 'center', 'right'].includes(data.align as string) ? data.align : 'left') as 'left' | 'center' | 'right',
        valign: (['top', 'center', 'bottom'].includes(data.valign as string) ? data.valign : 'top') as 'top' | 'center' | 'bottom',
        border: (['none', 'single', 'double', 'rounded', 'heavy'].includes(data.border as string) ? data.border : 'none') as any,
      };
    }

    case 'rect': {
      return {
        type: 'rect',
        id: data.id,
        x: data.x,
        y: data.y,
        width: data.width,
        height: data.height,
        bg: typeof data.bg === 'string' ? data.bg : null,
        border: (['none', 'single', 'double', 'rounded', 'heavy'].includes(data.border as string) ? data.border : 'none') as any,
        borderColor: typeof data.borderColor === 'string' ? data.borderColor : null,
      };
    }

    case 'terminal': {
      return {
        type: 'terminal',
        id: data.id,
        x: data.x,
        y: data.y,
        width: data.width,
        height: data.height,
        command: typeof data.command === 'string' ? data.command : 'bash',
        mode: (['interactive', 'runOnce', 'refreshInterval'].includes(data.mode as string) ? data.mode : 'interactive') as any,
        interval: typeof data.interval === 'number' ? data.interval : undefined,
      };
    }

    default:
      throw new ValidationError(path, `unknown element type: ${data.type}`);
  }
}
