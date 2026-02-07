import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  external: ['node-pty', '@xterm/headless'],
  banner: {
    js: '#!/usr/bin/env node',
  },
});
