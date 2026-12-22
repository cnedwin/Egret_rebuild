// SPDX-License-Identifier: Apache-2.0
/**
 * What Wing found to make games with, as the creator reads it the first time and in AI Center: the AI that writes and
 * changes games, the main model kept as a stand-by, and the services that draw pictures, make 3D models, voice lines and
 * compose music. Each row says what is used and, for what is missing, what the creator's games do without it. It is
 * read from AI Center's settings and the agents found on this machine; nothing is asked of a service.
 */

import { MODEL_CLIS } from './model-cli.mjs';

const LOCAL_NAMES = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  qwen: 'Qwen Code',
  opencode: 'OpenCode',
  workbuddy: 'CodeBuddy'
};

/** A writer's name as the creator knows it: the local agent's own, or the main model's. */
function writerLabel(writer) {
  if (writer?.kind === 'local-cli') return LOCAL_NAMES[writer.id] || String(writer.name || writer.id);
  return String(writer?.name || '');
}

/**
 * The rows, in the order the creator reads them: `{ id, label, state, value, effect, tab }`. `state` is `ok` (in use),
 * `warn` (set but failing or not tested), `optional` (missing, with a working way around it) or `missing` (missing, and
 * the games are poorer for it). `tab` is the tab of AI Center where it is set.
 */
export function servicesOverview(status = {}, byok = null) {
  const writers = Array.isArray(status.gameWriters) ? status.gameWriters : [];
  const local = writers.filter(writer => writer.kind === 'local-cli');
  const main = status.mainModel || {};
  const studioOn = status.studio?.on !== false;
  const rows = [];

  rows.push(
    writers.length
      ? {
          id: 'writer',
          label: '写游戏与改游戏',
          state: 'ok',
          value: writers.map(writerLabel).filter(Boolean).join('、'),
          effect:
            local.some(writer => writer.id === 'codex' || writer.id === 'claude') && studioOn
              ? '在自己的文件夹里分步搭建游戏，Wing 检查代码、试玩并请独立评审'
              : '按你的描述写出游戏',
          tab: 'local-cli'
        }
      : {
          id: 'writer',
          label: '写游戏与改游戏',
          state: 'missing',
          value: '没有找到',
          effect: '只能套用六种内置玩法，做出来的不是你描述的游戏。安装 Codex 或 Claude Code，或填一个模型的 API 密钥',
          tab: 'local-cli'
        }
  );

  if (main.configured) {
    const failing = main.checked && !main.checked.ok;
    rows.push({
      id: 'main',
      label: '主模型（备用）',
      state: failing || !main.checked ? 'warn' : 'ok',
      value: String(main.name || ''),
      effect: failing
        ? `上次测试没有通过：${main.checked.message || '没有回应'}`
        : main.checked
          ? '本机 AI 不可用时接手写游戏；重新生成图片、模型和音效时编写它们'
          : '还没有测试过，测一下能不能用',
      tab: 'single-primary'
    });
  } else if (!main.offline) {
    rows.push({
      id: 'main',
      label: '主模型（备用）',
      state: local.length ? 'optional' : 'missing',
      value: '没有设置',
      effect: local.length
        ? '本机 AI 失败时没有备用；单独重新生成图片、模型和音效时用内置生成器（简单矢量图、几何体、合成音）'
        : '没有 AI 能写游戏；设置一个即可开始',
      tab: 'single-primary'
    });
  }

  const drawsItself = local.some(writer => writer.id === 'codex');
  const images = byok?.imageProviderAvailable?.() ?? false;
  rows.push({
    id: 'images',
    label: '图片',
    state: images ? 'ok' : 'optional',
    value: images
      ? providerName(status, status.preferredImageProvider, ['openai', 'gemini', 'fal', 'doubao', 'qwen'])
      : '没有生图服务',
    effect: images
      ? '画角色、道具和界面图片'
      : drawsItself
        ? 'Codex 写游戏时用自带的图片工具画图；单独重画某张图时用矢量图形'
        : '角色和道具用矢量图形，画面会比较简单',
    tab: 'specialist-matrix'
  });

  rows.push(modelsRow(status));

  const voice = byok?.voiceProvider?.() ?? null;
  rows.push({
    id: 'voice',
    label: '配音',
    state: voice ? 'ok' : 'missing',
    value: voice ? providerName(status, voice, [voice]) : '没有配音服务',
    effect: voice ? '游戏做好后给角色台词配音' : '角色台词只显示文字，不配音',
    tab: 'specialist-matrix'
  });

  const music = byok?.musicProviderAvailable?.() ?? false;
  rows.push({
    id: 'music',
    label: '音乐与音效',
    state: music ? 'ok' : 'optional',
    value: music ? providerName(status, status.preferredAudioProvider, ['elevenlabs', 'minimax']) : '内置合成器',
    effect: music ? '为游戏作曲并生成音效' : '音乐和音效由内置合成器生成',
    tab: 'specialist-matrix'
  });

  return rows;
}

/**
 * The row of a 3D game's models, by the way AI Center picked: a cloud service or a service's command-line tool, which
 * the creator asks a slot at a time in the art panel; a cloud service they let make the models unasked once a game is
 * built; or the agent's own models in code, which are also what a game keeps while nothing else makes its models.
 */
function modelsRow(status) {
  const row = { id: 'models', label: '3D 模型', tab: 'specialist-matrix' };
  const service = status.modelService || null;
  if (service) {
    return {
      ...row,
      state: 'ok',
      value: String(service.name || service.id),
      effect: status.autoFill3dModels
        ? '已打开自动生成：3D 游戏做好或改完后，按 AI 写的描述自动生成人物和建筑的模型，用你在该服务的点数'
        : '在美术面板逐个点「生成 3D 模型」时，按 AI 写的描述生成模型，用你在该服务的点数，不会自动扣点'
    };
  }
  const route = String(status.preferred3dProvider || 'auto');
  const cli = Object.hasOwn(MODEL_CLIS, route) ? MODEL_CLIS[route] : null;
  if (cli) {
    return status.modelClis?.[route]
      ? {
          ...row,
          state: 'ok',
          value: cli.name,
          effect: '在美术面板逐个点「生成 3D 模型」时，用你在终端登录的账户点数照游戏里的模型做精模，不会自动扣点'
        }
      : {
          ...row,
          state: 'warn',
          value: `${cli.name}（未安装）`,
          effect: `在终端运行 ${cli.install}，再运行 ${cli.signIn}；在那之前，3D 游戏用 AI 在代码里搭的模型`
        };
  }
  if (route === 'agent') {
    return {
      ...row,
      state: 'ok',
      value: 'AI 在代码里建模',
      effect: 'AI 用 Wing 建模工具制作角色与建筑，可使用截面曲线、材质和贴图，可在导播台精修，不消耗外部建模服务点数'
    };
  }
  return {
    ...row,
    state: 'missing',
    value: '没有 3D 服务',
    effect: '3D 游戏可直接用代码制作曲面和其他几何体。可在美术面板用主模型制作静态 GLB，或选外部服务'
  };
}

/** The name of the service AI Center uses for a task: the one picked, or the first with a key among `ids`. */
function providerName(status, picked, ids) {
  const providers = status.providers || {};
  const catalog = Array.isArray(status.catalog) ? status.catalog : [];
  const configured = id => Boolean(providers[id]?.configured || providers[id]?.hasKey);
  const id = picked && picked !== 'auto' && ids.includes(picked) ? picked : ids.find(configured) || ids[0];
  return catalog.find(entry => entry.id === id)?.name || id;
}

/** Whether the creator needs to act before Wing can make the game they describe: no AI writes games. */
export function writerMissing(rows) {
  return rows.some(row => row.id === 'writer' && row.state === 'missing');
}
