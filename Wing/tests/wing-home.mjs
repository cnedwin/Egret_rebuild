// SPDX-License-Identifier: Apache-2.0
// A Wing home of the test file's own. What Wing keeps in its home whichever folders a test names (the commit records,
// the engine versions) goes to a temporary folder that is removed when the file's tests end, never to the Wing home
// of the person running the tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

/**
 * Points `EGRET_WING_HOME` at a new temporary folder for the rest of the test file, and after its last test puts the
 * variable back and removes the folder. Call it once, at the top level of the file. Returns the folder.
 */
export function isolateWingHome() {
  const previous = process.env.EGRET_WING_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-test-home-'));
  process.env.EGRET_WING_HOME = home;
  after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return home;
}
