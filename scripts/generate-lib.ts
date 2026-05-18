#!/usr/bin/env bun
/**
 * Generates a NestJS monorepo library using the official `@nestjs/schematics`
 * `library` schematic, driven by the pinned Nest CLI.
 *
 * Why this wrapper exists:
 *   @nestjs/cli@10 does not expose a `--prefix` option, while the `library`
 *   schematic marks `prefix` as required. In non-interactive runs the CLI
 *   therefore fails with: Data path "" must have required property 'prefix'.
 *
 * We do not hand-write library boilerplate. Instead we temporarily relax that
 * single schema requirement (defaulting the prefix to @nexapay), let the CLI
 * generate the library, then restore the original schema file untouched.
 *
 * Usage: bun scripts/generate-lib.ts <library-name>
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LIBRARY_PREFIX = '@nexapay';
const SCHEMA_PATH = join(
  process.cwd(),
  'node_modules',
  '@nestjs',
  'schematics',
  'dist',
  'lib',
  'library',
  'schema.json',
);
const CLI_BIN = join(
  process.cwd(),
  'node_modules',
  '@nestjs',
  'cli',
  'bin',
  'nest.js',
);

interface LibrarySchema {
  properties: Record<string, { default?: string }>;
  required?: string[];
}

const name = process.argv[2];
if (!name) {
  console.error('Usage: bun scripts/generate-lib.ts <library-name>');
  process.exit(1);
}

const original = readFileSync(SCHEMA_PATH, 'utf8');

try {
  const schema = JSON.parse(original) as LibrarySchema;
  const prefixProperty = schema.properties['prefix'];

  if (!prefixProperty) {
    throw new Error(`Unexpected library schema shape at ${SCHEMA_PATH}`);
  }

  prefixProperty.default = LIBRARY_PREFIX;
  schema.required = (schema.required ?? []).filter((key) => key !== 'prefix');

  writeFileSync(SCHEMA_PATH, `${JSON.stringify(schema, null, 2)}\n`);

  const result = spawnSync(
    process.execPath,
    [CLI_BIN, 'generate', 'library', name],
    { cwd: process.cwd(), stdio: 'inherit' },
  );

  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  }
} finally {
  writeFileSync(SCHEMA_PATH, original);
}
