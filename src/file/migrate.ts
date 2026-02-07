/**
 * Version migration for .slushy files.
 */

import type { SlushyFile } from '../types.js';

const CURRENT_VERSION = 1;

type MigrationFn = (doc: Record<string, unknown>) => Record<string, unknown>;

const migrations: Record<number, MigrationFn> = {
  // Future: 1 → 2 migration goes here
  // 1: (doc) => { doc.version = 2; ... return doc; }
};

/**
 * Migrate a document from its current version to the latest version.
 */
export function migrateFile(doc: Record<string, unknown>): Record<string, unknown> {
  let version = (doc.version as number) || 1;

  while (version < CURRENT_VERSION) {
    const migrate = migrations[version];
    if (!migrate) {
      throw new Error(`No migration from version ${version} to ${version + 1}`);
    }
    doc = migrate(doc);
    version++;
  }

  return doc;
}

export { CURRENT_VERSION };
