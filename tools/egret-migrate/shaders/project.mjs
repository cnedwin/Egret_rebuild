// SPDX-License-Identifier: Apache-2.0
/** The shaders of a project that is only read, for `gap-report`: each with what becomes of it and why. */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isWithin } from '../classic-project.mjs';
import { readResources } from '../rewrite/resources.mjs';
import { combineShaders } from './convert.mjs';
import { findFilters } from './find.mjs';

/**
 * Reads what code asks for by its name or its address, such as a shader in a file: `(name) => { file, text }`, or nothing.
 */
export const resourceReader = (owner, items) => name => {
  const file = items.get(name)?.file ?? [name, `resource/${name}`].find(one => isFile(path.join(owner, one))),
    at = file && path.resolve(owner, file);
  return at && isWithin(owner, at) && isFile(at) && fs.statSync(at).size < 1 << 20
    ? { file, text: fs.readFileSync(at, 'utf8') }
    : undefined;
};

/** @param files the TypeScript of the game, by names from the folder `owner`. */
export function readShaders({ ts, owner, files }) {
  if (!files.some(file => fs.readFileSync(path.join(owner, file), 'utf8').includes('CustomFilter'))) return [];
  const program = ts.createProgram(
      files.map(file => path.join(owner, file)),
      { noEmit: true, noLib: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2020 }
    ),
    own = new Set(files.map(file => path.resolve(owner, file)));
  const items = (() => {
    try {
      return readResources(owner).items;
    } catch {
      // What is wrong with the lists of resources stands in another part of the report.
      return new Map();
    }
  })();
  const filters = findFilters({
    ts,
    checker: program.getTypeChecker(),
    sources: program.getSourceFiles().filter(one => own.has(path.resolve(one.fileName)) && !one.isDeclarationFile),
    fileOf: one => path.relative(owner, one.fileName).split(path.sep).join('/'),
    read: resourceReader(owner, items)
  });
  return combineShaders(filters).map(({ name, status, places, notes }) => ({
    ...{ name, status, places: places.map(({ file, line, column }) => ({ file, line, column })) },
    // Here nothing was run, so that nobody saw a shader says nothing.
    notes: notes
      .filter(one => one.code !== 'SHADER_NOT_SEEN')
      .map(({ code, level, file, line, shaderLine, stage, reason, next }) => ({
        ...{ code, level, file, line },
        ...(shaderLine && { shaderLine, stage }),
        ...{ reason: reason.en, next: next.en }
      }))
  }));
}
