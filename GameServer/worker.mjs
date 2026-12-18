// SPDX-License-Identifier: Apache-2.0
// A fresh worker owns a single room. The host alone advances time and commits state.
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const forbid = () => { throw new Error('Use the game clock and seed supplied by the host'); };
Object.defineProperty(Math, 'random', { value: forbid, writable: false, configurable: false });
Object.defineProperty(globalThis, 'Date', { get: forbid, configurable: false });
const { evaluate } = await import('./rules/index.ts');
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const request = JSON.parse(line);
  let result;
  try {
    result = evaluate(request);
  } catch (error) {
    // A rule that throws refuses this input. The host retires this process,
    // so state left by the failed call never reaches another input.
    let detail = 'unprintable value';
    try { detail = String(error?.stack ?? error); } catch {}
    process.stderr.write('Rules threw: ' + detail + '\n');
    result = { fault: true };
  }
  if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain');
}
