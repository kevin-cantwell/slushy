/**
 * Load/save .slushy files with unknown-key preservation.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SlushyFile } from '../types.js';
import { DEFAULT_THEME } from '../types.js';
import { validateSlushyFile } from './schema.js';

/**
 * Load a .slushy file from disk.
 */
export function loadFile(filePath: string): SlushyFile {
  const absPath = path.resolve(filePath);
  const raw = fs.readFileSync(absPath, 'utf-8');
  const data = JSON.parse(raw);
  return validateSlushyFile(data);
}

/**
 * Save a .slushy file to disk.
 * Updates the modified timestamp.
 */
export function saveFile(filePath: string, file: SlushyFile): void {
  const absPath = path.resolve(filePath);

  // Update modified timestamp
  const toSave: SlushyFile = {
    ...file,
    meta: {
      ...file.meta,
      modified: new Date().toISOString(),
    },
  };

  const json = JSON.stringify(toSave, null, 2);
  fs.writeFileSync(absPath, json + '\n', 'utf-8');
}

/**
 * Create a new .slushy file with a single blank slide.
 */
export function createNewFile(filePath: string, title?: string): SlushyFile {
  const file: SlushyFile = {
    version: 1,
    meta: {
      title: title || 'Untitled',
      created: new Date().toISOString(),
      modified: new Date().toISOString(),
    },
    theme: { ...DEFAULT_THEME },
    slides: [
      {
        bg: null,
        elements: [],
      },
    ],
  };

  saveFile(filePath, file);
  return file;
}
