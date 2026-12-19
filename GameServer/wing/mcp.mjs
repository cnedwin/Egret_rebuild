// SPDX-License-Identifier: Apache-2.0
// Optional local stdio adapter. Tool arguments never choose an executable, command line, absolute path or model URL.
import { CapabilitiesError, readCapabilities, templates } from './capabilities.mjs';
import { CapacityError, readCapacity } from './capacity.mjs';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, lstatSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintFile, logicalPath, ownerRelativePath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';
import { checkWingProject, creationSource, PlanFailure, runEgs, verifyPublicBuild } from './health.mjs';
import { createWingPreview, QuestBudgetError } from './preview.mjs';

const templateRoot = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const name = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,47}$' };
const uuid = { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' };
const sourceId = { type: 'string', pattern: '^[0-9a-f]{64}$' };
const room = {
  playerCount: { type: 'integer', minimum: 2, maximum: 16 },
  minPlayers: { type: 'integer', minimum: 2, maximum: 16 },
  teamCount: { type: 'integer', minimum: 0, maximum: 2, enum: [0, 2] }
};
const questTurns = {
  fullRounds: { type: 'boolean', description: 'Use complete rounds (default for new quests) or false for a fixed total. 新冒险默认采用完整轮次，设为 false 可固定总步数。' },
  turnLimit: {
    type: 'integer', minimum: 2, maximum: 128,
    description: 'Total moves across all seats. Full rounds require a multiple of the seat count. 全局总步数。完整轮次要求总步数为席位数的整数倍。'
  }
};
const targetScore = { type: 'integer', minimum: 1, maximum: 100 };
const label = { type: 'string', minLength: 1, maxLength: 24 };
const closed = (properties, optional = {}) => ({
  type: 'object', properties: { ...properties, ...optional }, required: Object.keys(properties), additionalProperties: false
});
const move = closed({
  label, energy: { type: 'integer', minimum: -9, maximum: 9 },
  points: { type: 'integer', minimum: 0, maximum: 9 }, next: { type: 'integer', minimum: 0, maximum: 7 }
});
const scene = closed({ name: label, moves: { type: 'array', minItems: 2, maxItems: 4, items: move } });
const design = {
  description: 'Quest JSON up to 4096 bytes. Reach every scene from index zero. Each scene needs distinct moves and a nonnegative energy option. 冒险设计最多 4096 字节。从第零幕可到达所有场景，每幕选项名称互异，至少一项不耗能。',
  ...closed({
    title: label, energy: { type: 'integer', minimum: 0, maximum: 9 }, targetScore,
    palette: { type: 'string', enum: ['ocean', 'ember'] },
    strategy: { type: 'string', enum: ['greedy', 'reserve'] },
    scenes: { type: 'array', minItems: 1, maxItems: 8, items: scene }
  }, questTurns)
};
const patch = {
  type: 'object', minProperties: 1, additionalProperties: false,
  properties: {
    ...room,
    targetScore, ...questTurns,
    questionMs: { type: 'integer', minimum: 100, maximum: 120000 },
    botDelayMs: { type: 'integer', minimum: 0, maximum: 119999 },
    lockOnWrong: { type: 'boolean' },
    length: { type: 'integer', minimum: 5, maximum: 48 },
    maxStep: { type: 'integer', minimum: 2, maximum: 4 },
    noRepeat: { type: 'boolean' },
    misere: { type: 'boolean' }
  }
};

function tool(action, description, properties, required = Object.keys(properties)) {
  return {
    name: 'wing_egs_' + action, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false }
  };
}

const project = { projectId: name };
const tools = [
  tool('create',
    'Creates a project using at most one of template, description, design or brief. Quest accepts local design data or a brief requiring an author model. A configured model receives descriptions and briefs. 从模板、描述、设计或创意简报中选一项创建工程。冒险可直接使用本地设计，也可向创作模型发送简报。配置模型后，描述也会发送给模型。',
    { ...project, ...room, template: { type: 'string', enum: templates },
      description: { type: 'string', maxLength: 2048 }, design, brief: { type: 'string', maxLength: 2048 } },
    ['projectId']),
  tool('inspect',
    'Reads the Egret API, seat contract, editable parameters and source identity of a registered EGS project. Set includeCapacity for a read-only snapshot of local fleet reservations, node health and scaling advice. 读取已登记工程的白鹭接口、席位契约、可调参数和源码标识。按需只读查看本地集群容量预留、节点健康状况和扩缩容建议。',
    { ...project, includeCapacity: { type: 'boolean' } }, ['projectId']),
  tool('plan',
    'Simulates a quiz, quest or Firefly Relay change and returns a diff and sourceId without writing files. 模拟抢答、冒险或萤火接力参数变更，返回差异与源码标识，不写入工程。',
    { ...project, patch }),
  tool('fork',
    'Applies a checked patch to a new EGS copy. Use the plan sourceId to reject outdated edits. 使用方案的源码标识校验变更，在新工程副本中应用参数。',
    { ...project, patch, sourceId, newProjectId: name }),
  tool('check',
    'Checks simulation, replay, public files and live sessions. Returns a recordingId for comparison. 验证模拟、回放、公开文件和真实会话，返回可用于比较的录制标识。',
    project),
  tool('preview',
    'Starts one local recorded Wing preview. Give the local user the launchUrl to open within two minutes. 启动一次本地录制预览。请本机用户在两分钟内打开启动页。',
    project),
  tool('stop',
    'Stops the recorded Wing preview and returns its recordingId if a room was joined. 关闭本次舞台预览，已加入房间时返回录制标识。',
    { sessionId: uuid }),
  tool('compare',
    'Replays a recording from this session against current EGS rules and locates the first changed ruling. 用当前规则回放本次会话的录制，定位首次变化的判定。',
    { ...project, recordingId: uuid }),
  tool('export',
    'Builds a new local EGS deployment under outputId and verifies its public files. No upload. 在新目录中构建本地部署包并检查公开文件，不上传。',
    { ...project, outputId: name }),
  tool('capabilities',
    'Checks local author and bot configuration before project creation without contacting providers. Wing previews use rule bots and receive no model settings. 建项前在本机检查作者和机器人模型配置，不请求模型服务。Wing 试玩只使用规则机器人，不传入模型配置。',
    { template: { type: 'string', enum: templates } }, [])
];

class ToolError extends Error {}
function requireThat(condition, code = 'EGS_INVALID_ARGUMENT') {
  if (!condition) throw new ToolError(code);
}

// Validate the same closed shapes advertised in tools/list. Paths and flags have no input slot.
function validate(schema, value) {
  if (schema.type === 'object') {
    requireThat(value !== null && typeof value === 'object' && !Array.isArray(value));
    const fields = Object.keys(value);
    requireThat(fields.length >= (schema.minProperties ?? 0));
    for (const key of schema.required ?? []) requireThat(Object.hasOwn(value, key));
    for (const key of fields) {
      requireThat(Object.hasOwn(schema.properties, key));
      validate(schema.properties[key], value[key]);
    }
  } else if (schema.type === 'array') {
    requireThat(Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems);
    for (const item of value) validate(schema.items, item);
  } else if (schema.type === 'integer') {
    if (schema.enum) requireThat(schema.enum.includes(value));
    requireThat(Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum);
  } else {
    requireThat(typeof value === schema.type);
    if (schema.enum) requireThat(schema.enum.includes(value));
    if (schema.pattern) requireThat(new RegExp(schema.pattern).test(value));
    if (schema.minLength) requireThat([...value].length >= schema.minLength);
    if (schema.maxLength) requireThat([...value].length <= schema.maxLength);
  }
}

function identity(path, directory = true) {
  requireThat(isAbsolute(path) && samePhysicalPath(path, realpathSync.native(path)), 'EGS_INVALID_PATH');
  const stat = lstatSync(path, { bigint: true });
  requireThat(directory ? stat.isDirectory() : stat.isFile(), 'EGS_INVALID_PATH');
  return stat.dev + ':' + stat.ino;
}

function safeTree(root) {
  const pending = [root];
  while (pending.length) {
    const dir = pending.pop();
    for (const child of readdirSync(dir)) {
      const path = join(dir, child);
      ownerRelativePath(root, path);
      const stat = lstatSync(path);
      if (stat.isDirectory()) pending.push(path);
      else requireThat(stat.isFile() && stat.nlink === 1, 'EGS_INVALID_PATH');
    }
  }
}

const landing = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Egret Wing · 联机试玩</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #eff6f7;
    color: #142e59; font: 16px/1.6 system-ui, sans-serif; }
  main { max-width: 26rem; padding: clamp(20px, 6vw, 42px); margin: 18px; background: white;
    border-radius: 24px; box-shadow: 0 10px 30px #142e5914; }
  strong { color: #006f65; } h1 { font-size: 1.6rem; } p { color: #516580; }
  button { background: #142e59; color: white; border: 0; border-radius: 14px; cursor: pointer;
    font: inherit; font-weight: bold; padding: 14px; width: 100%; margin-top: 12px; }
  button:hover { background: #234b89; }
</style>
<main>
  <strong>Egret Wing</strong>
  <h1>两名玩家，一个观众视角</h1>
  <p>点击后，三个视角将在同一舞台上打开。对局操作会在本机录制，请勿分享试玩地址。</p>
  <p lang="en">Open three views on one stage. This local session records game actions. Keep the invitation private.</p>
  <form method="post" action="/open"><button>打开联机舞台 · Open preview</button></form>
</main></html>`;

// Neither the tool response nor the landing page contains a ticket. Only a same-origin local
// navigation made by a user gesture can consume the one-shot redirect to the private stage.
async function launchPage(target) {
  let origin;
  let used = false;
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    // A no-referrer form sends Origin: null in Chromium. Keep the local POST origin and omit cross-origin referrers.
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    const headers = request.headers;
    if (used || request.headersDistinct.host?.length !== 1 || 'http://' + headers.host !== origin) {
      return response.writeHead(403).end();
    }
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end(landing);
    }
    if (request.method !== 'POST' || request.url !== '/open' || headers.origin !== origin ||
        headers['sec-fetch-mode'] !== 'navigate' || headers['sec-fetch-user'] !== '?1') {
      return response.writeHead(403).end();
    }
    used = true;
    response.writeHead(303, { Location: target, Connection: 'close' }).end();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const close = () => {
    used = true;
    server.close();
    server.closeAllConnections();
  };
  const timer = setTimeout(close, 120000);
  timer.unref();
  return { url: origin + '/', dispose() { clearTimeout(timer); close(); } };
}

export function createGameServerTools({ binary, workspace, projects = '' }) {
  const rootId = identity(workspace);
  const binaryId = identity(binary, false);
  accessSync(binary, constants.X_OK);
  const registered = new Map();
  const recordings = new Map();
  let session;

  function directory(id) {
    validate(name, id);
    return join(workspace, logicalPath(id));
  }

  function register(id) {
    const dir = directory(id);
    const current = identity(dir);
    requireThat(readdirSync(workspace).includes(id), 'EGS_INVALID_PATH');
    safeTree(dir);
    for (const file of ['game.json', 'worker.mjs', 'rules/index.ts', 'client/index.mjs']) fingerprintFile(dir, file);
    registered.set(id, current);
  }
  if (projects) for (const id of projects.split(',')) register(id);

  function existing(id) {
    const path = directory(id);
    requireThat(registered.has(id) && registered.get(id) === identity(path), 'EGS_PROJECT_NOT_REGISTERED');
    safeTree(path);
    return path;
  }

  function fresh(id) {
    const path = directory(id);
    requireThat(!lstatSync(path, { throwIfNoEntry: false }), 'EGS_DESTINATION_EXISTS');
    return path;
  }

  function remember(dir, file) {
    const { sha256 } = fingerprintFile(dir, file);
    const id = randomUUID();
    recordings.set(id, { dir, file, sha256 });
    return id;
  }

  async function stop() {
    const active = session;
    if (!active) return;
    session = undefined;
    clearTimeout(active.deadline);
    active.launch.dispose();
    await active.preview.dispose();
    return active;
  }

  async function invoke(toolName, args) {
    const definition = tools.find(item => item.name === toolName);
    requireThat(definition);
    if (toolName === 'wing_egs_capabilities' && args === undefined) args = {};
    validate(definition.inputSchema, args);
    const { projectId } = args;
    if (toolName === 'wing_egs_stop') {
      requireThat(session?.id === args.sessionId, 'EGS_UNKNOWN_SESSION');
      // Always retire both servers, even when the binary or workspace was replaced during play.
      const { dir, dirId } = await stop();
      try {
        if (identity(workspace) !== rootId || identity(dir) !== dirId) return { recordingId: null };
      } catch { return { recordingId: null }; }
      const file = readdirSync(dir).find(file => /^[a-f0-9]{32}\.egs$/.test(file));
      return { recordingId: file ? remember(dir, file) : null };
    }
    requireThat(rootId === identity(workspace) && binaryId === identity(binary, false), 'EGS_INVALID_PATH');
    if (toolName === 'wing_egs_capabilities') return readCapabilities(binary, args.template);
    if (toolName === 'wing_egs_create') {
      const template = creationSource(args);
      requireThat(template);
      const target = fresh(projectId);
      for (const [key, flag] of [['playerCount', '--players'], ['minPlayers', '--min-players'], ['teamCount', '--teams']]) {
        if (Object.hasOwn(args, key)) template.push(flag, String(args[key]));
      }
      const result = await runEgs({ binary, project: templateRoot }, ['new', target, ...template]);
      register(projectId);
      // Include the generated module names, never the absolute project directory.
      const { game, check, room, turnBudget, design, writes } = result;
      return { projectId, game, check, ...(room && { room }), ...(turnBudget && { turnBudget }), ...(design && { design, writes }) };
    }
    const options = { binary, project: existing(projectId) };
    if (toolName === 'wing_egs_inspect') {
      const info = await runEgs(options, ['inspect']);
      if (args.includeCapacity) info.capacity = await readCapacity(info.game);
      return { projectId, ...info };
    }
    if (toolName === 'wing_egs_plan') return { projectId, ...await runEgs(options, ['plan', '--patch', JSON.stringify(args.patch)]) };
    if (toolName === 'wing_egs_fork') {
      const target = fresh(args.newProjectId);
      const current = await runEgs(options, ['inspect']);
      requireThat(current.sourceId === args.sourceId, 'EGS_SOURCE_CHANGED');
      const result = await runEgs(options, ['fork', '--patch', JSON.stringify(args.patch),
        '--source-id', args.sourceId, '--output', target]);
      register(args.newProjectId);
      return { projectId: args.newProjectId, ...result };
    }
    if (toolName === 'wing_egs_check') {
      const dir = mkdtempSync(join(workspace, '.egs-records-'));
      const result = await checkWingProject({ ...options, record: join(dir, 'simulation.egs') });
      return { projectId, ...result, recordingId: remember(dir, 'simulation.egs') };
    }
    if (toolName === 'wing_egs_preview') {
      requireThat(!session, 'EGS_PREVIEW_ACTIVE');
      const dir = mkdtempSync(join(workspace, '.egs-records-'));
      const dirId = identity(dir);
      const preview = await createWingPreview({ ...options, recordDir: dir });
      try {
        const launch = await launchPage(preview.url);
        const id = randomUUID();
        const deadline = setTimeout(() => { void stop().catch(() => {}); }, 15 * 60 * 1000);
        deadline.unref();
        session = { id, dir, dirId, preview, launch, deadline };
        return { projectId, sessionId: id, launchUrl: launch.url, expiresInSeconds: 120 };
      } catch (error) {
        await preview.dispose();
        throw error;
      }
    }
    if (toolName === 'wing_egs_compare') {
      const recording = recordings.get(args.recordingId);
      requireThat(recording, 'EGS_UNKNOWN_RECORDING');
      const { dir, file, sha256 } = recording;
      requireThat(fingerprintFile(dir, file).sha256 === sha256, 'EGS_RECORDING_CHANGED');
      try {
        const result = await runEgs(options, ['replay', join(dir, file), '--compare']);
        return { projectId, matched: true, ...result };
      } catch (error) {
        const found = /^(View differs|Ruling differs|State differs|Rejected) at sequence (\d+)(?: for (p(?:1[0-6]|[1-9])|spectator))?$/.exec(error.message);
        if (!found) throw error;
        return { projectId, matched: false, difference: { kind: found[1], sequence: found[2], seat: found[3] ?? null } };
      }
    }
    requireThat(toolName === 'wing_egs_export');
    const output = fresh(args.outputId);
    const { buildHash, rulesHash, game } = await runEgs(options, ['build', '--output', output]);
    return { projectId, outputId: args.outputId, game, buildHash, rulesHash, files: verifyPublicBuild(output) };
  }

  // Serialize mutations and drain commands received before stdin closed, including a pending preview start.
  let queue = Promise.resolve();
  let closed = false;
  return {
    tools,
    call(toolName, args) {
      if (closed) return Promise.resolve({ ok: false, error: 'EGS_SESSION_CLOSED' });
      queue = queue.then(async () => {
        try { return { ok: true, ...await invoke(toolName, args) }; }
        catch (error) {
          const known = error instanceof ToolError || error instanceof PlanFailure
            || error instanceof QuestBudgetError || error instanceof CapacityError || error instanceof CapabilitiesError;
          return { ok: false, error: known ? error.message : 'EGS_OPERATION_FAILED' };
        }
      });
      return queue;
    },
    async dispose() {
      closed = true;
      await queue;
      await stop();
    }
  };
}
