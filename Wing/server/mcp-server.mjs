// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Built-in Model Context Protocol (MCP) Server
 * Supports both Streamable HTTP (`POST /mcp`) and Stdio (`egret-wing-mcp`),
 * allowing Codex / Claude Code / WorkBuddy to operate invisibly on live Egret 7 projects.
 *
 * The build, export and doctor tools are the engine's `egret` command: they call the functions of
 * tools/egret-commands.mjs in the checkout this Wing sits in, and answer with the result object `egret <command> --json`
 * prints. A Wing that runs from no checkout, such as the desktop package, has no such file and its tools say so.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The export targets of `egret export`, as tools/egret-commands.mjs names them. */
const EXPORT_TARGETS = ['web', 'wechat', 'douyin', 'android', 'ios', 'harmonyos'];
/** The tools whose answer is a result object of the egret command; one with ok false is a tool error. */
const ENGINE_TOOLS = new Set(['wing_build_engine', 'wing_export_project', 'wing_doctor']);

/**
 * tools/egret-commands.mjs of the checkout this Wing sits in, or undefined. Only that checkout counts: its
 * Wing/server/mcp-server.mjs must be this very file, so that a file of the same name beside a copy of Wing elsewhere
 * is never imported.
 */
export function engineCommandsFile(here = fileURLToPath(import.meta.url)) {
  const checkout = path.resolve(path.dirname(here), '..', '..');
  const file = path.join(checkout, 'tools', 'egret-commands.mjs');
  try {
    // The native realpath names each folder as the disk spells it, so Wing started through a path in other letter
    // case (Windows, a Mac) is still this file; Node's own realpath keeps the letters it was given.
    const own = fs.realpathSync.native(path.join(checkout, 'Wing', 'server', 'mcp-server.mjs'));
    if (own !== fs.realpathSync.native(here)) return undefined;
    return fs.statSync(file).isFile() ? file : undefined;
  } catch {
    return undefined;
  }
}

/** The egret command's functions, or null where this Wing runs from no checkout. */
export async function loadEngineCommands(file = engineCommandsFile()) {
  return file === undefined ? null : import(pathToFileURL(file).href);
}

export const WING_MCP_TOOLS = [
  {
    name: 'wing_list_projects',
    description: '列出当前 Egret Wing 工作区中的所有白鹭 7 游戏工程及其修订号、模式与简介。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'wing_get_project',
    description: '读取指定白鹭 7 游戏工程的元信息、game.mjs 源码、tuning.json 手感参数与四层活体记忆摘要。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId']
    }
  },
  {
    name: 'wing_write_game',
    description:
      '更新 game.mjs 与可选 tuning.json，保留 @pinned 参数并记录修订。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        summary: { type: 'string' },
        gameMjs: { type: 'string' },
        tuning: { type: 'object' }
      },
      required: ['projectId', 'gameMjs']
    }
  },
  {
    name: 'wing_patch_tuning',
    description: '更新 tuning.json 中未锁定的手感参数。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        values: { type: 'object' }
      },
      required: ['projectId', 'values']
    }
  },
  {
    name: 'wing_capture_spark',
    description: '向灵感胶囊盒写入一条随时迸发的创意点子，绝不打断正在执行的任务。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        text: { type: 'string' },
        scene: { type: 'string' }
      },
      required: ['text']
    }
  },
  {
    name: 'wing_create_from_spark',
    description:
      '按一句话描述创建白鹭引擎 7 可玩工程，由 Wing 连接的 AI 编写；新工程运行在 Wing 为未选引擎的游戏所用的引擎上：已就绪的最新兼容发布版，没有时为 Wing 自带的引擎。所选 AI 不可用时返回 AI_UNAVAILABLE 或 AI_GENERATION_FAILED；完全没有连接 AI 时套用内置玩法之一，并在 project.notice 里说明。',
    inputSchema: {
      type: 'object',
      properties: { brief: { type: 'string' } },
      required: ['brief']
    }
  },
  {
    name: 'wing_search_egret_guide',
    description: '检索 Wing 自带白鹭引擎 7 的 llms.txt API 速查规范，消除引擎 API 幻觉。',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query']
    }
  },
  {
    name: 'wing_build_engine',
    description:
      'Builds the engine packages of the Egret checkout this Wing runs from, through the same function as `egret build --json` (tools/build.mjs), and returns its result object: ok, exitCode, outputs and diagnostics. 用与 egret build 相同的函数构建 Wing 所在白鹭引擎检出的引擎包，返回同一结果对象。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'wing_export_project',
    description:
      'Exports a Wing project through the same function as `egret export <target> --json`, into out, a new absolute folder: web writes one playable HTML file, wechat and douyin a mini game zip. android, ios and harmonyos take a portable native project, so for a Wing project they answer not available (exitCode 3). 用与 egret export 相同的函数导出 Wing 工程到新的绝对路径 out：web 为单个可玩 HTML，wechat 与 douyin 为小游戏 zip；android、ios、harmonyos 需要可移植原生工程，对 Wing 工程返回不可用（exitCode 3）。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        target: { type: 'string', enum: EXPORT_TARGETS },
        out: { type: 'string', description: 'A new absolute folder for the export. 导出用的新绝对路径。' }
      },
      required: ['projectId', 'target', 'out']
    }
  },
  {
    name: 'wing_doctor',
    description:
      'Checks the toolchain and installation of the Egret checkout this Wing runs from, check by check, through the same function as `egret doctor --json` (tools/doctor.mjs). 用与 egret doctor 相同的函数逐项检查白鹭引擎检出的工具链与安装。',
    inputSchema: {
      type: 'object',
      properties: { strict: { type: 'boolean' }, preinstall: { type: 'boolean' } }
    }
  }
];

export function createMcpDispatcher({
  workspace,
  ensureWritableTarget,
  memory,
  orchestrator,
  llmsTxtPath,
  onProjectMutated,
  loadEngineCommands: loadCommands = loadEngineCommands
}) {
  /** The egret command's functions; a Wing without its checkout answers EGRET_CLI_CHECKOUT_REQUIRED. */
  async function engineCommands() {
    const commands = await loadCommands();
    if (!commands)
      throw Object.assign(
        new Error(
          'The build, export and doctor tools run the egret command of an Egret engine checkout, and this Wing runs from none.'
        ),
        { code: 'EGRET_CLI_CHECKOUT_REQUIRED' }
      );
    return commands;
  }

  async function callTool(name, args = {}) {
    if (name === 'wing_build_engine') return (await engineCommands()).build({});
    if (name === 'wing_doctor')
      return (await engineCommands()).doctor({
        ...(typeof args.strict === 'boolean' ? { strict: args.strict } : {}),
        preinstall: args.preinstall === true
      });
    if (name === 'wing_export_project') {
      // The server's own folder means nothing to the client, so the output is named in full.
      if (typeof args.out !== 'string' || !path.isAbsolute(args.out))
        throw new Error('out must be the absolute path of a new folder');
      const { dir } = workspace.requireProject(args.projectId);
      return (await engineCommands()).exportProject({ target: args.target, project: dir, out: args.out });
    }
    if (name === 'wing_list_projects') {
      return { projects: workspace.listCatalog().allProjects };
    }
    if (name === 'wing_get_project') {
      const { dir } = workspace.requireProject(args.projectId);
      const project = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
      const tuning = JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'));
      const gameMjs = fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8');
      const memoryBrief = memory.buildAgentMemoryBrief(args.projectId);
      return { project, tuning, gameMjs, memoryBrief };
    }
    if (name === 'wing_write_game') {
      if (typeof args.gameMjs !== 'string') throw new Error('gameMjs must be a string');
      const { id: projectId, dir, autoForked } = ensureWritableTarget(args.projectId);
      const metaPath = path.join(dir, 'wing.project.json');
      const tuningPath = path.join(dir, 'tuning.json');
      const codePath = path.join(dir, 'game.mjs');
      const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(projectId, args.tuning || curTuning);
      const nextRev = (project.revision || 1) + 1;
      const nextMeta = { ...project, revision: nextRev, updatedAt: new Date().toISOString() };
      fs.writeFileSync(codePath, args.gameMjs, 'utf8');
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');
      memory.saveRevisionSnapshot(projectId, {
        revision: nextRev,
        summary: args.summary || `MCP 写入修订 r${nextRev}`,
        code: args.gameMjs,
        tuning: tuningDoc
      });
      onProjectMutated?.(projectId, 'code-updated');
      return { ok: true, projectId, autoForked, revision: nextRev, protectedKeys };
    }
    if (name === 'wing_patch_tuning') {
      const { id: projectId, dir, autoForked } = ensureWritableTarget(args.projectId);
      const tuningPath = path.join(dir, 'tuning.json');
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const patched = {
        ...curTuning,
        parameters: (curTuning.parameters || []).map(p =>
          Object.prototype.hasOwnProperty.call(args.values || {}, p.key) ? { ...p, value: args.values[p.key] } : p
        )
      };
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(projectId, patched);
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      onProjectMutated?.(projectId, 'tuning-updated', tuningDoc);
      return { ok: true, projectId, autoForked, tuning: tuningDoc, protectedKeys };
    }
    if (name === 'wing_capture_spark') {
      const target = args.projectId ? ensureWritableTarget(args.projectId) : null;
      const projectId = target?.id ?? null;
      const spark = memory.captureSpark({
        projectId,
        text: args.text,
        scene: args.scene || 'MCP 外部灵感注入'
      });
      onProjectMutated?.(projectId, 'spark-captured', spark);
      return { ok: true, projectId, autoForked: target?.autoForked ?? false, spark };
    }
    if (name === 'wing_create_from_spark') {
      const project = await orchestrator.createProjectFromSpark({ brief: args.brief });
      onProjectMutated?.(project.id, 'project-created', project);
      return { ok: true, projectId: project.id, project };
    }
    if (name === 'wing_search_egret_guide') {
      const text = fs.existsSync(llmsTxtPath) ? fs.readFileSync(llmsTxtPath, 'utf8') : '';
      const q = String(args.query || '').toLowerCase();
      const sections = text.split(/\n(?=## )/);
      const hits = sections.filter(s => s.toLowerCase().includes(q)).slice(0, 3);
      return { matches: hits.length ? hits : sections.slice(0, 2) };
    }
    throw new Error(`Unknown MCP tool: ${name}`);
  }

  return {
    async handleRpc(rpc) {
      const { id, method, params } = rpc || {};
      try {
        if (method === 'initialize') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: params?.protocolVersion || '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'egret-wing-mcp', version: '1.0.0' }
            }
          };
        }
        if (method === 'notifications/initialized') {
          return null;
        }
        if (method === 'tools/list') {
          return { jsonrpc: '2.0', id, result: { tools: WING_MCP_TOOLS } };
        }
        if (method === 'tools/call') {
          const data = await callTool(params?.name, params?.arguments || {});
          // A result object of the egret command that did not succeed is a tool error the client should read.
          const failed = ENGINE_TOOLS.has(params?.name) && data?.ok === false;
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              ...(failed ? { isError: true } : {})
            }
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` }
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          // A Wing error carries its stable code as the JSON-RPC error data.
          error: {
            code: -32000,
            message: err?.message || String(err),
            ...(typeof err?.code === 'string' ? { data: { code: err.code } } : {})
          }
        };
      }
    }
  };
}
