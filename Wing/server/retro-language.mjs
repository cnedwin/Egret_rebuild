// SPDX-License-Identifier: Apache-2.0
// One bounded, lazy TypeScript service for the active project. Never open a user's
// workspace, load its plugins, or expose a general language-server transport.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { validSegment } from './play-preview.mjs';
import { EGRET7_WING_DTS, ENGINE_DECLARATIONS, tsconfigFor, projectIs3d } from './ts-modular.mjs';
import { RetroError } from './retro-project.mjs';
import { editableModule, moduleLimit, sourceEntries, sourceLocation, readSource } from './project/source-files.mjs';

const require = createRequire(import.meta.url);
const operations = new Set([
  'diagnostics',
  'definition',
  'references',
  'signatureHelp',
  'hover',
  'rename',
  'move',
  'completion'
]);
const reject = () => {
  throw new RetroError(400, 'LANGUAGE_INPUT', '请检查 TypeScript 文件、位置或名称。');
};
const unavailable = () => new RetroError(503, 'LANGUAGE_UNAVAILABLE', '类型服务暂不可用，请检查本机 TypeScript 安装。');
const moduleName = s =>
  typeof s === 'string' &&
  s.startsWith('src/') &&
  s.endsWith('.ts') &&
  s.length <= 480 &&
  s.split('/').every(validSegment);
const maxModules = 1200;
const maxBytes = 16 * 1024 * 1024;
function readOnly(file) {
  const message = editableModule(file)
    ? '重构涉及尚未载入的文件 ' + file + '，请重新打开工程。'
    : '重构需要修改只读文件 ' + file + '。';
  throw Object.assign(new RetroError(409, 'LANGUAGE_READ_ONLY', message + '未应用任何更改。'), { filePath: file });
}

function check(body, dir) {
  if (!body || !operations.has(body.op) || !Array.isArray(body.files) || body.files.length > maxModules) reject();
  const modules = new Map();
  let size = 0;
  for (const entry of body.files) {
    if (
      !moduleName(entry?.path) ||
      modules.has(entry.path) ||
      typeof entry.content !== 'string' ||
      entry.content.length > moduleLimit
    )
      reject();
    size += Buffer.byteLength(entry.content);
    if (size > maxBytes) reject();
    modules.set(entry.path, entry.content);
  }
  const { op, filePath, line = 0, character = 0, name, to } = body;
  if (!modules.has(filePath)) reject();
  if (op === 'move') {
    if (!moduleName(to) || to.endsWith('.d.ts') || modules.has(to) || filePath === 'src/main.ts') reject();
  } else {
    const rows = modules.get(filePath).split('\n');
    if (
      !Number.isSafeInteger(line) ||
      !Number.isSafeInteger(character) ||
      line < 0 ||
      line >= rows.length ||
      character < 0 ||
      character > rows[line].length
    )
      reject();
    if (
      op === 'rename' &&
      (typeof name !== 'string' ||
        name.length > 128 ||
        !/^[$_\p{ID_Start}][$\u200c\u200d_\p{ID_Continue}]*$/u.test(name))
    )
      reject();
  }
  if (op !== 'rename' && op !== 'move') return { modules };
  if (op === 'move' && !editableModule(to)) readOnly(to);
  // The disk still contains the original name of each pending move. It
  // must not reappear as a second consumer of the same symbol.
  const moved = new Set();
  for (const { path: file, basePath } of body.files) {
    if (!editableModule(file)) readOnly(file);
    if (basePath === undefined) continue;
    if (
      !moduleName(basePath) ||
      !editableModule(basePath) ||
      basePath === 'src/main.ts' ||
      moved.has(basePath) ||
      modules.has(basePath) ||
      !sourceLocation(dir, basePath)?.info ||
      !sourceLocation(dir, file)?.missing
    )
      reject();
    moved.add(basePath);
  }

  // Permissions belong to this request, even when its complete text matches
  // a cached language session opened with a different set of writable drafts.
  const writable = new Set(modules.keys());
  for (const target of sourceEntries(dir, /\.ts$/, false)) {
    const { file, info } = target;
    if (/\.d\.ts$/i.test(file)) continue;
    if (op === 'move' && file === to) reject();
    const included = writable.has(file) || moved.has(file);
    if (
      info.size > moduleLimit ||
      file.length > 480 ||
      (!included && (modules.size >= maxModules || size + info.size > maxBytes))
    )
      throw new RetroError(413, 'LANGUAGE_LIMIT', '文件 ' + file + ' 超出类型分析容量，无法安全重构。');
    if (included) continue;
    const content = readSource(target);
    if (content === null)
      throw new RetroError(409, 'LANGUAGE_STALE', '无法确认文件 ' + file + ' 的内容，请重新读取后再试。');
    modules.set(file, content);
    size += info.size;
  }
  return { modules, writable };
}

function transport(root) {
  const native = '@typescript/typescript-' + process.platform + '-' + process.arch;
  const fromCompiler = createRequire(require.resolve('typescript/package.json'));
  const exe = path.join(
    path.dirname(fromCompiler.resolve(native + '/package.json')),
    'lib',
    process.platform === 'win32' ? 'tsc.exe' : 'tsc'
  );
  const child = spawn(path.toNamespacedPath(exe), ['--lsp', '--stdio'], {
    cwd: root,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  });
  const exited = new Promise(resolve => child.once('close', resolve));
  let tail = Buffer.alloc(0),
    serial = 0,
    closed = false;
  const pending = new Map();
  const send = obj => {
    if (closed) throw unavailable();
    const json = JSON.stringify({ jsonrpc: '2.0', ...obj });
    child.stdin.write('Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json);
  };
  const stop = () => {
    if (closed) return;
    closed = true;
    for (const job of pending.values()) job.fail(unavailable());
    pending.clear();
    child.stdin.destroy();
    child.kill();
  };
  child.once('error', stop);
  child.stdin.on('error', stop);
  child.once('exit', stop);
  child.stdout.on('data', data => {
    try {
      tail = Buffer.concat([tail, data]);
      while (tail.length) {
        const at = tail.indexOf('\r\n\r\n');
        if (at < 0) {
          if (tail.length > 4096) stop();
          return;
        }
        const size = Number(/Content-Length:\s*(\d+)/i.exec(tail.toString('ascii', 0, at))?.[1]);
        if (!Number.isSafeInteger(size) || size > 12 * 1024 * 1024) return stop();
        const end = at + 4 + size;
        if (tail.length < end) return;
        const m = JSON.parse(tail.toString('utf8', at + 4, end));
        tail = tail.subarray(end);
        if (m.method) {
          if (m.id != null)
            send({ id: m.id, result: m.method === 'workspace/configuration' ? m.params.items.map(() => ({})) : null });
        } else {
          const job = pending.get(m.id);
          if (!job) continue;
          pending.delete(m.id);
          if (m.error) job.fail(new RetroError(422, 'LANGUAGE_REQUEST', '无法在此位置执行操作，请检查选中的符号。'));
          else job.done(m.result);
        }
      }
    } catch {
      stop();
    }
  });
  function call(method, params) {
    if (closed) throw unavailable();
    return new Promise((resolve, fail) => {
      const id = ++serial;
      const timer = setTimeout(stop, 18000);
      pending.set(id, {
        done: r => {
          clearTimeout(timer);
          resolve(r);
        },
        fail: e => {
          clearTimeout(timer);
          fail(e);
        }
      });
      send({ id, method, params });
    });
  }
  return { call, notify: (method, params) => send({ method, params }), stop, exited };
}

async function open({ key, engineDir, dir }, modules) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-types-')));
  const uri = name => pathToFileURL(path.join(root, name)).href;
  const write = (file, content) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { flag: 'wx' });
  };
  let port;
  async function close() {
    port?.stop();
    await port?.exited;
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 4 }).catch(() => {});
  }
  try {
    const config = tsconfigFor(projectIs3d(dir));
    // Keep external callers (for example tests/rules.test.ts) in the same
    // TypeScript project as src without opening any other files on disk.
    const external = [...modules.keys()].filter(file => !file.startsWith('src/'));
    if (external.length) config.files = external;
    write('tsconfig.json', JSON.stringify(config));
    for (const entry of ENGINE_DECLARATIONS)
      write('types/egret/' + path.basename(entry), fs.readFileSync(path.join(engineDir, entry)));
    write('types/egret7-wing.d.ts', EGRET7_WING_DTS);
    // Only the names are on disk. All game code arrives as unsaved buffers.
    for (const file of modules.keys()) write(file, '');
    port = transport(root);
    const { call, notify } = port;
    await call('initialize', {
      processId: process.pid,
      rootUri: uri(''),
      capabilities: {
        textDocument: {
          diagnostic: {},
          hover: { contentFormat: ['plaintext'] },
          signatureHelp: { signatureInformation: { documentationFormat: ['plaintext'] } }
        },
        workspace: { fileOperations: { willRename: true } }
      }
    });
    notify('initialized', {});
    const version = 1;
    const files = new Map();
    function moduleFor(url) {
      try {
        const file = path.relative(root, fileURLToPath(url)).split(path.sep).join('/');
        return files.has(file) ? file : undefined;
      } catch {
        return undefined;
      }
    }
    for (const [name, content] of modules) {
      notify('textDocument/didOpen', {
        textDocument: { uri: uri(name), languageId: 'typescript', version, text: content }
      });
      files.set(name, content);
    }
    const mapped = (url, range) => {
      const name = moduleFor(url);
      if (!name || !range) return null;
      return { path: name, ...range.start, endLine: range.end.line, endCharacter: range.end.character };
    };
    async function run({ op, filePath, line = 0, character = 0, name, to }, writable) {
      const textDocument = { uri: uri(filePath) },
        position = { line, character };
      if (op === 'diagnostics') {
        const issues = [];
        const documents = [filePath, ...[...files.keys()].filter(k => k !== filePath)];
        for (const file of documents) {
          const r = await call('textDocument/diagnostic', { textDocument: { uri: uri(file) } });
          for (const d of r?.items ?? []) {
            if (d.severity > 2) continue;
            issues.push({
              ...mapped(uri(file), d.range),
              message: String(d.message).replaceAll(root, '').slice(0, 480),
              code: d.code,
              severity: d.severity
            });
            if (issues.length >= 160) return { issues, truncated: true };
          }
        }
        return { issues };
      }
      const r =
        op === 'move'
          ? await call('workspace/willRenameFiles', { files: [{ oldUri: textDocument.uri, newUri: uri(to) }] })
          : await call('textDocument/' + op, {
              textDocument,
              position,
              ...(op === 'rename'
                ? { newName: name }
                : op === 'references'
                  ? { context: { includeDeclaration: true } }
                  : {})
            });
      if (op === 'move' || op === 'rename') {
        const edits = [];
        for (const [url, changes] of [
          ...Object.entries(r?.changes ?? {}),
          ...(r?.documentChanges ?? []).map(d => [d.textDocument?.uri, d.edits])
        ]) {
          const file = moduleFor(url);
          if (!file || !Array.isArray(changes)) reject();
          if (changes.length && !writable.has(file)) readOnly(file);
          for (const change of changes) edits.push({ ...mapped(url, change.range), text: change.newText });
        }
        if (!edits.length && op === 'rename') reject();
        return { edits };
      }
      if (op === 'completion') {
        return {
          members: (r?.items ?? r ?? [])
            .filter(x => !x.additionalTextEdits && !x.data?.source)
            .slice(0, 140)
            .map(m => ({ name: m.label, signature: m.detail || m.label }))
        };
      }
      if (op === 'hover' || op === 'signatureHelp') {
        const item = r?.signatures?.[r.activeSignature ?? 0];
        const text = op === 'hover' ? r?.contents : item?.documentation;
        const info = [item?.label, ...[text].flat().map(t => (typeof t === 'string' ? t : t?.value))]
          .filter(Boolean)
          .join('\n');
        return { info: info.replaceAll(root, '').slice(0, 1500) };
      }
      return {
        locations: [r ?? []]
          .flat()
          .map(loc => mapped(loc.uri || loc.targetUri, loc.range || loc.targetSelectionRange))
          .filter(Boolean)
          .slice(0, 500)
      };
    }
    return { key, engineDir, files, run, close };
  } catch (e) {
    await close();
    throw e;
  }
}

let session,
  idle,
  epoch = 0;
let queue = Promise.resolve();
function release() {
  clearTimeout(idle);
  const current = session;
  session = undefined;
  return current?.close();
}
export async function closeLanguage() {
  epoch++;
  await release();
  await queue;
  await release();
}
export async function queryLanguage(options) {
  const { modules, writable } = check(options.body, options.dir),
    generation = epoch;
  const operation = queue.then(async () => {
    clearTimeout(idle);
    if (epoch !== generation) throw unavailable();
    try {
      // TypeScript 7.0.2 can return diagnostics for the previous buffer after
      // didChange, even on a second pull. Never use stale spans to rename a
      // symbol. Share one service for navigation and checks of identical text.
      if (
        !session ||
        session.key !== options.key ||
        session.engineDir !== options.engineDir ||
        session.files.size !== modules.size ||
        [...modules].some(([name, text]) => session.files.get(name) !== text)
      ) {
        await release();
        session = await open(options, modules);
        if (epoch !== generation) throw unavailable();
      }
      const result = await session.run(options.body, writable);
      idle = setTimeout(release, 90000);
      idle.unref();
      return result;
    } catch (e) {
      await release();
      throw e instanceof RetroError ? e : unavailable();
    }
  });
  queue = operation.catch(() => {});
  return operation;
}
