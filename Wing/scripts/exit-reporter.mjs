// SPDX-License-Identifier: Apache-2.0
/**
 * A reporter for `node --test` that prints one line when the process of a test file ends by itself: its exit code or
 * the signal. Node's own report then says no more than "test failed", under a file whose finished tests all passed.
 * Windows gives the reason of a crash as the exit code, which is easier to look up in hexadecimal: 0xC0000005 is an
 * access violation, 0xC0000409 an abort. A file with a failed test ends with a code too, and gets no line here.
 */
export default async function* exits(events) {
  for await (const { type, data } of events) {
    const error = type === 'test:fail' ? data.details?.error : undefined;
    if (error?.failureType !== 'testCodeFailure' || (error.exitCode === undefined && error.signal === undefined))
      continue;
    const code = Number.isInteger(error.exitCode) ? `exit code ${error.exitCode} (0x${hex(error.exitCode)})` : '';
    yield `The process of ${data.name} ended by itself: ${code || `signal ${error.signal}`}\n`;
  }
}

const hex = code => (code >>> 0).toString(16).toUpperCase();
