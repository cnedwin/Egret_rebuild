// SPDX-License-Identifier: Apache-2.0
import {lstat, readdir} from 'node:fs/promises';
import path from 'node:path';

export function relativeName(name) {
  if (typeof name !== 'string' || !name.split('/').every(part =>
    /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part) && !part.endsWith('.') &&
    !/^(?:con|prn|aux|nul|(?:com|lpt)[1-9])(?:\.|$)/i.test(part))) {
    throw new Error('Expected a portable project-relative filename: ' + name);
  }
  return name;
}

// Validate each component, including its authored case, before following any path.
export async function inputFile(project, name) {
  const parts = relativeName(name).split('/');
  let source = project;
  for (const [index, part] of parts.entries()) {
    if (!(await readdir(source)).includes(part)) throw new Error('Missing project file: ' + name);
    source = path.join(source, part);
    const stat = await lstat(source);
    if (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory()) {
      throw new Error('Project path must contain regular directories and files: ' + name);
    }
  }
  return source;
}
