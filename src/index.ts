/**
 * CLI entry point: slushy new, slushy edit, slushy present.
 */

import { Command } from 'commander';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { App } from './app.js';
import { loadFile, createNewFile } from './file/io.js';

const program = new Command();

program
  .name('slushy')
  .description('Terminal-based WYSIWYG presentation editor')
  .version('0.1.0');

program
  .command('new')
  .description('Create a new presentation')
  .argument('[file]', 'file path', 'presentation.slushy')
  .option('-t, --title <title>', 'presentation title', 'Untitled')
  .action((file: string, options: { title: string }) => {
    const filePath = path.resolve(file);

    if (fs.existsSync(filePath)) {
      console.error(`File already exists: ${filePath}`);
      process.exit(1);
    }

    const slushyFile = createNewFile(filePath, options.title);
    console.log(`Created: ${filePath}`);

    // Open in editor
    const app = new App(filePath, slushyFile);
    app.start();
  });

program
  .command('edit')
  .description('Edit an existing presentation')
  .argument('<file>', 'path to .slushy file')
  .option('--no-mouse', 'disable mouse support')
  .action((file: string, options: { mouse: boolean }) => {
    const filePath = path.resolve(file);

    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }

    try {
      const slushyFile = loadFile(filePath);
      const app = new App(filePath, slushyFile, options.mouse);
      app.start();
    } catch (err) {
      console.error(`Error loading file: ${(err as Error).message}`);
      process.exit(1);
    }
  });

program
  .command('present')
  .description('Present a slideshow')
  .argument('<file>', 'path to .slushy file')
  .option('--no-mouse', 'disable mouse support')
  .action((file: string, options: { mouse: boolean }) => {
    const filePath = path.resolve(file);

    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }

    try {
      const slushyFile = loadFile(filePath);
      const app = new App(filePath, slushyFile, options.mouse);
      app.startPresenting();
    } catch (err) {
      console.error(`Error loading file: ${(err as Error).message}`);
      process.exit(1);
    }
  });

program.parse();
