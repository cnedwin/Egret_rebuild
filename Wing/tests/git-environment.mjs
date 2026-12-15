// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

// Git for Windows rejects Node's null device as a config path. Give the test
// process and any child workbench a real empty file outside every fixture.
export function isolateGit() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-git-config-'));
  const inherited = Object.entries(process.env).filter(([key]) => /^GIT_/i.test(key));
  after(() => {
    for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
    for (const [key, value] of inherited) process.env[key] = value;
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const config = path.join(home, 'gitconfig');
  fs.writeFileSync(config, '', { flag: 'wx' });
  for (const [key] of inherited) delete process.env[key];
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  process.env.GIT_CONFIG_GLOBAL = config;
}
