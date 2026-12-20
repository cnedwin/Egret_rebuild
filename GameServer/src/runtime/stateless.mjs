// SPDX-License-Identifier: Apache-2.0
// Embedded by EGS for operator-reviewed, synchronous pure rules only.
// A vm context prevents accidental reuse of JS state. It is not a security boundary.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { posix } from 'node:path';
import { createInterface } from 'node:readline';
import { createContext, Script, SourceTextModule, SyntheticModule } from 'node:vm';
import { inflateRawSync } from 'node:zlib';

// Compiled once, instantiated in the new realm before loading any rules.
// Keep host functions in closures. Copy bytes into realm-owned arrays so that
// neither mutable built-ins nor the Node Buffer allocator cross requests.
function setup(decode, encode, inflate) {
  const forbid = () => { throw new Error('Use the game clock and seed supplied by the host'); };
  Object.defineProperty(Math, 'random', { value: forbid, writable: false, configurable: false });
  Object.defineProperty(globalThis, 'Date', { get: forbid, configurable: false });
  class Buffer extends Uint8Array {
    static byteLength(value, encoding) {
      if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength;
      if (typeof value !== 'string') throw new TypeError('Expected a string or bytes');
      return Buffer.from(value, encoding).byteLength;
    }
    static from(value, encoding) {
      if (typeof value !== 'string') return new Buffer(value);
      try { return new Buffer(decode(value, encoding)); }
      catch { throw new TypeError('Invalid encoded bytes'); }
    }
    toString(encoding, start, end) {
      try { return encode(this, encoding, start, end); }
      catch { throw new TypeError('Invalid string encoding'); }
    }
  }
  globalThis.Buffer = Buffer;
  return {
    parse: JSON.parse,
    inflateRawSync(input, options = {}) {
      const { maxOutputLength = 16 * 1024 * 1024 } = options;
      if (Object.keys(options).some(k => k !== 'maxOutputLength') ||
          !Number.isSafeInteger(maxOutputLength) || maxOutputLength < 1 || maxOutputLength > 16 * 1024 * 1024) {
        throw new RangeError('Invalid decompression options');
      }
      try { return new Buffer(inflate(input, maxOutputLength)); }
      catch (cause) {
        // Preserve observable zlib errors for rules that branch on code or type.
        // Never throw an object from the host into a game realm.
        const Kind = cause.name === 'RangeError' ? RangeError : cause.name === 'TypeError' ? TypeError : Error;
        const error = new Kind(String(cause.message));
        if (typeof cause.code === 'string') error.code = cause.code;
        if (typeof cause.errno === 'number') error.errno = cause.errno;
        throw error;
      }
    }
  };
}
const bootstrap = new Script('(' + setup.toString() + ')');

// Only static source and V8 compilation data survive an exchange. Resolve
// relative .ts imports strictly inside the host's immutable rules snapshot.
const sources = new Map();
function compile(identifier, context) {
  let source = sources.get(identifier);
  if (!source) {
    source = { code: stripTypeScriptTypes(readFileSync(identifier, 'utf8')) };
    sources.set(identifier, source);
  }
  const mod = new SourceTextModule(source.code, { context, identifier, cachedData: source.cachedData });
  source.cachedData ??= mod.createCachedData();
  return mod;
}

async function run(line) {
  const context = createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate'
  });
  const api = bootstrap.runInContext(context)(
    (value, encoding) => Buffer.from(value, encoding),
    (bytes, ...args) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(...args),
    (bytes, maxOutputLength) => inflateRawSync(bytes, { maxOutputLength })
  );
  const entry = compile('rules/index.ts', context);
  const modules = new Map([[entry.identifier, entry]]);
  await entry.link((specifier, parent) => {
    if (specifier === 'node:zlib') {
      if (!modules.has(specifier)) {
        modules.set(specifier, new SyntheticModule(['inflateRawSync'], function () {
          this.setExport('inflateRawSync', api.inflateRawSync);
        }, { context, identifier: specifier }));
      }
      return modules.get(specifier);
    }
    const name = posix.join(posix.dirname(parent.identifier), specifier);
    if (!/^\.{1,2}\//.test(specifier) || /[\\:?#%\0]/.test(specifier)
        || !name.startsWith('rules/') || !name.endsWith('.ts')) {
      throw new Error('Unsupported stateless rule import');
    }
    if (!modules.has(name)) modules.set(name, compile(name, context));
    return modules.get(name);
  });
  await entry.evaluate();
  const { evaluate } = entry.namespace;
  const result = evaluate(api.parse(line));
  if (!result || typeof result !== 'object' || typeof result.then === 'function') {
    throw new Error('Expected a synchronous rule result');
  }
  return JSON.stringify(result);
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let reply;
  try {
    reply = await run(line);
  } catch {
    // Never print a rule exception or a partial response. Rust retires the
    // process on this sentinel and owns both execution and queue deadlines.
    reply = '{"fault":true}';
  }
  if (!process.stdout.write(reply + '\n')) await once(process.stdout, 'drain');
}
