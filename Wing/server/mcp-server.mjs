// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Built-in Model Context Protocol (MCP) Server
 * Supports both Streamable HTTP (`POST /mcp`) and Stdio (`egret-wing-mcp`),
 * allowing Codex / Claude Code / WorkBuddy to operate invisibly on live Egret 7 projects.
 *
 * The discovery, build, export and doctor tools are the engine's `egret` command: they call the functions of
 * tools/egret-commands.mjs in the checkout this Wing sits in, and answer with the result object `egret <command> --json`
 * prints. A Wing that runs from no checkout, such as the desktop package, has no such file and its tools say so.
 *
 * The guide, explain and check tools are the command's `guide`, `explain` and `check`, from tools/egret-guide.mjs and
 * tools/egret.mjs: those of the engine knowledge the desktop package carries (vendor/egret-knowledge, which
 * scripts/build-desktop.mjs writes), or else those of the checkout. They answer as the command does, without a checkout.
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** All four checkout tools remain discoverable when their shared command component is unavailable. */
const CHECKOUT_TOOLS = ['wing_describe_commands', 'wing_build_engine', 'wing_export_project', 'wing_doctor'];
/** A result with ok false is a tool error. */
const RESULT_TOOLS = new Set([
  ...CHECKOUT_TOOLS,
  'wing_check_project',
  'wing_check_shader',
  'wing_preview_shader',
  'wing_prepare_wechat',
  'wing_prepare_douyin'
]);
/** What a client of the MCP server asks with to read a card of the guide by its id. */
const READ_CARD = id => `wing_search_egret_guide "${id}"`;
const GUIDE_PHASES = ['prototype', 'content', 'delivery'];

/** Translate the two structured requests to read-only guide options. Plain queries stay literal. */
function guideRequest(args) {
  const usage = () => {
    throw Object.assign(new Error('Provide query, case alone, or phase with genre, query or both.'), {
      code: 'EGRET_CLI_USAGE'
    });
  };
  if (!args || typeof args !== 'object' || Array.isArray(args)) usage();
  // Only a workspace id can select a project. A query is never parsed as CLI arguments.
  if (Object.hasOwn(args, 'projectId')) {
    if (
      typeof args.projectId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(args.projectId) ||
      typeof args.query !== 'string' ||
      !args.query.trim() ||
      Object.keys(args).length !== 2
    )
      usage();
    return args.query.trim();
  }
  const fields = Object.keys(args);
  for (const key of fields) {
    if (!['query', 'case', 'phase', 'genre'].includes(key) || typeof args[key] !== 'string' || !args[key].trim())
      usage();
  }
  const query = args.query?.trim();
  if (fields.length === 1 && query) return query;
  if (fields.some(key => args[key].trim().startsWith('-'))) usage();
  if (fields.length === 1 && args.case) return ['--case', args.case.trim()];
  if (args.case || !GUIDE_PHASES.includes(args.phase) || (!args.genre && !query)) usage();
  return ['--phase', args.phase, ...(args.genre ? ['--genre', args.genre.trim()] : []), ...(query ? [query] : [])];
}

/**
 * The checkout this Wing sits in, or undefined. Only that checkout counts: its Wing/server/mcp-server.mjs must be this
 * very file, so that a file of the same name beside a copy of Wing elsewhere is never imported.
 */
function ownCheckout(here) {
  const checkout = path.resolve(path.dirname(here), '..', '..');
  try {
    // The native realpath names each folder as the disk spells it, so Wing started through a path in other letter
    // case (Windows, a Mac) is still this file; Node's own realpath keeps the letters it was given.
    const own = fs.realpathSync.native(path.join(checkout, 'Wing', 'server', 'mcp-server.mjs'));
    return own === fs.realpathSync.native(here) ? checkout : undefined;
  } catch {
    return undefined;
  }
}

/** tools/egret-commands.mjs of the checkout this Wing sits in, or undefined. */
export function engineCommandsFile(here = fileURLToPath(import.meta.url)) {
  const checkout = ownCheckout(here);
  const file = checkout && path.join(checkout, 'tools', 'egret-commands.mjs');
  return file && fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : undefined;
}

/** The egret command's functions, or null where this Wing runs from no checkout. */
export async function loadEngineCommands(file = engineCommandsFile()) {
  if (file === undefined) return null;
  const commands = await import(pathToFileURL(file).href);
  const tools = commands.WING_COMMAND_TOOLS;
  if (
    !Array.isArray(tools) ||
    tools.length !== CHECKOUT_TOOLS.length ||
    !CHECKOUT_TOOLS.every(name =>
      tools.some(
        tool => tool?.name === name && typeof tool.description === 'string' && tool.inputSchema?.type === 'object'
      )
    ) ||
    !['describeCommands', 'build', 'exportProject', 'doctor'].every(name => typeof commands[name] === 'function')
  )
    throw new Error('Incomplete checkout command component.');
  return commands;
}

/** Whether a folder holds the guide's tools and its cards, in the layout of the checkout. */
const holdsGuide = dir =>
  ['tools/egret-guide.mjs', 'tools/egret.mjs', 'guide/cards'].every(relative =>
    fs.existsSync(path.join(dir, relative))
  );

/**
 * The folder whose tools/ and guide/ hold the engine guide and its command: the engine knowledge a packaged Wing
 * carries beside its server, or else the checkout this very Wing sits in. Undefined when neither holds them.
 */
export function engineGuideDir(here = fileURLToPath(import.meta.url)) {
  const packaged = path.resolve(path.dirname(here), '..', 'vendor', 'egret-knowledge');
  if (holdsGuide(packaged)) return packaged;
  const checkout = ownCheckout(here);
  return checkout && holdsGuide(checkout) ? checkout : undefined;
}

/**
 * The guide's functions (tools/egret-guide.mjs) and the command's (tools/egret.mjs) of `dir`, or null without them.
 * Each reads the guide and the references beside it, wherever `dir` is.
 */
export async function loadEngineGuide(dir = engineGuideDir()) {
  if (dir === undefined) return null;
  const load = name => import(pathToFileURL(path.join(dir, 'tools', name)).href);
  const [guide, egret] = await Promise.all([load('egret-guide.mjs'), load('egret.mjs')]);
  return { dir, guide, egret };
}

// A partial checkout must not disable workspace tools. Keep a missing checkout distinct from a broken component.
const unavailableMessage =
  'The checkout command component is unavailable. Restore tools/egret-commands.mjs and its dependencies, then restart Wing.';
async function checkoutDefinitions() {
  let description;
  try {
    const commands = await loadEngineCommands();
    if (commands) return commands.WING_COMMAND_TOOLS;
    description =
      'Requires an Egret engine checkout. Open Wing from that checkout to use this command. 请在白鹭引擎检出目录中运行 Wing。';
  } catch {
    description = unavailableMessage + ' 引擎命令组件不可用，请恢复命令模块及其依赖后重启 Wing。';
  }
  return CHECKOUT_TOOLS.map(name => ({ name, description, inputSchema: { type: 'object', properties: {} } }));
}

export const WING_MCP_TOOLS = [
  {
    name: 'wing_list_projects',
    description:
      'Lists the Egret Engine 7 game projects of the Egret Wing workspace, each with its revision, mode and summary. 列出当前 Egret Wing 工作区中的所有白鹭 7 游戏工程及其修订号、模式与简介。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'wing_get_project',
    description:
      'Reads a game project: its metadata, the source of game.mjs, the feel parameters of tuning.json and a summary of its four layers of memory. 读取指定白鹭 7 游戏工程的元信息、game.mjs 源码、tuning.json 手感参数与四层活体记忆摘要。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId']
    }
  },
  {
    name: 'wing_write_game',
    description:
      'Writes game.mjs and, if given, tuning.json, keeping the @pinned parameters and recording a revision. Editing a built-in template makes a personal copy: use the projectId returned for later calls. 更新 game.mjs 与可选 tuning.json，保留 @pinned 参数并记录修订。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        baseVersion: {
          type: 'string',
          description: 'Use the baseVersion from wing_get_project to reject stale writes.'
        },
        summary: { type: 'string' },
        gameMjs: { type: 'string' },
        tuning: { type: 'object' }
      },
      required: ['projectId', 'gameMjs']
    }
  },
  {
    name: 'wing_patch_tuning',
    description:
      'Changes the feel parameters of tuning.json that are not pinned. Editing a built-in template makes a personal copy: use the projectId returned for later calls. 更新 tuning.json 中未锁定的手感参数。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        baseVersion: {
          type: 'string',
          description: 'Use the baseVersion from wing_get_project to reject stale writes.'
        },
        values: { type: 'object' }
      },
      required: ['projectId', 'values']
    }
  },
  {
    name: 'wing_capture_spark',
    description:
      'Puts an idea in the spark box without interrupting the task in progress. 向灵感胶囊盒写入一条随时迸发的创意点子，绝不打断正在执行的任务。',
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
      'Creates a playable Egret Engine 7 project from a one-sentence description, written by the AI Wing is connected to. The project runs on the engine Wing gives a game that has chosen none: the newest compatible release that is ready, else the engine Wing ships. When the chosen AI is not available the answer is AI_UNAVAILABLE or AI_GENERATION_FAILED; with no AI connected at all, one of the built-in games is used and project.notice says so. 按一句话描述创建白鹭引擎 7 可玩工程，由 Wing 连接的 AI 编写；新工程运行在 Wing 为未选引擎的游戏所用的引擎上：已就绪的最新兼容发布版，没有时为 Wing 自带的引擎。所选 AI 不可用时返回 AI_UNAVAILABLE 或 AI_GENERATION_FAILED；完全没有连接 AI 时套用内置玩法之一，并在 project.notice 里说明。',
    inputSchema: {
      type: 'object',
      properties: { brief: { type: 'string' } },
      required: ['brief']
    }
  },
  {
    name: 'wing_search_egret_guide',
    description:
      'Search the Egret 7 guide by query, use case alone for game sources, or combine phase with genre, query or both for up to two checks. 用 query 检索白鹭 7 指南，单用 case 查游戏源码，或用 phase 搭配 genre 或 query（可同时提供）获取至多两项检查。',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Symptom, API, error code, hint or card id. 症状、接口、错误码、提示或卡片编号。'
        },
        projectId: {
          type: 'string',
          description: 'Optional Wing workspace ID for a plain query. 普通检索可附带工作区项目编号。'
        },
        case: { type: 'string', description: 'Full game title or project id. 完整游戏名或项目编号。' },
        phase: { type: 'string', enum: GUIDE_PHASES },
        genre: { type: 'string', description: 'Recipe kind such as tower-defence. 玩法类型，如 tower-defence。' }
      },
      minProperties: 1,
      additionalProperties: false
    }
  },
  {
    name: 'wing_explain_error',
    description:
      "Explains an engine error code, such as ASSET_LEASE_RELEASED, as `egret explain` does: the runtime's sentence in English and in Chinese, then the guide's cards that name the code, or the nearest ones. 像 egret explain 一样解释引擎错误码：运行时的中英文说明，以及指名该错误码的指南卡片或最接近的卡片。",
    inputSchema: {
      type: 'object',
      properties: { code: { type: 'string', description: 'The error code, in capitals. 大写的错误码。' } },
      required: ['code']
    }
  },
  {
    name: 'wing_check_project',
    description:
      "Reads a game's own files for the mistakes agents make most with this engine, as `egret check --json` does, and returns its result object: a diagnostic for each finding with its file, line and the card that explains it, and the counts. Name a Wing projectId, or folder, the absolute path of a game folder. ok is false when an error is found, or with strict a warning. 像 egret check --json 一样检查游戏自己的文件中的常见错误，返回同一结果对象：每条发现带文件、行号和讲解卡片，以及计数。",
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        folder: { type: 'string', description: 'The absolute path of a game folder. 游戏文件夹的绝对路径。' },
        strict: { type: 'boolean', description: 'A warning fails the check too. 警告也算失败。' }
      }
    }
  },
  {
    name: 'wing_check_shader',
    description:
      "Checks a game's custom 2D shaders (`src/shaders/*.ts`) with the engine's own compiler and returns each with its parameters, what it costs and a diagnostic for every mistake: file, line, column, code and what to write instead, in English and in Chinese. With `path` and `source` it checks a draft that is not saved and gives the GLSL, WGSL and Metal texts too. Nothing is run or written. 用引擎自己的编译器检查 2D 着色器，返回参数、代价和带行列号的诊断；给出 path 和 source 就检查没保存的草稿，并给出各平台的转换结果。不运行游戏，不写文件。",
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        path: { type: 'string', description: 'One file, such as src/shaders/dissolve.ts. 只查一个文件。' },
        source: { type: 'string', description: 'The text of `path` to check instead of the saved one. 没保存的源码。' }
      },
      required: ['projectId'],
      additionalProperties: false
    }
  },
  {
    name: 'wing_preview_shader',
    description:
      'Draws one custom 2D shader of a game at fixed moments and returns a picture with the moments side by side, and numbers: how much of the picture it changes, how much moves between moments and the average color. Without `picture` it is drawn on a figure with soft edges. Look at the picture before calling an effect done. 把着色器在固定时刻画出来，返回并排的图和数值；做完效果先看这张图。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        path: { type: 'string', description: 'Such as src/shaders/dissolve.ts.' },
        source: { type: 'string', description: 'A draft that is not saved. 没保存的源码。' },
        name: { type: 'string', description: 'Which shader, when the file has several. 文件里有几个时选一个。' },
        at: {
          type: 'array',
          items: { type: 'number' },
          description: 'Seconds, rising, at most 6. Default 0, 0.5, 1.5.'
        },
        params: { type: 'object', description: 'Values of parameters. 参数值。' },
        sweep: {
          type: 'string',
          description:
            'A parameter to take from its min to its max over the moments, such as progress. 从最小扫到最大的参数。'
        },
        picture: { type: 'string', description: 'A picture of the game, such as assets/hero.png. 游戏里的一张图。' },
        textures: { type: 'object', description: 'Extra pictures by name, under assets/. 额外贴图。' },
        as: { type: 'string', enum: ['material', 'filter'] },
        backend: { type: 'string', enum: ['webgl2', 'webgpu'] }
      },
      required: ['projectId', 'path'],
      additionalProperties: false
    }
  },
  {
    name: 'wing_prepare_wechat',
    description:
      'Checks a trusted saved Wing game for WeChat Mini Games. Executes the local export with simulated host APIs and reports conversion, startup assets, level packages, a CDN plan, size limits and migration hints. Set build to true only to refresh the local IDE project. Never uploads or opens DevTools. 检查可信游戏的微信导出、资源转换、首屏与关卡分包、CDN 计划、包体风险和平台改动建议。可选生成本地工程，不上传或发布。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' }, build: { type: 'boolean' } },
      required: ['projectId'],
      additionalProperties: false
    }
  },
  {
    name: 'wing_prepare_douyin',
    description:
      'Checks a trusted saved Wing game for Douyin Mini Games without writing a build directory. Set build to true to refresh the local project. Never opens DevTools, uploads or publishes. 检查可信的已保存游戏能否导出为抖音小游戏，默认不写入构建目录。仅在 build 为 true 时生成或更新本地工程，不打开开发者工具、不上传、不发布。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' }, build: { type: 'boolean' } },
      required: ['projectId'],
      additionalProperties: false
    }
  },
  ...(await checkoutDefinitions())
];

/** The stdio entry alone opts in. Only this checkout's own adapter can add tools to that session. */
export async function loadGameServerTools() {
  const { EGS_BIN: binary, EGS_WORKSPACE: workspace, EGS_PROJECTS: projects } = process.env;
  if (!binary || !workspace) return;
  try {
    const root = ownCheckout(fileURLToPath(import.meta.url));
    if (!root || !engineCommandsFile()) return;
    const file = path.join(fs.realpathSync.native(root), 'GameServer', 'wing', 'mcp.mjs');
    if (!fs.lstatSync(file).isFile() || fs.realpathSync.native(file) !== file) return;
    const { createGameServerTools } = await import(pathToFileURL(file).href);
    return createGameServerTools({ binary, workspace, projects });
  } catch {
    // A partial installation or invalid local configuration must leave ordinary Wing tools available.
    return undefined;
  }
}

function readMcpInputs(project, projectBytes, projectKey) {
  const { dir } = project;
  const meta = projectBytes(dir, 'wing.project.json');
  const tuningBytes = projectBytes(dir, 'tuning.json');
  const code = projectBytes(dir, 'game.mjs');
  const pins = projectBytes(dir, '.wing/pins.json');
  const digest = createHash('sha256').update(projectKey(project));
  for (const data of [meta, tuningBytes, code, pins]) {
    digest.update(String(data?.length ?? -1) + ':');
    if (data) digest.update(data);
  }
  return {
    baseVersion: digest.digest('hex'),
    meta,
    code,
    tuningBytes,
    project: JSON.parse(meta),
    tuning: JSON.parse(tuningBytes),
    gameMjs: code.toString('utf8')
  };
}

export function createMcpDispatcher({
  gameServer,
  prepareWechatProject,
  prepareDouyinProject,
  workspace,
  ensureWritableTarget,
  memory,
  orchestrator,
  onProjectMutated,
  onProjectExported,
  loadEngineCommands: loadCommands = loadEngineCommands,
  loadEngineGuide: loadGuide = loadEngineGuide
}) {
  const tools = gameServer ? [...WING_MCP_TOOLS, ...gameServer.tools] : WING_MCP_TOOLS;
  /** The egret command's functions; a Wing without its checkout answers EGRET_CLI_CHECKOUT_REQUIRED. */
  async function engineCommands() {
    let commands;
    try {
      commands = await loadCommands();
    } catch {
      throw Object.assign(new Error(unavailableMessage), { code: 'EGRET_CLI_UNAVAILABLE' });
    }
    if (!commands)
      throw Object.assign(
        new Error(
          'The discovery, build, export and doctor tools run the egret command of an Egret engine checkout, and this Wing runs from none.'
        ),
        { code: 'EGRET_CLI_CHECKOUT_REQUIRED' }
      );
    return commands;
  }

  /** A result of the command as `--json` prints it: `details` only when the client asks for detail. */
  const printedResult = (commands, result, args) =>
    typeof commands.compactResult === 'function' ? commands.compactResult(result, args.detail === true) : result;

  /** The guide's and the command's functions; a Wing with neither the guide nor a checkout answers EGRET_CLI_UNAVAILABLE. */
  async function engineGuide() {
    const kit = await loadGuide();
    if (!kit)
      throw Object.assign(
        new Error(
          'The guide, explain and check tools run the egret command beside the engine guide, which this Wing carries neither in its package nor in a checkout.'
        ),
        { code: 'EGRET_CLI_UNAVAILABLE' }
      );
    return kit;
  }

  /** The folder `wing_check_project` reads: a Wing project's, or a game folder named by its absolute path. */
  function gameFolder(args) {
    const named = typeof args.projectId === 'string' && args.projectId !== '',
      folder = typeof args.folder === 'string' && args.folder !== '';
    if (named === folder) throw new Error('Name either projectId or folder, the absolute path of a game folder');
    if (named) return workspace.requireProject(args.projectId).dir;
    // The server's own folder means nothing to the client, so the folder is named in full.
    if (!path.isAbsolute(args.folder)) throw new Error('folder must be the absolute path of a game folder');
    return args.folder;
  }

  async function callTool(name, args = {}) {
    if (name === 'wing_prepare_wechat') {
      if (
        typeof args?.projectId !== 'string' ||
        !args.projectId.trim() ||
        Object.keys(args).some(key => !['projectId', 'build'].includes(key)) ||
        (args.build !== undefined && typeof args.build !== 'boolean')
      )
        throw Error('Expected projectId and optional build flag.');
      if (typeof prepareWechatProject !== 'function') throw Error('Start the Wing workbench to check a WeChat export.');
      const result = await prepareWechatProject(args.projectId, { build: args.build === true, launch: false });
      if (args.build === true && result?.ok !== false) {
        onProjectExported?.(args.projectId, { kind: 'minigame_build', target: 'wechat' });
      }
      return result;
    }
    if (name === 'wing_prepare_douyin') {
      if (
        typeof args?.projectId !== 'string' ||
        !args.projectId.trim() ||
        Object.keys(args).some(key => !['projectId', 'build'].includes(key)) ||
        (args.build !== undefined && typeof args.build !== 'boolean')
      )
        throw Error('Expected projectId and optional build flag.');
      // Forward only local preparation options. Opening DevTools is an explicit CLI action.
      const options = { build: args.build === true, launch: false };
      const prepare =
        typeof workspace?.prepareDouyinProject === 'function'
          ? (id, opts) => workspace.prepareDouyinProject(id, opts)
          : prepareDouyinProject;
      if (typeof prepare !== 'function') throw Error('Start the Wing workbench to check a Douyin export.');
      const result = await prepare(args.projectId, options);
      if (args.build === true && result?.ok !== false) {
        onProjectExported?.(args.projectId, { kind: 'minigame_build', target: 'douyin' });
      }
      return result;
    }
    if (name === 'wing_describe_commands') {
      const commands = await engineCommands();
      const { projectId, target } = args;
      if (
        typeof args !== 'object' ||
        Array.isArray(args) ||
        Object.keys(args).some(key => !['projectId', 'target'].includes(key)) ||
        (projectId !== undefined && (typeof projectId !== 'string' || !projectId.trim())) ||
        (target !== undefined && projectId === undefined)
      )
        throw Object.assign(new Error('Use an optional projectId and, with it, an optional target.'), {
          code: 'EGRET_CLI_USAGE'
        });
      const project = projectId === undefined ? undefined : workspace.requireProject(projectId).dir;
      return commands.describeCommands({ project, target });
    }
    if (name === 'wing_build_engine') {
      const commands = await engineCommands();
      return printedResult(commands, await commands.build({}), args);
    }
    if (name === 'wing_doctor') {
      const commands = await engineCommands();
      const result = await commands.doctor({
        ...(typeof args.strict === 'boolean' ? { strict: args.strict } : {}),
        preinstall: args.preinstall === true
      });
      return printedResult(commands, result, args);
    }
    if (name === 'wing_export_project') {
      const commands = await engineCommands();
      // The server's own folder means nothing to the client, so the output is named in full.
      if (typeof args.out !== 'string' || !path.isAbsolute(args.out))
        throw new Error('out must be the absolute path of a new folder');
      const { dir } = workspace.requireProject(args.projectId);
      const exported = await commands.exportProject({ target: args.target, project: dir, out: args.out });
      if (exported?.ok !== false) {
        onProjectExported?.(args.projectId, { kind: 'cli_export', target: String(args.target || '') });
      }
      return printedResult(commands, exported, args);
    }
    if (name === 'wing_search_egret_guide') {
      const request = guideRequest(args);
      const { guide } = await engineGuide();
      if (Array.isArray(request)) {
        const result = guide.run(request);
        if (result.code === 2) throw Object.assign(new Error(result.text.trim()), { code: 'EGRET_CLI_USAGE' });
        return result.text;
      }
      let project;
      if (args.projectId) {
        const { dir } = workspace.requireProject(args.projectId);
        const { projectEngineVersion } = await import('./engine-versions.mjs');
        project = guide.inspectProject(dir, projectEngineVersion(dir));
      }
      // The answer `egret guide` prints: the cards that rank best within its budget, or that no card matches.
      return guide.answer(
        guide.loadCards(),
        request,
        guide.DEFAULT_BUDGET,
        undefined,
        rest => `(${rest} more cards matched less well; ask again in other words, or with a card's id.)\n`,
        project
      ).text;
    }
    if (name === 'wing_explain_error') {
      const { guide, egret } = await engineGuide();
      const explained = await egret.explain(String(args.code ?? ''), guide.loadCards(), { card: READ_CARD });
      if (explained.code === 2) throw Object.assign(new Error(explained.text.trim()), { code: 'EGRET_CLI_USAGE' });
      return explained.text;
    }
    if (name === 'wing_check_project') {
      const folder = gameFolder(args);
      const { guide, egret } = await engineGuide();
      const checked = await egret.main(
        ['check', folder, '--json', ...(args.strict === true ? ['--strict'] : [])],
        guide.loadCards()
      );
      return JSON.parse(checked.text);
    }
    if (name === 'wing_check_shader') {
      const { checkProjectShaders, checkShaderDraft } = await import('./shader-check.mjs');
      const { dir } = workspace.requireProject(args.projectId);
      let shaders;
      if (args.path === undefined) shaders = await checkProjectShaders(dir);
      else {
        // What the stage swaps in is of no use to a client.
        const { stage, shape, items, ...one } = await checkShaderDraft(dir, args);
        shaders = [one, ...(items ?? []).slice(1).map(({ stage, shape, ...other }) => other)];
      }
      return { ok: shaders.every(one => one.problems.every(found => found.severity !== 'error')), shaders };
    }
    if (name === 'wing_preview_shader') {
      const { previewShader } = await import('./shader-preview.mjs');
      const { projectId, ...asked } = args;
      return await previewShader(workspace.requireProject(projectId).dir, asked);
    }
    if (name === 'wing_list_projects') {
      return { projects: workspace.listCatalog().allProjects };
    }
    if (['wing_get_project', 'wing_write_game', 'wing_patch_tuning'].includes(name)) {
      // Engine discovery must also work in a standalone server without a workspace or editor.
      const { projectKey, editorProject } = await import('./retro-sources.mjs');
      const { commitProjectSync, projectBytes, projectJson, readProject } = await import('./project/commit.mjs');
      const mcpInputs = project => readMcpInputs(project, projectBytes, projectKey);
      const source = workspace.requireProject(args.projectId);
      const sourceKey = projectKey(source);
      if (name === 'wing_get_project') {
        return readProject(source.dir, () => {
          editorProject(workspace, source.id, sourceKey);
          const { project, tuning, gameMjs, baseVersion } = mcpInputs(source);
          return { project, tuning, gameMjs, baseVersion, memoryBrief: memory.buildAgentMemoryBrief(source.id) };
        });
      }
      const initial = readProject(source.dir, () => mcpInputs(source));
      const writing = name === 'wing_write_game';
      if (writing && typeof args.gameMjs !== 'string') throw new Error('gameMjs must be a string');
      if (args.baseVersion !== undefined && args.baseVersion !== initial.baseVersion)
        throw new Error('PROJECT_CONFLICT: read the project again');
      const target = await ensureWritableTarget(args.projectId);
      const { id: projectId, dir, autoForked } = target;
      const key = projectKey(target);
      const base = autoForked ? readProject(dir, () => mcpInputs(target)) : initial;
      const patch = writing
        ? (args.tuning ?? base.tuning)
        : {
            ...base.tuning,
            parameters: (base.tuning.parameters || []).map(p =>
              Object.hasOwn(args.values || {}, p.key) ? { ...p, value: args.values[p.key] } : p
            )
          };
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(projectId, patch);
      const changes = { 'tuning.json': { before: base.tuningBytes, after: projectJson(tuningDoc) } };
      let revision;
      if (writing) {
        revision = memory.nextRevision(projectId, base.project.revision);
        const next = { ...base.project, revision, updatedAt: new Date().toISOString() };
        const { before, after } = memory.planRevisionSnapshot(projectId, {
          revision,
          summary: args.summary || 'MCP 写入修订 r' + revision,
          code: args.gameMjs,
          tuning: tuningDoc,
          project: next
        });
        changes['game.mjs'] = { before: base.code, after: args.gameMjs };
        changes['.wing/revisions.json'] = { before, after };
        changes['wing.project.json'] = { before: base.meta, after: projectJson(next) };
      }
      const receipt = commitProjectSync(dir, {
        kind: writing ? 'code' : 'tuning',
        changes,
        verify: () => {
          const original = editorProject(workspace, source.id, sourceKey);
          const current = editorProject(workspace, projectId, key);
          if (
            mcpInputs(current).baseVersion !== base.baseVersion ||
            (autoForked && mcpInputs(original).baseVersion !== initial.baseVersion)
          )
            throw new Error('PROJECT_CONFLICT: read the project again');
        }
      });
      if (writing) onProjectMutated?.(projectId, 'code-updated');
      else onProjectMutated?.(projectId, 'tuning-updated', tuningDoc);
      return {
        ok: true,
        projectId,
        autoForked,
        protectedKeys,
        seq: receipt.seq,
        ...(writing ? { revision } : { tuning: tuningDoc })
      };
    }
    if (name === 'wing_capture_spark') {
      const target = args.projectId ? await ensureWritableTarget(args.projectId) : null;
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
          return { jsonrpc: '2.0', id, result: { tools } };
        }
        if (method === 'tools/call') {
          const online = gameServer?.tools.some(tool => tool.name === params?.name);
          const data = online
            ? await gameServer.call(params.name, params.arguments)
            : await callTool(params?.name, params?.arguments || {});
          // A result object of the egret command that did not succeed is a tool error the client should read.
          let picture;
          if (Buffer.isBuffer(data?.picture)) {
            picture = { type: 'image', data: data.picture.toString('base64'), mimeType: 'image/png' };
            delete data.picture;
          }
          const failed = (online || RESULT_TOOLS.has(params?.name)) && data?.ok === false;
          return {
            jsonrpc: '2.0',
            id,
            result: {
              // The guide's cards and an explanation are text, given as the command prints them.
              content: [
                { type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) },
                ...(picture ? [picture] : [])
              ],
              ...(online ? { structuredContent: data } : {}),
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
