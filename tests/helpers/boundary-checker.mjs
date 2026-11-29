// SPDX-License-Identifier: Apache-2.0
// The boundary checker as fixtures copy it: its entry, tools/check-boundaries.mjs, and every file of
// tools/boundaries/, with one hash over all of them. Data only; it registers no case.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ENTRY = 'tools/check-boundaries.mjs';
const DIRECTORY = 'tools/boundaries';

/** The checker's files under root, by root-relative path, and a SHA-256 over their paths and bytes. */
export function readBoundaryChecker(root) {
  const files = new Map([[ENTRY, readFileSync(path.join(root, ENTRY))]]);
  for (const name of readdirSync(path.join(root, DIRECTORY)).sort())
    files.set(`${DIRECTORY}/${name}`, readFileSync(path.join(root, DIRECTORY, name)));
  const hash = createHash('sha256');
  for (const [file, bytes] of files) hash.update(`${file}\0${bytes.length}\0`).update(bytes);
  return { files, hash: hash.digest('hex') };
}

/** Writes every file of a checker read with readBoundaryChecker under a fixture root. */
export function writeBoundaryChecker(root, checker) {
  for (const [file, bytes] of checker.files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), bytes);
  }
}

/** Whether a root-relative path is one of the checker's files. */
export function isBoundaryCheckerFile(relative) {
  return relative === ENTRY || relative.startsWith(`${DIRECTORY}/`);
}
