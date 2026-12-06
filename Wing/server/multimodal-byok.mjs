// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing BYOK Cloud Multimodal Hub (Expanded Multi-Provider & Full Model Switching Edition)
 *
 * Supported Ecosystems:
 *  - Code & Multimodal Vision Brains (6):
 *      Google Gemini · Anthropic Claude · OpenAI · DeepSeek · Alibaba Bailian Qwen · ByteDance Volcano Engine Doubao
 *  - 2D Game Sprites & Concept Art (5):
 *      Google Gemini (Nano Banana / Imagen) · OpenAI (gpt-image-1 / DALL·E 3) · FAL.ai (Flux / Recraft V3)
 *      · Alibaba Tongyi Wanxiang (Wanx 2.1) · ByteDance Jimeng (Seedream 3.0)
 *  - 3D Mesh / GLB Modeling (4):
 *      Tripo 3D · Tencent Hunyuan 3D · Meshy AI · Hyper3D Rodin
 *  - Game SFX, Voice & BGM Music (2 + Studio WAV Synth):
 *      ElevenLabs (Sound Effects v2 / Multilingual TTS) · MiniMax (Speech-02 / Music-01)
 *
 * Keys are stored strictly locally in ~/.egret-wing/providers.local.json and masked in UI responses.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getUserWingHome } from './memory-engine.mjs';

export const PROVIDER_CATALOG = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    icon: '✨',
    subtitle: '文本架构 · 多模态视觉/短视频理解 · Nano Banana / Imagen 生图',
    categories: ['brain', 'image'],
    envVar: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    textModels: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro（旗舰代码架构与长上下文）' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash（极速多模态 + 视频节拍理解）' },
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview（新一代前沿推理旗舰）' },
      { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview（新一代高吞吐多模态）' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite（高频轻量微调）' }
    ],
    imageModels: [
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image（Nano Banana 极速角色生图）' },
      { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image（高精度原画与UI贴图）' },
      { id: 'imagen-3.0-generate-002', label: 'Imagen 3（商业级高清插画设定）' }
    ]
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    icon: '🧠',
    subtitle: '精妙玩法代码重构 · 复杂状态机架构 · 视觉草图理解',
    categories: ['brain'],
    envVar: 'ANTHROPIC_API_KEY',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    textModels: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4（主力高速精良代码）' },
      { id: 'claude-opus-4-20250514', label: 'Claude Opus 4（深度游戏系统架构）' },
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5（进阶多文件协同编码）' },
      { id: 'claude-opus-4-6', label: 'Claude Opus 4.6（旗舰大师级创意实现）' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5（秒级实时手感微调）' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI',
    icon: '🎨',
    subtitle: 'GPT-5 / GPT-4.1 / o3 推理大脑 · gpt-image-1 原生透明通道精灵',
    categories: ['brain', 'image'],
    envVar: 'OPENAI_API_KEY',
    defaultBaseUrl: 'https://api.openai.com/v1',
    textModels: [
      { id: 'gpt-4.1', label: 'GPT-4.1（长窗口高指令遵从代码主力）' },
      { id: 'gpt-5', label: 'GPT-5（新一代全能多模态旗舰）' },
      { id: 'gpt-5-mini', label: 'GPT-5 mini（高性价比快速迭代）' },
      { id: 'o3', label: 'o3（深度物理碰撞与算法逻辑推理）' },
      { id: 'o4-mini', label: 'o4-mini（极速数学与数值平衡推演）' },
      { id: 'gpt-4o', label: 'GPT-4o（经典多模态视觉理解）' }
    ],
    imageModels: [
      { id: 'gpt-image-1', label: 'gpt-image-1（原生透明背景 PNG 游戏精灵首选）' },
      { id: 'dall-e-3', label: 'DALL·E 3（高细节概念氛围原画）' }
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    icon: '🐋',
    subtitle: '国产高性价比代码生成与 R1 深度推理引擎',
    categories: ['brain'],
    envVar: 'DEEPSEEK_API_KEY',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    textModels: [
      { id: 'deepseek-chat', label: 'DeepSeek-V3 (deepseek-chat · 极速代码生成主力)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek-R1 (deepseek-reasoner · 深度思维链架构)' }
    ]
  },
  {
    id: 'qwen',
    name: '阿里百炼 · 通义千问 & 万相',
    icon: '☁️',
    subtitle: '单 Key 贯通 Qwen3-Coder 代码大脑、Qwen-VL 视觉与通义万相 2D 原画',
    categories: ['brain', 'image'],
    envVar: 'DASHSCOPE_API_KEY',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultImageBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    textModels: [
      { id: 'qwen3-coder-plus', label: 'Qwen3-Coder-Plus（通义千问 3 代码旗舰专精）' },
      { id: 'qwen-max-latest', label: 'Qwen-Max（综合逻辑旗舰）' },
      { id: 'qwen-plus-latest', label: 'Qwen-Plus（均衡低延迟主力）' },
      { id: 'qwen-vl-max-latest', label: 'Qwen-VL-Max（多模态参考图视觉理解）' },
      { id: 'qwq-plus', label: 'QwQ-Plus（强化思维链推理）' }
    ],
    imageModels: [
      { id: 'wanx2.1-t2i-turbo', label: '通义万相 2.1 Turbo（极速国风/卡通游戏原画）' },
      { id: 'wanx2.1-t2i-plus', label: '通义万相 2.1 Plus（高精细角色与场景设定）' },
      { id: 'flux-merged', label: '百炼 Flux-Merged（高审美光影造型）' }
    ]
  },
  {
    id: 'doubao',
    name: '字节火山方舟 · 豆包 & 即梦',
    icon: '🌋',
    subtitle: '单 Key 贯通豆包 Seed 1.6 多模态大脑与即梦同源 Seedream 3.0 生图（支持 ep- 接入点）',
    categories: ['brain', 'image'],
    envVar: 'ARK_API_KEY',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    textModels: [
      { id: 'doubao-seed-1-6-250615', label: '豆包 Seed 1.6（原生多模态全能主力）' },
      { id: 'doubao-seed-1-6-thinking-250615', label: '豆包 Seed 1.6 Thinking（复杂玩法深度思考）' },
      { id: 'doubao-seed-1-6-flash-250615', label: '豆包 Seed 1.6 Flash（毫秒级极速响应）' },
      { id: 'doubao-1-5-pro-32k-250115', label: '豆包 1.5 Pro 32k（稳定代码迭代）' },
      { id: 'doubao-1-5-vision-pro-32k-250115', label: '豆包 1.5 Vision Pro（视觉草图解析）' }
    ],
    imageModels: [
      { id: 'doubao-seedream-3-0-t2i-250415', label: '即梦 Seedream 3.0 文生图（中英双语海报级角色原画）' },
      { id: 'doubao-seededit-3-0-i2i-250628', label: '即梦 SeedEdit 3.0（角色换装与风格变体）' }
    ]
  },
  {
    id: 'fal',
    name: 'FAL.ai · Flux & Recraft 精灵工坊',
    icon: '🖌️',
    subtitle: '全球热门独立游戏美术源：Recraft V3 矢量图标贴图 & Flux 1.1 Pro',
    categories: ['image'],
    envVar: 'FAL_KEY',
    defaultBaseUrl: 'https://fal.run',
    imageModels: [
      { id: 'fal-ai/recraft-v3', label: 'Recraft V3（游戏 UI 徽章、矢量道具与干净轮廓首选）' },
      { id: 'fal-ai/flux-pro/v1.1', label: 'Flux 1.1 Pro（次世代商业概念原画）' },
      { id: 'fal-ai/flux/dev', label: 'Flux.1 Dev（高细节风格化角色立绘）' },
      { id: 'fal-ai/flux/schnell', label: 'Flux.1 Schnell（1 秒极速草图预览）' }
    ]
  },
  {
    id: 'tripo',
    name: 'Tripo 3D',
    icon: '🧊',
    subtitle: '文/图一键生成游戏可用 GLB 三维网格（支持本机 tripo CLI 自动协同）',
    categories: ['model3d'],
    envVar: 'TRIPO_API_KEY',
    defaultBaseUrl: 'https://openapi.tripo3d.ai/v3',
    model3dList: [
      { id: 'v3.1-20260211', label: 'Tripo v3.1（推荐：PBR 材质，可绑骨骼配动作）' },
      { id: 'v3.0-20250812', label: 'Tripo v3.0（稳定版）' }
    ]
  },
  {
    id: 'hunyuan3d',
    name: '腾讯混元 3D (Hunyuan 3D)',
    icon: '🐉',
    subtitle: '国产旗舰 3D 生成：国风建筑、Q 版角色与 PBR 道具 GLB',
    categories: ['model3d'],
    envVar: 'HUNYUAN_API_KEY',
    defaultBaseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    model3dList: [
      { id: 'hunyuan-3d-2.5', label: '混元 3D 2.5（高精法线与 PBR 贴图旗舰）' },
      { id: 'hunyuan-3d-2.0-turbo', label: '混元 3D 2.0 Turbo（极速三维资产成型）' },
      { id: 'hunyuan-3d-2.0-mini', label: '混元 3D 2.0 Mini（H5/小游戏轻量低面数专享）' }
    ]
  },
  {
    id: 'meshy',
    name: 'Meshy AI',
    icon: '🗿',
    subtitle: '海外主流游戏 3D 资产管线：风格化角色、武器道具与自动减面',
    categories: ['model3d'],
    envVar: 'MESHY_API_KEY',
    defaultBaseUrl: 'https://api.meshy.ai/openapi/v2',
    model3dList: [
      { id: 'latest', label: 'Meshy 最新模型（推荐，可绑骨骼配动作）' },
      { id: 'meshy-7.5', label: 'Meshy-7.5' },
      { id: 'meshy-6-lite', label: 'Meshy-6 Lite（更快、更省）' }
    ]
  },
  {
    id: 'rodin',
    name: 'Hyper3D Rodin',
    icon: '🏛️',
    subtitle: 'Deemos 出品高精几何 3D 生成器：干净布线与次世代主角模型',
    categories: ['model3d'],
    envVar: 'RODIN_API_KEY',
    defaultBaseUrl: 'https://hyperhuman.deemos.com/api/v2',
    model3dList: [
      { id: 'Gen-2', label: 'Rodin Gen-2（高精几何结构与次世代 PBR）' },
      { id: 'Gen-1.5-Sketch', label: 'Rodin Sketch（极速三维体块原型）' }
    ]
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs 音效与配音',
    icon: '🔊',
    subtitle: '一句话直接生成游戏打击/魔法/机关 SFX 音效与多语种 NPC 配音',
    categories: ['audio'],
    envVar: 'ELEVENLABS_API_KEY',
    defaultBaseUrl: 'https://api.elevenlabs.io/v1',
    audioModels: [
      { id: 'eleven_text_to_sound_v2', label: 'Sound Effects v2（游戏打击/技能/环境 SFX 音效生成）' },
      { id: 'eleven_multilingual_v2', label: 'Multilingual v2（高情感张力中文/多语种角色配音）' },
      { id: 'eleven_flash_v2_5', label: 'Flash v2.5（超低延迟实时语音旁白）' }
    ]
  },
  {
    id: 'minimax',
    name: 'MiniMax 海螺语音与配乐',
    icon: '🎵',
    subtitle: '国产超拟真角色语音合成 Speech-02 与游戏关卡 BGM 配乐生成 Music-01',
    categories: ['audio'],
    envVar: 'MINIMAX_API_KEY',
    defaultBaseUrl: 'https://api.minimax.chat/v1',
    audioModels: [
      { id: 'speech-02-hd', label: 'Speech-02 HD（高表现力国语角色台词配音）' },
      { id: 'speech-02-turbo', label: 'Speech-02 Turbo（极速剧情语音）' },
      { id: 'music-01', label: 'Music-01（纯音乐/氛围关卡 BGM 配乐生成）' }
    ]
  }
];

const CATALOG_MAP = new Map(PROVIDER_CATALOG.map(item => [item.id, item]));

export const LOCAL_CLI_CATALOG = [
  {
    id: 'claude',
    name: 'Claude Code CLI',
    icon: '🧠',
    bins: ['claude'],
    npmPackage: '@anthropic-ai/claude-code',
    loginCmd: 'claude',
    hint: 'Anthropic 官方终端 Agent · 支持深度长代码架构与多模态推理'
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    icon: '💻',
    bins: ['codex'],
    npmPackage: '@openai/codex',
    loginCmd: 'codex',
    hint: 'OpenAI 官方编程 Agent · 代码精准度与速度极佳'
  },
  {
    id: 'gemini',
    name: 'Google Gemini CLI',
    icon: '✨',
    bins: ['gemini'],
    npmPackage: '@google/gemini-cli',
    loginCmd: 'gemini',
    hint: 'Google 官方终端 Agent · 支持免费额度登录与超大上下文'
  },
  {
    id: 'qwen',
    name: 'Qwen Code CLI',
    icon: '☁️',
    bins: ['qwen'],
    npmPackage: '@qwen-code/qwen-code',
    loginCmd: 'qwen',
    hint: '阿里通义千问官方编程 CLI · 国内网络直连友好'
  },
  {
    id: 'opencode',
    name: 'OpenCode CLI',
    icon: '🛠️',
    bins: ['opencode'],
    npmPackage: 'opencode-ai',
    loginCmd: 'opencode',
    hint: '开源多模型终端 Agent · 可挂载任意本地或云端模型'
  },
  {
    id: 'workbuddy',
    name: 'CodeBuddy / WorkBuddy',
    icon: '🤝',
    bins: ['workbuddy', 'codebuddy'],
    npmPackage: '@tencent-ai/codebuddy-code',
    loginCmd: 'codebuddy',
    hint: '腾讯编程智能体 CLI · 国内低延迟开发协同'
  },
  {
    id: 'custom',
    name: '自定义本地 CLI',
    icon: '📂',
    bins: [],
    npmPackage: '',
    loginCmd: '',
    hint: '手动指定本机任意其他可执行 Agent 路径'
  }
];

function buildDefaultProvidersState() {
  const out = {
    byokMode: 'single-primary', // 'single-primary' (1 Key Omni Mode) | 'specialist-matrix' (13-Provider Matrix)
    preferredBrain: 'auto', // 'auto' | 'local-cli' | 'gemini' | 'claude' | 'openai' | 'deepseek' | 'qwen' | 'doubao' | 'builtin-synth'
    preferredCli: 'auto', // 'auto' | 'claude' | 'codex' | 'gemini' | 'qwen' | 'opencode' | 'workbuddy' | 'custom'
    customCliPaths: {}, // { [cliId]: 'D:\\path\\to\\codex.cmd' }
    preferredImageProvider: 'auto', // 'auto' | 'openai' | 'gemini' | 'fal' | 'qwen' | 'doubao' | 'primary-brain' | 'procedural-hd'
    preferred3dProvider: 'auto', // 'auto' | 'tripo' | 'hunyuan3d' | 'meshy' | 'rodin' | 'primary-brain'
    preferredAudioProvider: 'auto' // 'auto' | 'elevenlabs' | 'minimax' | 'primary-brain' | 'procedural-wav'
  };
  for (const spec of PROVIDER_CATALOG) {
    out[spec.id] = {
      apiKey: '',
      baseUrl: spec.defaultBaseUrl,
      ...(spec.defaultImageBaseUrl ? { imageBaseUrl: spec.defaultImageBaseUrl } : {}),
      ...(spec.textModels ? { textModel: spec.textModels[0].id } : {}),
      ...(spec.imageModels ? { imageModel: spec.imageModels[0].id } : {}),
      ...(spec.model3dList ? { model3d: spec.model3dList[0].id } : {}),
      ...(spec.audioModels ? { audioModel: spec.audioModels[0].id } : {})
    };
  }
  return out;
}

const DEFAULT_PROVIDERS = buildDefaultProvidersState();

/**
 * Addresses and models a service no longer takes, by provider, and what Wing uses in their place, so that settings
 * saved by an earlier Wing keep working. Tripo moved to its v3 API at another address, where `v2.5-20250123` was
 * retired on 1 December 2026 and only v3 tasks can be rigged; Meshy's documented models no longer list Meshy-5 or 4.
 */
const RETIRED_SETTINGS = {
  tripo: {
    baseUrl: { 'https://api.tripo3d.ai/v2/openapi': 'https://openapi.tripo3d.ai/v3' },
    model3d: {
      'v2.5-20250123': 'v3.1-20260211',
      'Turbo-v1.0-20250506': 'v3.1-20260211',
      'v2.0-20240919': 'v3.1-20260211'
    }
  },
  meshy: { model3d: { 'meshy-5': 'latest', 'meshy-4': 'latest' } }
};

/**
 * The moves Wing asks a rigged figure for, as `wing.act` names them: idle, walk, attack, hit and die. Tripo takes five
 * presets in one task (`slash` for the attack, `hurt` and `fall`); Meshy takes moves of its library by number: 0 Idle,
 * 30 Casual_Walk, 4 Attack, 178 Hit_Reaction and 8 Dead, which name the clips of the file it makes. Read in Tripo's
 * and Meshy's API documentation on 6 December 2026.
 */
const TRIPO_BIPED_MOVES = ['preset:idle', 'preset:walk', 'preset:slash', 'preset:hurt', 'preset:fall'];
const MESHY_MOVES = [0, 30, 4, 178, 8];
/** Tripo's one move for a rig of another body: its walk. */
const TRIPO_WALKS = {
  quadruped: 'preset:quadruped:walk',
  hexapod: 'preset:hexapod:walk',
  octopod: 'preset:octopod:walk',
  serpentine: 'preset:serpentine:march',
  aquatic: 'preset:aquatic:march'
};

/** The names of the animation clips a GLB file holds, read from its JSON chunk; none for what is not a GLB. */
export function glbClipNames(bytes) {
  try {
    if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'glTF') return [];
    const length = bytes.readUInt32LE(12);
    if (bytes.toString('latin1', 16, 20) !== 'JSON' || 20 + length > bytes.length) return [];
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    return (Array.isArray(json.animations) ? json.animations : []).map((clip, index) =>
      String(clip?.name || `clip ${index + 1}`)
    );
  } catch {
    return [];
  }
}

/** A provider's saved settings with what its service retired put in its place. */
export function withoutRetiredSettings(providerId, entry) {
  const retired = RETIRED_SETTINGS[providerId];
  if (!retired || !entry) return entry;
  const out = { ...entry };
  for (const [key, replaced] of Object.entries(retired)) {
    const value = typeof out[key] === 'string' ? out[key].trim().replace(/\/+$/, '') : out[key];
    if (Object.prototype.hasOwnProperty.call(replaced, value)) out[key] = replaced[value];
  }
  return out;
}

function maskSecret(s) {
  if (!s || typeof s !== 'string' || s.length < 8) return s ? '••••' : '';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

/** The folders directly inside a folder, or none when it cannot be read. */
function subfolders(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(dir, entry.name));
  } catch {
    // A folder that is missing or unreadable holds no agent.
    return [];
  }
}

/**
 * The agent a desktop app installed outside PATH, newest build first. On Windows the Codex app keeps its command line
 * at %LOCALAPPDATA%/OpenAI/Codex/bin/<build>/codex.exe, and the Claude app keeps Claude Code at
 * %LOCALAPPDATA%/Claude-Data/<profile>/claude-code/<version>/<build>/claude.exe.
 */
export function findAppBundledCli(name, localAppData = process.env.LOCALAPPDATA) {
  if (process.platform !== 'win32' || !localAppData) return null;
  const candidates = [];
  if (name === 'codex') {
    for (const build of subfolders(path.join(localAppData, 'OpenAI', 'Codex', 'bin'))) {
      candidates.push(path.join(build, 'codex.exe'));
    }
  } else if (name === 'claude') {
    for (const profile of subfolders(path.join(localAppData, 'Claude-Data'))) {
      for (const version of subfolders(path.join(profile, 'claude-code'))) {
        for (const build of subfolders(version)) candidates.push(path.join(build, 'claude.exe'));
      }
    }
  }
  const found = candidates
    .filter(file => fs.existsSync(file))
    .map(file => ({ file, time: fs.statSync(file).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  return found[0]?.file ?? null;
}

function detectCliBinary(names) {
  if (!Array.isArray(names) || names.length === 0) return null;
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const extraDirs = [
    path.dirname(process.execPath),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
    process.env.APPDATA ? path.join(process.env.APPDATA, 'pnpm') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'pnpm') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '',
    home ? path.join(home, '.local', 'bin') : '',
    home ? path.join(home, '.claude', 'local') : '',
    home ? path.join(home, '.volta', 'bin') : '',
    home ? path.join(home, 'scoop', 'shims') : '',
    home ? path.join(home, '.bun', 'bin') : '',
    home ? path.join(home, '.cargo', 'bin') : ''
  ].filter(Boolean);

  const pathDirs = [...(process.env.PATH || '').split(path.delimiter), ...extraDirs];
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.ps1', ''] : [''];

  for (const name of names) {
    for (const dir of pathDirs) {
      for (const ext of exts) {
        const candidate = path.join(dir, name + ext);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  for (const name of names) {
    const bundled = findAppBundledCli(name);
    if (bundled) return bundled;
  }
  return null;
}

function getEnvApiKey(spec) {
  if (!spec?.envVar) return '';
  if (spec.id === 'doubao') {
    return process.env.ARK_API_KEY || process.env.VOLCENGINE_API_KEY || '';
  }
  return process.env[spec.envVar] || '';
}

function isReasoningNoTempModel(modelId = '') {
  return /^(o1|o3|o4|gpt-5|deepseek-reasoner|qwq)/i.test(String(modelId).trim());
}

export class MultimodalByokHub {
  constructor() {
    this.configPath = path.join(getUserWingHome(), 'providers.local.json');
  }

  loadRawConfig() {
    try {
      const saved = fs.existsSync(this.configPath) ? JSON.parse(fs.readFileSync(this.configPath, 'utf8')) : {};
      const merged = {
        byokMode: saved.byokMode || DEFAULT_PROVIDERS.byokMode,
        preferredBrain: saved.preferredBrain || DEFAULT_PROVIDERS.preferredBrain,
        preferredCli: saved.preferredCli || DEFAULT_PROVIDERS.preferredCli,
        customCliPaths:
          saved.customCliPaths && typeof saved.customCliPaths === 'object' ? { ...saved.customCliPaths } : {},
        preferredImageProvider: saved.preferredImageProvider || DEFAULT_PROVIDERS.preferredImageProvider,
        preferred3dProvider: saved.preferred3dProvider || DEFAULT_PROVIDERS.preferred3dProvider,
        preferredAudioProvider: saved.preferredAudioProvider || DEFAULT_PROVIDERS.preferredAudioProvider,
        // Codex and Claude Code write a new game in a folder of their own unless this is false, and Wing playtests it
        // this many times (0 to 4) before showing it, letting it play itself this many seconds (0 to 60) each time.
        studio: saved.studio !== false,
        ...(Number.isInteger(saved.studioReviewRounds) ? { studioReviewRounds: saved.studioReviewRounds } : {}),
        ...(Number.isInteger(saved.studioAutoplaySeconds) ? { studioAutoplaySeconds: saved.studioAutoplaySeconds } : {})
      };

      for (const spec of PROVIDER_CATALOG) {
        const savedEntry = saved[spec.id] || saved.providers?.[spec.id] || {};
        const defEntry = DEFAULT_PROVIDERS[spec.id];
        merged[spec.id] = withoutRetiredSettings(spec.id, {
          ...defEntry,
          ...savedEntry,
          baseUrl: String(savedEntry.baseUrl || defEntry.baseUrl).trim(),
          apiKey: savedEntry.apiKey || getEnvApiKey(spec) || ''
        });
      }
      return merged;
    } catch {
      return structuredClone(DEFAULT_PROVIDERS);
    }
  }

  /** The local agents Wing runs, in order: the one chosen in AI Center, or with `auto` every installed one. */
  resolveLocalClis(rawOverride = null) {
    const raw = rawOverride || this.loadRawConfig();
    const customMap = raw.customCliPaths || {};
    const resolveItem = item => {
      const customPath = String(customMap[item.id] || '').trim();
      const autoPath = detectCliBinary(item.bins);
      const binaryPath = customPath || autoPath || null;
      return {
        ...item,
        customPath,
        detectedPath: autoPath,
        binaryPath,
        available: Boolean(
          binaryPath && (customPath ? fs.existsSync(customPath) || !path.isAbsolute(customPath) : true)
        )
      };
    };

    const items = LOCAL_CLI_CATALOG.map(resolveItem);
    const pref = raw.preferredCli || 'auto';
    if (pref !== 'auto') {
      const target = items.find(i => i.id === pref);
      return target && target.available ? [target] : [];
    }
    return items.filter(i => i.available);
  }

  async pingLocalCli({ cliId, customPath = '' }) {
    const raw = this.loadRawConfig();
    const item = LOCAL_CLI_CATALOG.find(c => c.id === cliId) || LOCAL_CLI_CATALOG[0];
    const bin = String(customPath || raw.customCliPaths?.[item.id] || detectCliBinary(item.bins) || '').trim();
    if (!bin) {
      return {
        ok: false,
        cliId: item.id,
        message: `未在系统默认路径检出 ${item.name}，可在上方手填可执行文件完整路径（如 D:\\tools\\${item.bins[0] || 'cli'}.cmd）`
      };
    }
    const { spawnSync } = await import('node:child_process');
    const nodeDir = path.dirname(process.execPath);
    const childEnv = {
      ...process.env,
      PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ''}`
    };
    const started = Date.now();
    try {
      const useCmdShim = process.platform === 'win32' && !/\.exe$/i.test(bin);
      const execBin = useCmdShim ? process.env.ComSpec || 'cmd.exe' : bin;
      const execArgs = useCmdShim ? ['/d', '/c', bin, '--version'] : ['--version'];
      const res = spawnSync(execBin, execArgs, {
        encoding: 'utf8',
        timeout: 5000,
        env: childEnv,
        windowsHide: true
      });
      const latencyMs = Date.now() - started;
      const out = String(res.stdout || res.stderr || '')
        .trim()
        .split('\n')[0];
      if (res.status === 0 || out) {
        return {
          ok: true,
          cliId: item.id,
          binaryPath: bin,
          latencyMs,
          message: `本机 CLI 就绪 (${out || '已响应'}) · ${latencyMs}ms`
        };
      }
      return { ok: false, cliId: item.id, binaryPath: bin, latencyMs, message: `调用失败 (退出码 ${res.status})` };
    } catch (err) {
      return { ok: false, cliId: item.id, binaryPath: bin, message: `执行出错: ${err?.message || err}` };
    }
  }

  async installLocalCli({ cliId, onProgress = null }) {
    const item = LOCAL_CLI_CATALOG.find(c => c.id === cliId);
    if (!item || !item.npmPackage) {
      return { ok: false, cliId, message: '该 CLI 不支持自动 npm 安装，请手动填写可执行文件路径' };
    }
    const { spawn } = await import('node:child_process');
    const nodeDir = path.dirname(process.execPath);
    const bundledNpmCliJs = path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const npmBinCandidates =
      process.platform === 'win32'
        ? [path.join(nodeDir, 'npm.cmd'), detectCliBinary(['npm'])].filter(Boolean)
        : [path.join(nodeDir, 'npm'), detectCliBinary(['npm'])].filter(Boolean);
    const npmBin = npmBinCandidates.find(p => fs.existsSync(p)) || (process.platform === 'win32' ? 'npm.cmd' : 'npm');
    const childEnv = {
      ...process.env,
      PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ''}`
    };

    if (onProgress) {
      onProgress(`📦 正在通过本机 npm 自动安装 ${item.name} (${item.npmPackage})…`);
    }

    return new Promise(resolve => {
      let stdout = '';
      let stderr = '';
      let done = false;
      const installFlags = ['install', '-g', item.npmPackage, '--no-audit', '--no-fund'];
      const hasNpmCliJs = fs.existsSync(bundledNpmCliJs);
      const useCmdShim = !hasNpmCliJs && process.platform === 'win32' && !/\.exe$/i.test(npmBin);
      const execBin = hasNpmCliJs ? process.execPath : useCmdShim ? process.env.ComSpec || 'cmd.exe' : npmBin;
      const execArgs = hasNpmCliJs
        ? [bundledNpmCliJs, ...installFlags]
        : useCmdShim
          ? ['/d', '/c', npmBin, ...installFlags]
          : installFlags;
      const child = spawn(execBin, execArgs, {
        env: childEnv,
        windowsHide: true
      });
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          try {
            child.kill();
          } catch {}
          resolve({
            ok: false,
            cliId,
            message: `安装 ${item.npmPackage} 超时（120s），请检查网络连接后重试`,
            byokStatus: this.getPublicStatus()
          });
        }
      }, 120000);

      child.stdout?.on('data', d => {
        stdout += d.toString();
      });
      child.stderr?.on('data', d => {
        stderr += d.toString();
      });
      child.on('error', err => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve({ ok: false, cliId, message: `启动 npm 失败: ${err.message}`, byokStatus: this.getPublicStatus() });
        }
      });
      child.on('close', code => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          if (code === 0) {
            // Automatically select this newly installed CLI so the user can use it right away!
            this.saveConfig({ preferredBrain: 'local-cli', preferredCli: item.id });
            const refreshed = this.getPublicStatus();
            const found = refreshed.cliCatalog?.find(c => c.id === item.id);
            resolve({
              ok: true,
              cliId: item.id,
              installedPath: found?.effectivePath || null,
              message: `✅ ${item.name} 安装成功并已自动设为当前主力 CLI！（首次使用若需登录可在终端运行 ${item.loginCmd}）`,
              byokStatus: refreshed
            });
          } else {
            const tail = (stderr || stdout).trim().split('\n').slice(-3).join(' | ');
            resolve({
              ok: false,
              cliId: item.id,
              message: `安装失败 (code ${code})${tail ? ': ' + tail.slice(0, 180) : ''}`,
              byokStatus: this.getPublicStatus()
            });
          }
        }
      });
    });
  }

  /**
   * The AI that write a new game or an edit, in the order the orchestrator tries them: the local agent, then a model
   * with an API key. An empty list means only the offline genres remain.
   */
  listGameWriters(raw = this.loadRawConfig()) {
    const brain = raw.preferredBrain || 'auto';
    if (brain === 'builtin-synth') return [];
    const writers = [];
    if (brain === 'auto' || brain === 'local-cli') {
      for (const cli of this.resolveLocalClis(raw)) writers.push({ kind: 'local-cli', id: cli.id, name: cli.name });
    }
    const llm = this.pickAvailableLlm();
    if (llm) writers.push({ kind: 'cloud', id: llm, name: CATALOG_MAP.get(llm)?.name || llm });
    return writers;
  }

  getPublicStatus() {
    const raw = this.loadRawConfig();
    const customMap = raw.customCliPaths || {};
    const cliCatalogStatus = LOCAL_CLI_CATALOG.map(item => {
      const customPath = String(customMap[item.id] || '').trim();
      const detectedPath = detectCliBinary(item.bins);
      const effectivePath = customPath || detectedPath || null;
      return {
        id: item.id,
        name: item.name,
        icon: item.icon,
        npmPackage: item.npmPackage || '',
        loginCmd: item.loginCmd || '',
        hint: item.hint,
        customPath,
        detectedPath,
        effectivePath,
        ready: Boolean(effectivePath)
      };
    });
    const localAgents = {
      claudeCode: cliCatalogStatus.find(c => c.id === 'claude')?.effectivePath || null,
      codex: cliCatalogStatus.find(c => c.id === 'codex')?.effectivePath || null,
      geminiCli: cliCatalogStatus.find(c => c.id === 'gemini')?.effectivePath || null,
      qwenCli: cliCatalogStatus.find(c => c.id === 'qwen')?.effectivePath || null,
      openCode: cliCatalogStatus.find(c => c.id === 'opencode')?.effectivePath || null,
      workBuddy: cliCatalogStatus.find(c => c.id === 'workbuddy')?.effectivePath || null,
      tripoCli: detectCliBinary(['tripo'])
    };

    const providers = {};
    for (const spec of PROVIDER_CATALOG) {
      const p = raw[spec.id] || DEFAULT_PROVIDERS[spec.id];
      const cliBacked = spec.id === 'tripo' && Boolean(localAgents.tripoCli);
      providers[spec.id] = {
        id: spec.id,
        name: spec.name,
        icon: spec.icon,
        categories: spec.categories,
        configured: Boolean(p.apiKey) || cliBacked,
        hasApiKey: Boolean(p.apiKey),
        maskedKey: maskSecret(p.apiKey),
        baseUrl: p.baseUrl || spec.defaultBaseUrl,
        defaultBaseUrl: spec.defaultBaseUrl,
        textModel: p.textModel || undefined,
        imageModel: p.imageModel || undefined,
        model3d: p.model3d || undefined,
        audioModel: p.audioModel || undefined,
        checked: p.apiKey && p.checked ? p.checked : null,
        ...(spec.id === 'tripo' ? { cliDetected: Boolean(localAgents.tripoCli) } : {})
      };
    }
    // The main model: the model with a key that writes when no local agent does, or why there is none.
    const mainId = this.pickAvailableLlm();
    const mainModel = mainId
      ? {
          configured: true,
          id: mainId,
          name: CATALOG_MAP.get(mainId)?.name || mainId,
          textModel: raw[mainId].textModel || '',
          checked: raw[mainId].checked || null
        }
      : { configured: false, offline: raw.preferredBrain === 'builtin-synth' };

    // Compute "One-Key Omni Coverage" summary so user sees how 1 Primary Model handles ALL 4 creative jobs!
    const brainOrder = ['gemini', 'claude', 'openai', 'deepseek', 'qwen', 'doubao'];
    const activeBrainId =
      brainOrder.includes(raw.preferredBrain) && raw[raw.preferredBrain]?.apiKey
        ? raw.preferredBrain
        : brainOrder.find(id => raw[id]?.apiKey) || null;
    const activeBrainSpec = activeBrainId ? CATALOG_MAP.get(activeBrainId) : null;
    const hasLocalCli = Boolean(localAgents.claudeCode || localAgents.codex || localAgents.workBuddy);

    const primaryTitle = activeBrainSpec
      ? `${activeBrainSpec.icon} ${activeBrainSpec.name} (${raw[activeBrainId].textModel})`
      : hasLocalCli
        ? '💻 本机已安装 Agent CLI (Claude / Codex / WorkBuddy)'
        : '🚀 Wing 内置零模板合成引擎 (零配置开箱即玩)';

    const nativeImgId = ['openai', 'gemini', 'fal', 'doubao', 'qwen'].find(id => raw[id]?.apiKey);
    const native3dId = ['tripo', 'hunyuan3d', 'meshy', 'rodin'].find(id => raw[id]?.apiKey);
    const modelService = this.modelFillingProvider();
    const nativeAudioId = ['elevenlabs', 'minimax'].find(id => raw[id]?.apiKey);

    const omniPlan = {
      activeBrainId,
      primaryTitle,
      tasks: {
        brain: {
          badge: activeBrainSpec ? '主模型直驱' : hasLocalCli ? '本机CLI直驱' : '内置引擎',
          detail: activeBrainSpec
            ? `由 ${activeBrainSpec.name} (${raw[activeBrainId].textModel}) 负责玩法架构、改码与视觉理解`
            : '由本机 CLI 或内置组合式引擎极速生成 Egret 7 代码'
        },
        image2d: {
          badge: nativeImgId
            ? nativeImgId === activeBrainId
              ? '同Key原生生图'
              : '专项生图已配'
            : activeBrainSpec
              ? '主模型代偿精绘'
              : '内置矢量绘师',
          detail: nativeImgId
            ? `复用 ${CATALOG_MAP.get(nativeImgId)?.name} (${raw[nativeImgId].imageModel}) 直出高清 PNG 精灵`
            : activeBrainSpec
              ? `无需另购生图服务！由 ${activeBrainSpec.name} 自动编写高精分层渐变 SVG 角色贴图`
              : '由内置高精矢量绘师实时生成角色 SVG 贴图'
        },
        model3d: {
          badge: native3dId ? '专项3D已配' : activeBrainSpec ? '主模型拓扑直出GLB' : '内置参数化GLB',
          detail: native3dId
            ? `调用 ${CATALOG_MAP.get(native3dId)?.name} (${raw[native3dId].model3d}) 生成云端 GLB`
            : activeBrainSpec
              ? `无需另购 3D 服务！由 ${activeBrainSpec.name} 编排三维部件并本地编译标准 .glb 模型`
              : '本地参数化三维编译器直接生成标准 .glb 网格模型'
        },
        audio: {
          badge: nativeAudioId ? '专项音频已配' : activeBrainSpec ? '主模型声学作曲' : '内置44.1kHz合成',
          detail: nativeAudioId
            ? `调用 ${CATALOG_MAP.get(nativeAudioId)?.name} (${raw[nativeAudioId].audioModel}) 生成 MP3`
            : activeBrainSpec
              ? `无需另购音效服务！由 ${activeBrainSpec.name} 编配多轨合成器乐谱并渲染 44.1kHz .wav`
              : '本地 44.1kHz 声学合成器直出游戏音效与循环配乐 .wav'
        }
      }
    };

    return {
      byokMode: raw.byokMode || 'single-primary',
      preferredBrain: raw.preferredBrain,
      preferredCli: raw.preferredCli || 'auto',
      customCliPaths: raw.customCliPaths || {},
      preferredImageProvider: raw.preferredImageProvider,
      preferred3dProvider: raw.preferred3dProvider,
      preferredAudioProvider: raw.preferredAudioProvider,
      // How Codex and Claude Code work in a folder of their own: on or off, the playtest rounds after a new game, and
      // the seconds a playtest lets the game play itself.
      studio: {
        on: raw.studio !== false,
        reviewRounds: Number.isInteger(raw.studioReviewRounds) ? raw.studioReviewRounds : 2,
        autoplaySeconds: Number.isInteger(raw.studioAutoplaySeconds) ? raw.studioAutoplaySeconds : 20
      },
      gameWriters: this.listGameWriters(raw),
      mainModel,
      // The service that makes a new 3D game's models once it is built; null leaves them as the game's code builds them.
      modelService: modelService
        ? { id: modelService, name: CATALOG_MAP.get(modelService)?.name || modelService }
        : null,
      omniPlan,
      catalog: PROVIDER_CATALOG,
      cliCatalog: cliCatalogStatus,
      providers,
      localAgents: {
        claudeCode: Boolean(localAgents.claudeCode),
        codex: Boolean(localAgents.codex),
        geminiCli: Boolean(localAgents.geminiCli),
        qwenCli: Boolean(localAgents.qwenCli),
        openCode: Boolean(localAgents.openCode),
        workBuddy: Boolean(localAgents.workBuddy),
        tripoCli: Boolean(localAgents.tripoCli),
        paths: localAgents
      }
    };
  }

  saveConfig(patch = {}) {
    const cur = this.loadRawConfig();
    const mergedCustomCliPaths = { ...(cur.customCliPaths || {}) };
    if (patch.customCliPaths && typeof patch.customCliPaths === 'object') {
      for (const [k, v] of Object.entries(patch.customCliPaths)) {
        mergedCustomCliPaths[k] = String(v || '').trim();
      }
    }
    const next = {
      byokMode: patch.byokMode ?? cur.byokMode ?? 'single-primary',
      preferredBrain: patch.preferredBrain ?? cur.preferredBrain,
      preferredCli: patch.preferredCli ?? cur.preferredCli ?? 'auto',
      customCliPaths: mergedCustomCliPaths,
      preferredImageProvider: patch.preferredImageProvider ?? cur.preferredImageProvider,
      preferred3dProvider: patch.preferred3dProvider ?? cur.preferred3dProvider,
      preferredAudioProvider: patch.preferredAudioProvider ?? cur.preferredAudioProvider,
      studio: typeof patch.studio === 'boolean' ? patch.studio : cur.studio,
      ...(Number.isInteger(patch.studioReviewRounds ?? cur.studioReviewRounds)
        ? { studioReviewRounds: Math.max(0, Math.min(4, patch.studioReviewRounds ?? cur.studioReviewRounds)) }
        : {}),
      ...(Number.isInteger(patch.studioAutoplaySeconds ?? cur.studioAutoplaySeconds)
        ? {
            studioAutoplaySeconds: Math.max(0, Math.min(60, patch.studioAutoplaySeconds ?? cur.studioAutoplaySeconds))
          }
        : {})
    };

    const incomingProviders = patch.providers || {};
    for (const spec of PROVIDER_CATALOG) {
      const curP = cur[spec.id] || DEFAULT_PROVIDERS[spec.id];
      const inc = incomingProviders[spec.id] || patch[spec.id] || {};
      let nextKey = curP.apiKey;
      if (inc.clearKey === true) {
        nextKey = '';
      } else if (inc.apiKey !== undefined && String(inc.apiKey).trim() !== '' && !String(inc.apiKey).includes('••••')) {
        nextKey = String(inc.apiKey).trim();
      }
      const entry = {
        ...curP,
        ...(inc.baseUrl !== undefined ? { baseUrl: String(inc.baseUrl).trim() || spec.defaultBaseUrl } : {}),
        ...(inc.textModel !== undefined && String(inc.textModel).trim()
          ? { textModel: String(inc.textModel).trim() }
          : {}),
        ...(inc.imageModel !== undefined && String(inc.imageModel).trim()
          ? { imageModel: String(inc.imageModel).trim() }
          : {}),
        ...(inc.model3d !== undefined && String(inc.model3d).trim() ? { model3d: String(inc.model3d).trim() } : {}),
        ...(inc.audioModel !== undefined && String(inc.audioModel).trim()
          ? { audioModel: String(inc.audioModel).trim() }
          : {}),
        apiKey: nextKey
      };
      // The last test of a provider holds for the key, address and models it tested, and for nothing after them.
      const retested = ['apiKey', 'baseUrl', 'textModel', 'imageModel', 'model3d', 'audioModel'].some(
        field => entry[field] !== curP[field]
      );
      if (inc.checked && typeof inc.checked === 'object') entry.checked = inc.checked;
      else if (retested || !entry.apiKey) delete entry.checked;
      next[spec.id] = entry;
    }

    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
    return this.getPublicStatus();
  }

  /**
   * Tests a provider with what AI Center's form holds (`draft`, over what is saved), as `/api/byok/ping` asks. What
   * works is kept at once: the provider's key, address and models are saved with the test (`checked`), so a creator
   * who tests and closes AI Center does not lose them. What fails is not saved, so a mistyped key does not replace a
   * working one; a failed test of the key already saved is recorded, so Wing can say the main model stopped working.
   * Resolves with the test, `saved`, and `byokStatus` when anything was recorded.
   */
  async pingProvider({ providerId, draft = {} }) {
    const result = await this.probeProvider({ providerId, draft });
    if (!CATALOG_MAP.has(providerId)) return { ...result, saved: false };
    const checked = {
      ok: Boolean(result.ok),
      at: new Date().toISOString(),
      model: result.modelTested || '',
      message: String(result.message || '').slice(0, 200)
    };
    const typedKey = Boolean(draft.apiKey && String(draft.apiKey).trim() && !String(draft.apiKey).includes('••••'));
    if (result.ok) {
      const tested = {};
      for (const field of ['apiKey', 'baseUrl', 'textModel', 'imageModel', 'model3d', 'audioModel']) {
        if (draft[field] !== undefined && String(draft[field]).trim()) tested[field] = draft[field];
      }
      const byokStatus = this.saveConfig({ providers: { [providerId]: { ...tested, checked } } });
      return { ...result, saved: true, byokStatus };
    }
    if (!typedKey && this.loadRawConfig()[providerId]?.apiKey) {
      return { ...result, saved: false, byokStatus: this.saveConfig({ providers: { [providerId]: { checked } } }) };
    }
    return { ...result, saved: false };
  }

  /** Asks a provider whether its key and models answer, without saving anything. */
  async probeProvider({ providerId, draft = {} }) {
    const spec = CATALOG_MAP.get(providerId);
    if (!spec) {
      return { ok: false, providerId, latencyMs: 0, message: `未知模型厂商: ${providerId}` };
    }
    const raw = this.loadRawConfig();
    const cur = raw[providerId] || {};
    const apiKey = draft.apiKey && !String(draft.apiKey).includes('••••') ? String(draft.apiKey).trim() : cur.apiKey;
    // A draft from an earlier Wing may still name what the service retired.
    const asked = withoutRetiredSettings(providerId, {
      baseUrl: String(draft.baseUrl || cur.baseUrl || spec.defaultBaseUrl),
      model3d: String(draft.model3d || cur.model3d || spec.model3dList?.[0]?.id || '')
    });
    const baseUrl = asked.baseUrl.trim().replace(/\/$/, '');
    const textModel = String(draft.textModel || cur.textModel || spec.textModels?.[0]?.id || '').trim();
    const imageModel = String(draft.imageModel || cur.imageModel || spec.imageModels?.[0]?.id || '').trim();
    const model3d = asked.model3d.trim();
    const audioModel = String(draft.audioModel || cur.audioModel || spec.audioModels?.[0]?.id || '').trim();

    if (!apiKey) {
      if (providerId === 'tripo') {
        const cli = detectCliBinary(['tripo']);
        if (cli) {
          try {
            const ver = execFileSync(cli, ['--version'], {
              encoding: 'utf8',
              timeout: 4000,
              shell: process.platform === 'win32'
            }).trim();
            return {
              ok: true,
              providerId,
              latencyMs: 12,
              modelTested: 'local-tripo-cli',
              message: `本机 Tripo CLI 已就绪 (${ver || cli})`
            };
          } catch {
            // fallthrough
          }
        }
      }
      return {
        ok: false,
        providerId,
        latencyMs: 0,
        message: `请先填入 ${spec.name} 的 API Key（环境变量 ${spec.envVar}）`
      };
    }

    const t0 = Date.now();
    const signal = AbortSignal.timeout(9000);

    try {
      if (providerId === 'gemini') {
        const url = `${baseUrl}/models/${encodeURIComponent(textModel)}?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { method: 'GET', signal });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          const errTxt = (await res.text()).slice(0, 160);
          return { ok: false, providerId, latencyMs, modelTested: textModel, message: `HTTP ${res.status}: ${errTxt}` };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: textModel,
          message: `连通成功 (${latencyMs}ms · ${textModel})`
        };
      }

      if (providerId === 'claude') {
        const res = await fetch(`${baseUrl}/messages`, {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: textModel,
            max_tokens: 4,
            messages: [{ role: 'user', content: 'hi' }]
          })
        });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: textModel,
            message: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: textModel,
          message: `连通成功 (${latencyMs}ms · ${textModel})`
        };
      }

      if (['openai', 'deepseek', 'qwen', 'doubao'].includes(providerId)) {
        const payload = {
          model: textModel,
          messages: [{ role: 'user', content: 'ping' }],
          ...(isReasoningNoTempModel(textModel) ? { max_completion_tokens: 16 } : { max_tokens: 4, temperature: 0 })
        };
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify(payload)
        });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: textModel,
            message: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: textModel,
          message: `连通成功 (${latencyMs}ms · ${textModel})`
        };
      }

      if (providerId === 'fal') {
        const queueCheckUrl = `https://queue.fal.run/${imageModel.replace(/^\/+/, '')}/requests/00000000-0000-0000-0000-000000000000/status`;
        const res = await fetch(queueCheckUrl, {
          method: 'GET',
          signal,
          headers: { Authorization: `Key ${apiKey}` }
        });
        const latencyMs = Date.now() - t0;
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: imageModel,
            message: `鉴权未通过 (HTTP ${res.status})`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: imageModel,
          message: `鉴权有效 (${latencyMs}ms · ${imageModel})`
        };
      }

      if (providerId === 'tripo') {
        const res = await fetch(`${baseUrl}/account/balance`, {
          method: 'GET',
          signal,
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: model3d,
            message: `HTTP ${res.status}: ${(await res.text()).slice(0, 150)}`
          };
        }
        const data = await res.json().catch(() => ({}));
        const bal = data?.data?.balance !== undefined ? ` · 余额 ${data.data.balance}` : '';
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: model3d,
          message: `连通成功 (${latencyMs}ms · ${model3d}${bal})`
        };
      }

      if (providerId === 'meshy') {
        const res = await fetch(`${baseUrl}/tasks?page_size=1`, {
          method: 'GET',
          signal,
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: model3d,
            message: `HTTP ${res.status}: ${(await res.text()).slice(0, 150)}`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: model3d,
          message: `连通成功 (${latencyMs}ms · ${model3d})`
        };
      }

      if (providerId === 'hunyuan3d' || providerId === 'rodin') {
        const probePath = providerId === 'hunyuan3d' ? `${baseUrl}/models` : `${baseUrl}/download`;
        const res = await fetch(probePath, {
          method: 'GET',
          signal,
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const latencyMs = Date.now() - t0;
        if (res.status === 401 || res.status === 403) {
          return { ok: false, providerId, latencyMs, modelTested: model3d, message: `鉴权失败 (HTTP ${res.status})` };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: model3d,
          message: `网关可达且密钥已载入 (${latencyMs}ms · ${model3d})`
        };
      }

      if (providerId === 'elevenlabs') {
        const res = await fetch(`${baseUrl}/user`, {
          method: 'GET',
          signal,
          headers: { 'xi-api-key': apiKey }
        });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: audioModel,
            message: `HTTP ${res.status}: ${(await res.text()).slice(0, 150)}`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: audioModel,
          message: `连通成功 (${latencyMs}ms · ${audioModel})`
        };
      }

      if (providerId === 'minimax') {
        const res = await fetch(`${baseUrl}/text/chatcompletion_v2`, {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: 'MiniMax-Text-01',
            max_tokens: 4,
            messages: [{ role: 'user', content: 'hi' }]
          })
        });
        const latencyMs = Date.now() - t0;
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: audioModel,
            message: `鉴权失败 (HTTP ${res.status})`
          };
        }
        const data = await res.json().catch(() => ({}));
        if (data?.base_resp?.status_code && data.base_resp.status_code !== 0 && data.base_resp.status_code === 1004) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: audioModel,
            message: `MiniMax 鉴权错误: ${data.base_resp.status_msg}`
          };
        }
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: audioModel,
          message: `连通成功 (${latencyMs}ms · ${audioModel})`
        };
      }

      return { ok: false, providerId, latencyMs: Date.now() - t0, message: '暂未定义该渠道探针' };
    } catch (err) {
      return {
        ok: false,
        providerId,
        latencyMs: Date.now() - t0,
        message: `连接异常: ${err?.message || String(err)}`
      };
    }
  }

  pickAvailableLlm(overrideProvider = null) {
    const cfg = this.loadRawConfig();
    const brainOrder = ['gemini', 'claude', 'openai', 'deepseek', 'qwen', 'doubao'];
    const target = overrideProvider || cfg.preferredBrain;
    if (target === 'builtin-synth') return null;
    if (brainOrder.includes(target) && cfg[target]?.apiKey) return target;
    for (const id of brainOrder) {
      if (cfg[id]?.apiKey) return id;
    }
    return null;
  }

  /** Whether a picture model is configured: one `generateSlotAsset` would draw a picture with, not a built-in shape. */
  imageProviderAvailable() {
    const cfg = this.loadRawConfig();
    if (cfg.preferredImageProvider === 'procedural-hd') return false;
    return ['openai', 'gemini', 'fal', 'doubao', 'qwen'].some(id => cfg[id]?.apiKey);
  }

  /** Whether a music model is configured: MiniMax composes music; the other sound providers make effects and voices. */
  musicProviderAvailable() {
    const cfg = this.loadRawConfig();
    return Boolean(cfg.minimax?.apiKey) && ['auto', 'minimax', undefined].includes(cfg.preferredAudioProvider);
  }

  /**
   * Multimodal Text & Egret 7 Code Generation across:
   * Gemini · Anthropic Claude · OpenAI · DeepSeek · Alibaba Bailian Qwen · ByteDance Volcano Engine Doubao
   */
  async generateMultimodalText({ systemPrompt, userPrompt, attachments = [], providerOverride = null }) {
    const cfg = this.loadRawConfig();
    const provider = this.pickAvailableLlm(providerOverride);
    if (!provider) return null;

    if (provider === 'gemini') {
      const parts = [{ text: userPrompt }];
      for (const att of attachments) {
        const m = /^data:([^;]+);base64,(.+)$/s.exec(att.dataUrl || '');
        if (m) {
          parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
        }
      }
      const url = `${cfg.gemini.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(cfg.gemini.textModel)}:generateContent?key=${encodeURIComponent(cfg.gemini.apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { temperature: 0.35 }
        })
      });
      if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n') || '';
      return { provider: `Gemini (${cfg.gemini.textModel})`, text };
    }

    if (provider === 'claude') {
      const content = [];
      for (const att of attachments) {
        const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(att.dataUrl || '');
        if (m) {
          content.push({
            type: 'image',
            source: { type: 'base64', media_type: m[1], data: m[2] }
          });
        }
      }
      content.push({ type: 'text', text: userPrompt });
      const res = await fetch(`${cfg.claude.baseUrl.replace(/\/$/, '')}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.claude.apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: cfg.claude.textModel,
          max_tokens: 8192,
          system: systemPrompt,
          messages: [{ role: 'user', content }]
        })
      });
      if (!res.ok) throw new Error(`Claude API HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
      const data = await res.json();
      const text = (data?.content || []).map(c => c.text || '').join('\n');
      return { provider: `Claude (${cfg.claude.textModel})`, text };
    }

    // OpenAI-Compatible Family: OpenAI, DeepSeek, Alibaba Bailian Qwen, ByteDance Volcano Engine Doubao
    if (['openai', 'deepseek', 'qwen', 'doubao'].includes(provider)) {
      const pCfg = cfg[provider];
      const spec = CATALOG_MAP.get(provider);
      const modelId = pCfg.textModel;
      const supportsVision =
        provider === 'openai' ||
        (provider === 'qwen' && /vl|omni|vision/i.test(modelId)) ||
        (provider === 'doubao' && /seed-1-6|vision/i.test(modelId));

      let userContent = userPrompt;
      if (supportsVision && attachments.some(a => (a.dataUrl || '').startsWith('data:image/'))) {
        userContent = [{ type: 'text', text: userPrompt }];
        for (const att of attachments) {
          if ((att.dataUrl || '').startsWith('data:image/')) {
            userContent.push({ type: 'image_url', image_url: { url: att.dataUrl } });
          }
        }
      }

      const body = {
        model: modelId,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      };
      if (!isReasoningNoTempModel(modelId)) {
        body.temperature = 0.35;
      }

      const res = await fetch(`${pCfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pCfg.apiKey}`
        },
        body: JSON.stringify(body)
      });
      if (!res.ok)
        throw new Error(`${spec?.name || provider} API HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || '';
      return { provider: `${spec?.name || provider} (${modelId})`, text };
    }

    return null;
  }

  /**
   * The cloud 3D service a model of a game's would be made with: the one AI Center picks, or the first with a key.
   * Null when none is set up; then a game's models stay as its code builds them.
   */
  pick3dProvider() {
    const cfg = this.loadRawConfig();
    const order = ['tripo', 'meshy', 'hunyuan3d', 'rodin'];
    if (cfg.preferred3dProvider && cfg.preferred3dProvider !== 'auto') {
      return order.includes(cfg.preferred3dProvider) && cfg[cfg.preferred3dProvider]?.apiKey
        ? cfg.preferred3dProvider
        : null;
    }
    return order.find(id => cfg[id]?.apiKey) || null;
  }

  /**
   * The cloud 3D service that makes a new 3D game's models on its own once the game is built: the one `pick3dProvider`
   * picks, when Wing can follow its tasks to the end (Tripo or Meshy). Null otherwise; a model can still be made for
   * one slot at a time on the art panel.
   */
  modelFillingProvider() {
    const provider = this.pick3dProvider();
    return ['tripo', 'meshy'].includes(provider) ? provider : null;
  }

  /**
   * A cloud 3D service whose tasks Wing follows, Tripo (v3) or Meshy (v2): how a task is started at a path of its
   * interface, and how one stands, ended with its output or failed with why. Throws for a service with no key or one
   * Wing cannot ask.
   */
  modelService(provider) {
    const entry = this.loadRawConfig()[provider];
    if (!entry?.apiKey) throw new Error('没有可以查询的三维建模任务');
    const base = entry.baseUrl.replace(/\/$/, '');
    const headers = { Authorization: `Bearer ${entry.apiKey}`, 'Content-Type': 'application/json' };
    const name = { tripo: 'Tripo', meshy: 'Meshy' }[provider];
    if (!name) throw new Error(`Wing 还不能查询 ${provider} 的建模任务`);
    const call = async (pathname, body) => {
      const res = await fetch(
        base + pathname,
        body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers }
      );
      const text = await res.text();
      if (!res.ok) throw new Error(`${name} HTTP ${res.status}: ${text.slice(0, 180)}`);
      try {
        return text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`${name} 的回复不是 JSON：${text.slice(0, 120)}`);
      }
    };
    const id = encodeURIComponent;
    if (provider === 'tripo') {
      return {
        async start(pathname, body) {
          const reply = await call(pathname, body);
          const task = reply?.data?.task_id;
          if (!task) throw new Error(`Tripo 没有开始任务：${reply?.message || JSON.stringify(reply).slice(0, 120)}`);
          return task;
        },
        async ask(task) {
          const data = (await call(`/tasks/${id(task)}`))?.data || {};
          if (data.status === 'success') return { output: data.output || {} };
          // Banned and expired are how earlier tasks ended; a status Tripo adds later is waited on.
          if (['failed', 'cancelled', 'banned', 'expired'].includes(data.status)) {
            return { failed: `Tripo 任务结束于 ${data.status}${data.error_message ? '：' + data.error_message : ''}` };
          }
          return {};
        }
      };
    }
    return {
      async start(pathname, body) {
        const reply = await call(pathname, body);
        const task = reply?.id || reply?.result;
        if (!task) throw new Error(`Meshy 没有开始任务：${JSON.stringify(reply).slice(0, 120)}`);
        return task;
      },
      async ask(task) {
        const data = (await call(`/tasks/${id(task)}`)) || {};
        if (data.status === 'SUCCEEDED') return { output: data.output || data };
        if (['FAILED', 'CANCELED', 'EXPIRED'].includes(data.status)) {
          return {
            failed: `Meshy 任务结束于 ${data.status}${data.task_error?.message ? '：' + data.task_error.message : ''}`
          };
        }
        return {};
      }
    };
  }

  /** Waits for a task of a service to end, asking every `pollMs`: its output, or a throw when it fails or runs late. */
  async followTask(service, task, { pollMs, timeoutMs, late }) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const state = await service.ask(task);
      if (state.failed) throw new Error(state.failed);
      if (state.output) return state.output;
      if (Date.now() >= deadline) throw new Error(`${Math.round(timeoutMs / 60000)} 分钟内没有${late}`);
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
  }

  /**
   * Rigs the model a task of Tripo or Meshy made, and has the moves of `wing.act` put on it. The service checks first
   * whether the model can be rigged and as what body, then rigs it and animates the rig, each step a task of its own.
   * Resolves with the address of the animated model and the body it was rigged as, or with why there is none: a
   * building, or a body the service has no moves for.
   */
  async rigModel({ provider, taskId, pollMs, timeoutMs, onStage = () => {} }) {
    const service = this.modelService(provider);
    const follow = task => this.followTask(service, task, { pollMs, timeoutMs, late: '绑好骨骼、配好动作' });
    onStage('check');
    if (provider === 'tripo') {
      const check = await follow(await service.start('/animations/rig-check', { input: taskId }));
      if (!check.riggable) return { why: 'Tripo 判断这个模型不能绑骨骼' };
      const body = check.rig_type || 'biped';
      const moves = body === 'biped' ? TRIPO_BIPED_MOVES : TRIPO_WALKS[body] ? [TRIPO_WALKS[body]] : [];
      if (!moves.length) return { why: `Tripo 没有给 ${body} 骨骼准备的动作` };
      onStage('rig');
      const rig = await service.start('/animations/rig', {
        input: taskId,
        model: body === 'biped' ? 'v3.0-20260909' : 'v2.5-20260210',
        rig_type: body,
        out_format: 'glb'
      });
      await follow(rig);
      onStage('animate');
      const animated = await follow(
        await service.start('/animations/retarget', {
          input: rig,
          ...(moves.length === 1 ? { animation: moves[0] } : { animations: moves }),
          out_format: 'glb',
          export_with_geometry: true,
          // The game moves the stand-in; a walk that carried the model off would leave it behind.
          animate_in_place: true
        })
      );
      return { url: animated.model_url || null, body };
    }
    const check = await follow(await service.start('/rigging/check', { input_task_id: taskId }));
    const body = check.animation_type;
    if (!check.riggable || !['biped', 'quadruped'].includes(body)) {
      const reasons = (Array.isArray(check.reasons) ? check.reasons : [])
        .map(reason => reason?.message)
        .filter(Boolean);
      return { why: `Meshy 判断这个模型不能绑骨骼${reasons.length ? '：' + reasons.join('；') : ''}` };
    }
    onStage('rig');
    const rig = await service.start('/rigging', { input_task_id: taskId, animation_type: body });
    const rigged = await follow(rig);
    // A four-legged rig comes with its walk; Meshy's library of moves to ask for by number is for a biped.
    if (body !== 'biped') return { url: rigged.basic_animations?.walking_glb_url || null, body };
    onStage('animate');
    const animated = await follow(await service.start('/animations', { rig_task_id: rig, action_ids: MESHY_MOVES }));
    return { url: animated.animation_glb_url || null, body };
  }

  /**
   * Waits for a cloud 3D task to finish and keeps its model in the game's `assets/` as a GLB. Tripo and Meshy are
   * asked how a task stands every `pollMs` until it succeeds, fails or `timeoutMs` passes. With `rig`, the model is
   * then rigged and given the moves of `wing.act` (`rigModel`), and the animated model is kept in its place; when that
   * cannot be done the plain model is kept and `rigProblem` says why. Resolves with the model's address on the stage,
   * and for an animated one the body it was rigged as and the names of its clips; throws when the model itself fails,
   * runs late, or the service is one Wing cannot ask.
   */
  async awaitModelTask({
    provider,
    taskId,
    projectDir,
    slotId,
    rig = false,
    onStage = () => {},
    pollMs = 5000,
    timeoutMs = 6 * 60 * 1000
  }) {
    if (!taskId) throw new Error('没有可以查询的三维建模任务');
    const service = this.modelService(provider);
    const made = await this.followTask(service, taskId, { pollMs, timeoutMs, late: '建好模型' });
    const plain = provider === 'tripo' ? made.model_url || made.pbr_model || made.model : made.model_urls?.glb;
    if (!plain) throw new Error('建模任务完成了，但没有给出模型文件');
    let rigged = null;
    let rigProblem = '';
    if (rig) {
      try {
        const result = await this.rigModel({ provider, taskId, pollMs, timeoutMs, onStage });
        if (result.url) rigged = result;
        else rigProblem = result.why || '绑骨骼的任务没有给出模型文件';
      } catch (error) {
        rigProblem = error?.message || String(error);
      }
    }
    const download = async url => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`模型下载失败：HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 64 * 1024 * 1024) throw new Error('模型文件超过 64 MB');
      return bytes;
    };
    let bytes = null;
    if (rigged) {
      try {
        bytes = await download(rigged.url);
      } catch (error) {
        rigProblem = error?.message || String(error);
        rigged = null;
      }
    }
    bytes ??= await download(plain);
    const file = `${slotId}-${Date.now()}.glb`;
    fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'assets', file), bytes);
    return {
      glbUrl: `/games-live/${path.basename(projectDir)}/assets/${file}`,
      bytes: bytes.length,
      ...(rigged ? { rig: rigged.body, clips: glbClipNames(bytes) } : {}),
      ...(rigProblem ? { rigProblem } : {})
    };
  }

  /**
   * Generates a 2D Sprite, 3D GLB Mesh, or Game SFX / Voice / Music asset via BYOK,
   * with instant high-craft Studio SVG / 44.1kHz WAV zero-key fallbacks!
   */
  async generateSlotAsset({
    slotId,
    label,
    kind = 'sprite2d',
    prompt,
    projectDir,
    providerOverride = null,
    rig = false
  }) {
    const cfg = this.loadRawConfig();
    const assetsDir = path.join(projectDir, 'assets');
    const projectId = path.basename(projectDir);
    fs.mkdirSync(assetsDir, { recursive: true });
    const effectivePrompt = prompt || label || slotId;

    // =========================================================================
    // A. AUDIO SFX / VOICE / BGM SLOTS (`audio_sfx` | `audio_voice` | `audio_bgm`)
    // =========================================================================
    if (kind === 'audio_sfx' || kind === 'audio_voice' || kind === 'audio_bgm') {
      const audioOrder = ['elevenlabs', 'minimax'];
      const chosenAudio =
        providerOverride && providerOverride !== 'auto'
          ? providerOverride
          : cfg.preferredAudioProvider !== 'auto'
            ? cfg.preferredAudioProvider
            : audioOrder.find(id => cfg[id]?.apiKey) || 'primary-brain';

      if (chosenAudio === 'elevenlabs' && cfg.elevenlabs?.apiKey) {
        const base = cfg.elevenlabs.baseUrl.replace(/\/$/, '');
        const model = cfg.elevenlabs.audioModel || 'eleven_text_to_sound_v2';
        const isSfx = kind === 'audio_sfx' || model === 'eleven_text_to_sound_v2';
        const endpoint = isSfx ? `${base}/sound-generation` : `${base}/text-to-speech/JBFqnCBsd6RMkjVDRZzb`;
        const body = isSfx
          ? { text: effectivePrompt, duration_seconds: 2.2, prompt_influence: 0.5 }
          : { text: effectivePrompt, model_id: model };

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': cfg.elevenlabs.apiKey
          },
          body: JSON.stringify(body)
        });
        if (!res.ok) {
          throw new Error(`ElevenLabs HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        const filename = `${slotId}-${Date.now()}.mp3`;
        fs.writeFileSync(path.join(assetsDir, filename), buf);
        return {
          provider: `ElevenLabs (${model})`,
          kind,
          url: `/games-live/${projectId}/assets/${filename}`
        };
      }

      if (chosenAudio === 'minimax' && cfg.minimax?.apiKey) {
        const base = cfg.minimax.baseUrl.replace(/\/$/, '');
        const model = cfg.minimax.audioModel || 'speech-02-hd';
        const isMusic = kind === 'audio_bgm' || model === 'music-01';
        const endpoint = isMusic ? `${base}/music_generation` : `${base}/t2a_v2`;
        const payload = isMusic
          ? { model: 'music-01', prompt: effectivePrompt, lyrics: '[Instrumental]\n', output_format: 'hex' }
          : {
              model,
              text: effectivePrompt,
              stream: false,
              voice_setting: { voice_id: 'male-qn-qingse', speed: 1.0, vol: 1.0, pitch: 0 },
              audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
            };

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.minimax.apiKey}`
          },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          throw new Error(`MiniMax Audio HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
        }
        const data = await res.json();
        const hexAudio = data?.data?.audio;
        if (hexAudio && typeof hexAudio === 'string') {
          const filename = `${slotId}-${Date.now()}.mp3`;
          fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(hexAudio, 'hex'));
          return {
            provider: `MiniMax (${isMusic ? 'music-01' : model})`,
            kind,
            url: `/games-live/${projectId}/assets/${filename}`
          };
        }
      }

      // Primary Brain Cross-Modal Acoustic Compensation! (1 Primary Model composes multi-oscillator WAV!)
      const activeBrain = this.pickAvailableLlm();
      if (activeBrain && chosenAudio !== 'procedural-wav') {
        try {
          const brainRes = await this.generateMultimodalText({
            systemPrompt:
              'You are a master game audio synthesizer designer. Output ONLY a compact JSON object inside ```json ... ``` with schema: { "durationSec": number (0.8..3.2), "layers": [ { "wave": "sine"|"triangle"|"saw"|"square"|"noise", "startSec": number, "durationSec": number, "freqFrom": number (60..2400), "freqTo": number (60..2400), "gain": number (0.1..0.7), "vibratoHz": number (0..14) } ] } using 3 to 8 rich harmonic layers.',
            userPrompt: `Compose a rich ${kind === 'audio_bgm' ? 'loopable game background music motif' : 'crisp game sound effect (SFX)'} for: "${label}" — ${effectivePrompt}`
          });
          const recipe = extractJsonObjectFromText(brainRes?.text);
          if (recipe && Array.isArray(recipe.layers) && recipe.layers.length > 0) {
            const wavBuf = compileAcousticRecipeToWav(recipe, kind);
            const wavFile = `${slotId}-omni-${Date.now()}.wav`;
            fs.writeFileSync(path.join(assetsDir, wavFile), wavBuf);
            return {
              provider: `${brainRes.provider} 主模型多轨声学合成 (.wav)`,
              kind,
              url: `/games-live/${projectId}/assets/${wavFile}`
            };
          }
        } catch {
          // Fall through cleanly to local 44.1kHz procedural WAV
        }
      }

      // Instant 44.1kHz Studio Procedural WAV Synthesizer (Zero-Key Out-of-the-Box!)
      const wavBuffer = buildProceduralGameWav(slotId, label, effectivePrompt, kind);
      const wavFile = `${slotId}-studio-${Date.now()}.wav`;
      fs.writeFileSync(path.join(assetsDir, wavFile), wavBuffer);
      return {
        provider: 'Wing Studio 内置 44.1kHz 游戏声学合成器',
        kind,
        url: `/games-live/${projectId}/assets/${wavFile}`
      };
    }

    // =========================================================================
    // B. 3D MODEL SLOTS (`model3d`: Tripo · Tencent Hunyuan 3D · Meshy AI · Hyper3D Rodin)
    // =========================================================================
    if (kind === 'model3d') {
      const order3d = ['tripo', 'hunyuan3d', 'meshy', 'rodin'];
      const chosen3d =
        providerOverride && providerOverride !== 'auto'
          ? providerOverride
          : cfg.preferred3dProvider !== 'auto'
            ? cfg.preferred3dProvider
            : order3d.find(id => cfg[id]?.apiKey);

      if (chosen3d === 'tripo' && cfg.tripo?.apiKey) {
        // Tripo's v3 interface: only a model it made there can be rigged and animated afterwards.
        const createRes = await fetch(`${cfg.tripo.baseUrl.replace(/\/$/, '')}/generation/text-to-model`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.tripo.apiKey}`
          },
          body: JSON.stringify({ model: cfg.tripo.model3d || 'v3.1-20260211', prompt: effectivePrompt.slice(0, 1024) })
        });
        if (!createRes.ok) {
          throw new Error(`Tripo 3D API HTTP ${createRes.status}: ${(await createRes.text()).slice(0, 180)}`);
        }
        const created = await createRes.json();
        return {
          provider: `Tripo 3D (${cfg.tripo.model3d})`,
          providerId: 'tripo',
          taskId: created?.data?.task_id || null,
          status: 'submitted',
          message: `已提交 Tripo 3D (${cfg.tripo.model3d}) 云端建模任务`
        };
      }

      if (chosen3d === 'hunyuan3d' && cfg.hunyuan3d?.apiKey) {
        const res = await fetch(`${cfg.hunyuan3d.baseUrl.replace(/\/$/, '')}/3d/generations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.hunyuan3d.apiKey}`
          },
          body: JSON.stringify({
            model: cfg.hunyuan3d.model3d || 'hunyuan-3d-2.5',
            prompt: effectivePrompt,
            output_format: 'glb'
          })
        });
        if (!res.ok) {
          throw new Error(`腾讯混元 3D API HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
        }
        const data = await res.json();
        return {
          provider: `腾讯混元 3D (${cfg.hunyuan3d.model3d})`,
          taskId: data?.job_id || data?.id || data?.data?.task_id || null,
          status: 'submitted',
          url: data?.data?.glb_url || null,
          message: `已提交腾讯混元 3D (${cfg.hunyuan3d.model3d}) 建模任务`
        };
      }

      if (chosen3d === 'meshy' && cfg.meshy?.apiKey) {
        // One call makes the model; a figure to be rigged is textured, as Meshy rigs a textured model, and anything
        // else is the bare mesh the earlier preview mode gave.
        const res = await fetch(`${cfg.meshy.baseUrl.replace(/\/$/, '')}/text-to-3d`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.meshy.apiKey}`
          },
          body: JSON.stringify({
            ai_model: cfg.meshy.model3d || 'latest',
            prompt: effectivePrompt.slice(0, 800),
            should_texture: Boolean(rig),
            ...(rig ? { texture_model: 'meshy-7' } : {}),
            should_remesh: true
          })
        });
        if (!res.ok) {
          throw new Error(`Meshy AI HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
        }
        const data = await res.json();
        return {
          provider: `Meshy AI (${cfg.meshy.model3d})`,
          providerId: 'meshy',
          taskId: data?.id || data?.result || null,
          status: 'submitted',
          message: `已提交 Meshy AI (${cfg.meshy.model3d}) 三维网格生成任务`
        };
      }

      if (chosen3d === 'rodin' && cfg.rodin?.apiKey) {
        const res = await fetch(`${cfg.rodin.baseUrl.replace(/\/$/, '')}/rodin`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.rodin.apiKey}`
          },
          body: JSON.stringify({
            prompt: effectivePrompt,
            tier: cfg.rodin.model3d || 'Gen-2',
            geometry_file_format: 'glb'
          })
        });
        if (!res.ok) {
          throw new Error(`Hyper3D Rodin HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
        }
        const data = await res.json();
        return {
          provider: `Hyper3D Rodin (${cfg.rodin.model3d})`,
          taskId: data?.uuid || data?.jobs?.subscription_key || null,
          status: 'submitted',
          message: `已提交 Hyper3D Rodin (${cfg.rodin.model3d}) 高精建模任务`
        };
      }

      // Primary Brain Cross-Modal 3D Compensation + Real Local glTF 2.0 `.glb` Binary Compiler!
      let parts3d = null;
      let providerLabel3d = 'Wing 内置三维参数化编译器 (.glb)';
      const activeBrain3d = this.pickAvailableLlm();
      if (activeBrain3d) {
        try {
          const brain3dRes = await this.generateMultimodalText({
            systemPrompt:
              'You are a stylized low-poly 3D game asset technical artist. Compose the target 3D object using 5 to 12 articulated 3D primitives. Return ONLY JSON in ```json ... ``` with schema: { "parts": [ { "name": string, "shape": "box"|"sphere"|"cylinder"|"cone", "pos": [x, y, z], "scale": [sx, sy, sz], "color": "#RRGGBB", "emissive": number (0..1) } ] }. Center around origin, y>=0.',
            userPrompt: `Design a stylized game-ready 3D asset for "${label}": ${effectivePrompt}`
          });
          const parsed3d = extractJsonObjectFromText(brain3dRes?.text);
          if (parsed3d && Array.isArray(parsed3d.parts) && parsed3d.parts.length >= 2) {
            parts3d = parsed3d.parts;
            providerLabel3d = `${brain3dRes.provider} 主模型拓扑编排直出 (.glb)`;
          }
        } catch {
          // Fall back to parametric 3D assembly
        }
      }
      if (!parts3d) {
        parts3d = buildParametric3dParts(slotId, label, effectivePrompt);
      }

      const ts3d = Date.now();
      const glbBuffer = compilePartsToGlbBuffer(parts3d);
      const glbFile = `${slotId}-${ts3d}.glb`;
      fs.writeFileSync(path.join(assetsDir, glbFile), glbBuffer);

      const previewSvg = render3dPartsPreviewSvg(parts3d, label);
      const previewFile = `${slotId}-${ts3d}-preview.svg`;
      fs.writeFileSync(path.join(assetsDir, previewFile), previewSvg, 'utf8');

      return {
        provider: providerLabel3d,
        kind: 'model3d',
        url: `/games-live/${projectId}/assets/${previewFile}`,
        glbUrl: `/games-live/${projectId}/assets/${glbFile}`,
        message: `已由 ${providerLabel3d} 生成标准三维模型 (${glbFile}) 与正交预览图`
      };
    }

    // =========================================================================
    // C. 2D SPRITE & CONCEPT ART SLOTS (`sprite2d`: OpenAI · Gemini · FAL · Wanxiang · Jimeng)
    // =========================================================================
    const imageOrder = ['openai', 'gemini', 'fal', 'doubao', 'qwen'];
    const targetImg = providerOverride && providerOverride !== 'auto' ? providerOverride : cfg.preferredImageProvider;

    const candidateImgProviders =
      targetImg === 'procedural-hd'
        ? []
        : imageOrder.includes(targetImg) && cfg[targetImg]?.apiKey
          ? [targetImg]
          : imageOrder.filter(id => cfg[id]?.apiKey);

    for (const imgProvider of candidateImgProviders) {
      // 1. OpenAI (`gpt-image-1` / `dall-e-3`)
      if (imgProvider === 'openai') {
        const model = cfg.openai.imageModel || 'gpt-image-1';
        const isGptImage = /^gpt-image/i.test(model);
        const body = isGptImage
          ? {
              model,
              prompt: `${effectivePrompt}. Clean 2D game sprite asset, crisp silhouette, high contrast, centered.`,
              size: '1024x1024',
              background: 'transparent'
            }
          : {
              model,
              prompt: `${effectivePrompt}. Clean 2D game sprite asset on clean dark background, centered.`,
              size: '1024x1024',
              response_format: 'b64_json'
            };
        const res = await fetch(`${cfg.openai.baseUrl.replace(/\/$/, '')}/images/generations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.openai.apiKey}`
          },
          body: JSON.stringify(body)
        });
        if (res.ok) {
          const data = await res.json();
          const b64 = data?.data?.[0]?.b64_json;
          if (b64) {
            const filename = `${slotId}-${Date.now()}.png`;
            fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(b64, 'base64'));
            return {
              provider: `OpenAI (${model})`,
              url: `/games-live/${projectId}/assets/${filename}`
            };
          }
        }
      }

      // 2. Google Gemini (`gemini-2.5-flash-image` / `gemini-3-pro-image-preview` / `imagen-3.0-generate-002`)
      if (imgProvider === 'gemini') {
        const model = cfg.gemini.imageModel || 'gemini-2.5-flash-image';
        const base = cfg.gemini.baseUrl.replace(/\/$/, '');
        if (/^imagen-/i.test(model)) {
          const res = await fetch(
            `${base}/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(cfg.gemini.apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                instances: [{ prompt: `High-craft 2D game sprite art: ${effectivePrompt}` }],
                parameters: { sampleCount: 1, aspectRatio: '1:1' }
              })
            }
          );
          if (res.ok) {
            const data = await res.json();
            const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
            if (b64) {
              const filename = `${slotId}-${Date.now()}.png`;
              fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(b64, 'base64'));
              return {
                provider: `Google Imagen (${model})`,
                url: `/games-live/${projectId}/assets/${filename}`
              };
            }
          }
        } else {
          const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.gemini.apiKey)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Generate a high-craft game sprite illustration on dark clean background: ${effectivePrompt}`
                    }
                  ]
                }
              ],
              generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
            })
          });
          if (res.ok) {
            const data = await res.json();
            const imgPart = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data || p.inline_data?.data);
            const inline = imgPart?.inlineData || imgPart?.inline_data;
            if (inline?.data) {
              const filename = `${slotId}-${Date.now()}.png`;
              fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(inline.data, 'base64'));
              return {
                provider: `Gemini (${model})`,
                url: `/games-live/${projectId}/assets/${filename}`
              };
            }
          }
        }
      }

      // 3. FAL.ai (`fal-ai/recraft-v3` / `fal-ai/flux-pro/v1.1` / `fal-ai/flux/dev`)
      if (imgProvider === 'fal') {
        const model = (cfg.fal.imageModel || 'fal-ai/recraft-v3').replace(/^\/+/, '');
        const res = await fetch(`${cfg.fal.baseUrl.replace(/\/$/, '')}/${model}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Key ${cfg.fal.apiKey}`
          },
          body: JSON.stringify({
            prompt: `${effectivePrompt}, game asset icon sprite, centered, clean silhouette`,
            image_size: 'square_hd'
          })
        });
        if (res.ok) {
          const data = await res.json();
          const remoteUrl = data?.images?.[0]?.url;
          if (remoteUrl) {
            const imgRes = await fetch(remoteUrl);
            if (imgRes.ok) {
              const buf = Buffer.from(await imgRes.arrayBuffer());
              const ext = remoteUrl.includes('.svg') ? 'svg' : remoteUrl.includes('.webp') ? 'webp' : 'png';
              const filename = `${slotId}-${Date.now()}.${ext}`;
              fs.writeFileSync(path.join(assetsDir, filename), buf);
              return {
                provider: `FAL.ai (${model})`,
                url: `/games-live/${projectId}/assets/${filename}`
              };
            }
          }
        }
      }

      // 4. ByteDance Jimeng / Volcano Ark Seedream (`doubao-seedream-3-0-t2i-250415`)
      if (imgProvider === 'doubao') {
        const model = cfg.doubao.imageModel || 'doubao-seedream-3-0-t2i-250415';
        const res = await fetch(`${cfg.doubao.baseUrl.replace(/\/$/, '')}/images/generations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.doubao.apiKey}`
          },
          body: JSON.stringify({
            model,
            prompt: `${effectivePrompt}，高品质2D游戏角色/道具独立贴图，主体居中，轮廓清晰`,
            size: '1024x1024',
            response_format: 'b64_json'
          })
        });
        if (res.ok) {
          const data = await res.json();
          const b64 = data?.data?.[0]?.b64_json;
          const remoteUrl = data?.data?.[0]?.url;
          if (b64) {
            const filename = `${slotId}-${Date.now()}.png`;
            fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(b64, 'base64'));
            return {
              provider: `字节即梦 Seedream (${model})`,
              url: `/games-live/${projectId}/assets/${filename}`
            };
          } else if (remoteUrl) {
            const imgRes = await fetch(remoteUrl);
            if (imgRes.ok) {
              const filename = `${slotId}-${Date.now()}.png`;
              fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(await imgRes.arrayBuffer()));
              return {
                provider: `字节即梦 Seedream (${model})`,
                url: `/games-live/${projectId}/assets/${filename}`
              };
            }
          }
        }
      }

      // 5. Alibaba Tongyi Wanxiang (`wanx2.1-t2i-turbo` / `wanx2.1-t2i-plus` / `flux-merged`)
      if (imgProvider === 'qwen') {
        const model = cfg.qwen.imageModel || 'wanx2.1-t2i-turbo';
        const dashApiRoot = (cfg.qwen.imageBaseUrl || 'https://dashscope.aliyuncs.com/api/v1').replace(/\/$/, '');
        const submitRes = await fetch(`${dashApiRoot}/services/aigc/text2image/image-synthesis`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.qwen.apiKey}`,
            'X-DashScope-Async': 'enable'
          },
          body: JSON.stringify({
            model,
            input: { prompt: `${effectivePrompt}，精美游戏精灵资产设定，干净深色背景，主体居中` },
            parameters: { size: '1024*1024', n: 1 }
          })
        });
        if (submitRes.ok) {
          const submitted = await submitRes.json();
          const taskId = submitted?.output?.task_id;
          if (taskId) {
            for (let attempt = 0; attempt < 12; attempt++) {
              await new Promise(r => setTimeout(r, 1200));
              const pollRes = await fetch(`${dashApiRoot}/tasks/${encodeURIComponent(taskId)}`, {
                headers: { Authorization: `Bearer ${cfg.qwen.apiKey}` }
              });
              if (!pollRes.ok) break;
              const pollData = await pollRes.json();
              const status = pollData?.output?.task_status;
              if (status === 'SUCCEEDED') {
                const imgUrl = pollData?.output?.results?.[0]?.url;
                if (imgUrl) {
                  const dl = await fetch(imgUrl);
                  if (dl.ok) {
                    const filename = `${slotId}-${Date.now()}.png`;
                    fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(await dl.arrayBuffer()));
                    return {
                      provider: `阿里通义万相 (${model})`,
                      url: `/games-live/${projectId}/assets/${filename}`
                    };
                  }
                }
                break;
              }
              if (status === 'FAILED' || status === 'CANCELED') break;
            }
          }
        }
      }
    }

    // Primary Brain Cross-Modal 2D Vector Art Compensation (e.g. when user ONLY has DeepSeek or Claude!)
    const activeBrain2d = this.pickAvailableLlm();
    if (activeBrain2d && targetImg !== 'procedural-hd') {
      try {
        const svgRes = await this.generateMultimodalText({
          systemPrompt:
            'You are an award-winning 2D game character & icon vector artist. Output ONLY a complete, valid, self-contained `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">...</svg>` sprite with rich gradients, clean silhouette, expressive eyes/highlights, and transparent background (no full-canvas opaque rect, no <script>, no external URLs).',
          userPrompt: `Create a high-craft 256x256 game sprite SVG for "${label}": ${effectivePrompt}`
        });
        const svgMatch = /<svg[\s\S]*?<\/svg>/i.exec(svgRes?.text || '');
        if (svgMatch) {
          const cleanSvg = svgMatch[0].replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
          const filename = `${slotId}-omni-${Date.now()}.svg`;
          fs.writeFileSync(path.join(assetsDir, filename), cleanSvg, 'utf8');
          return {
            provider: `${svgRes.provider} 主模型 AI 精绘矢量精灵 (.svg)`,
            url: `/games-live/${projectId}/assets/${filename}`
          };
        }
      } catch {
        // Fall through cleanly to instant studio vector sprite
      }
    }

    // Fallback: Instant Studio Stylized SVG Sprite (zero-key preview so hot-swap works out-of-the-box!)
    const svg = buildStylizedSvgSprite(slotId, label, effectivePrompt);
    const filename = `${slotId}-studio.svg`;
    fs.writeFileSync(path.join(assetsDir, filename), svg, 'utf8');
    return {
      provider: 'Wing Studio 内置高精矢量绘师',
      url: `/games-live/${projectId}/assets/${filename}`
    };
  }

  /**
   * Generates a 4-State Animated Character Sprite Sheet (`Idle A` · `Idle B` · `Move/Dash` · `Action/Skill`)
   * and outputs a `.sheet.json` manifest + 4-frame contact strip preview for instant zero-reload stage animation!
   */
  async generateAnimatedSheet({ slotId, label, prompt, projectDir }) {
    const assetsDir = path.join(projectDir, 'assets');
    const projectId = path.basename(projectDir);
    fs.mkdirSync(assetsDir, { recursive: true });
    const effectivePrompt = prompt || label || slotId;
    const ts = Date.now();

    let framesSvg = null;
    let providerLabel = 'Wing 内置四态骨骼序列帧编译器 (Idle/Move/Action)';
    const activeBrain = this.pickAvailableLlm();
    if (activeBrain) {
      try {
        const res = await this.generateMultimodalText({
          systemPrompt:
            'You are a 2D game character animator. Output ONLY a JSON object inside ```json ... ``` with field `"frames"`: an array of 4 complete `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">...</svg>` strings representing the SAME character in 4 poses: [0] Idle neutral, [1] Idle blink/bob, [2] Forward sprint/dash with speed lines, [3] Radiant skill/attack burst. Transparent background, no <script>.',
          userPrompt: `Create a 4-frame animated 256x256 game sprite sequence for "${label}": ${effectivePrompt}`
        });
        const parsed = extractJsonObjectFromText(res?.text);
        if (
          parsed &&
          Array.isArray(parsed.frames) &&
          parsed.frames.length >= 4 &&
          parsed.frames.every(s => typeof s === 'string' && s.includes('<svg'))
        ) {
          framesSvg = parsed.frames.slice(0, 4).map(s => s.replace(/<script[\s\S]*?<\/script>/gi, ''));
          providerLabel = `${res.provider} 主模型四态序列帧精绘 (4帧图集)`;
        }
      } catch {
        // Fall through cleanly to local 4-pose articulated vector sheet
      }
    }

    if (!framesSvg) {
      framesSvg = build4PoseAnimatedSvgFrames(slotId, label, effectivePrompt);
    }

    const frameUrls = [];
    framesSvg.forEach((svgStr, idx) => {
      const fname = `${slotId}-anim-${ts}-f${idx}.svg`;
      fs.writeFileSync(path.join(assetsDir, fname), svgStr, 'utf8');
      frameUrls.push(`/games-live/${projectId}/assets/${fname}`);
    });

    const stripSvg = build4FrameContactStripSvg(framesSvg);
    const stripFile = `${slotId}-anim-${ts}-strip.svg`;
    fs.writeFileSync(path.join(assetsDir, stripFile), stripSvg, 'utf8');
    const previewUrl = `/games-live/${projectId}/assets/${stripFile}`;

    const sheetFile = `${slotId}-anim-${ts}.sheet.json`;
    const sheetDoc = {
      type: 'wing-anim-4state',
      fps: 9,
      states: ['idleA', 'idleB', 'move', 'action'],
      frames: frameUrls,
      previewUrl
    };
    fs.writeFileSync(path.join(assetsDir, sheetFile), JSON.stringify(sheetDoc, null, 2) + '\n', 'utf8');

    return {
      provider: providerLabel,
      animated: true,
      url: `/games-live/${projectId}/assets/${sheetFile}`,
      previewUrl,
      frames: frameUrls
    };
  }
}

function buildStylizedSvgSprite(slotId, label, prompt = '') {
  const lower = `${slotId} ${label} ${prompt}`.toLowerCase();
  let primary = '#38bdf8',
    accent = '#fde047',
    deep = '#0f172a';
  if (/moon|月|gold|灯|bell|钟/.test(lower)) {
    primary = '#facc15';
    accent = '#fef08a';
    deep = '#422006';
  } else if (/seal|海豹|penguin/.test(lower)) {
    primary = '#cbd5e1';
    accent = '#fb7185';
    deep = '#1e293b';
  } else if (/beast|河灵|怪|dragon|蛟/.test(lower)) {
    primary = '#2dd4bf';
    accent = '#99f6e4';
    deep = '#042f2e';
  } else if (/boat|ferry|船/.test(lower)) {
    primary = '#d97706';
    accent = '#fde68a';
    deep = '#451a03';
  } else if (/3d|isometric|灯人|shrine|祠/.test(lower)) {
    primary = '#fb7185';
    accent = '#fde047';
    deep = '#31102f';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="glow" cx="50%" cy="45%" r="50%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="${primary}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${primary}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="65%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="${deep}"/>
    </linearGradient>
  </defs>
  <circle cx="128" cy="128" r="116" fill="url(#glow)"/>
  <polygon points="128,28 198,96 172,204 84,204 58,96" fill="url(#body)" stroke="${accent}" stroke-width="5" stroke-linejoin="round"/>
  <circle cx="102" cy="112" r="9" fill="#090d1a"/>
  <circle cx="154" cy="112" r="9" fill="#090d1a"/>
  <circle cx="99" cy="109" r="3.5" fill="#ffffff"/>
  <circle cx="151" cy="109" r="3.5" fill="#ffffff"/>
  <circle cx="128" cy="68" r="14" fill="${accent}"/>
</svg>`;
}

/**
 * Pure Node.js 44.1kHz 16-bit PCM WAV Synthesizer for instant Game SFX / Bell / Starlight / BGM preview!
 */
function buildProceduralGameWav(slotId, label, prompt = '', kind = 'audio_sfx') {
  const sampleRate = 44100;
  const durationSec = kind === 'audio_bgm' ? 3.2 : 1.35;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const lower = `${slotId} ${label} ${prompt}`.toLowerCase();

  const isBell = /bell|钟|古钟|mist|雾|gong|chime/.test(lower);
  const isLaser = /laser|刀|星刃|orbit|hit|击|blast|爆/.test(lower);
  const isBgm = kind === 'audio_bgm';

  const pcm = Buffer.alloc(totalSamples * 2);
  const chordNotes = isBell
    ? [293.66, 440.0, 587.33, 880.0]
    : isLaser
      ? [660.0, 440.0, 220.0]
      : [523.25, 659.25, 783.99, 1046.5]; // C5-E5-G5-C6 celestial arpeggio

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;

    if (isBgm) {
      const idx = Math.floor(t / 0.4) % chordNotes.length;
      const localT = t % 0.4;
      const env = Math.exp(-localT * 4.2) * (1 - Math.exp(-localT * 80));
      const f = chordNotes[idx];
      sample =
        (0.55 * Math.sin(2 * Math.PI * f * t) +
          0.28 * Math.sin(2 * Math.PI * (f * 0.5) * t) +
          0.17 * Math.sin(2 * Math.PI * (f * 2) * t)) *
        env;
    } else if (isBell) {
      const env = Math.exp(-t * 2.4) * (1 - Math.exp(-t * 140));
      sample =
        (0.52 * Math.sin(2 * Math.PI * 329.63 * t) +
          0.3 * Math.sin(2 * Math.PI * 659.25 * t * 1.003) +
          0.18 * Math.sin(2 * Math.PI * 987.77 * t)) *
        env;
    } else if (isLaser) {
      const sweepFreq = 880 * Math.exp(-t * 4.5) + 110;
      const env = Math.exp(-t * 5.2);
      sample = (0.7 * Math.sin(2 * Math.PI * sweepFreq * t) + 0.25 * Math.sin(2 * Math.PI * sweepFreq * 1.5 * t)) * env;
    } else {
      // Sparkling starlight / moon-catch arpeggio chime
      const stepIdx = Math.min(chordNotes.length - 1, Math.floor(t / 0.14));
      const noteStart = stepIdx * 0.14;
      const dt = Math.max(0, t - noteStart);
      const env = Math.exp(-dt * 4.8) * (1 - Math.exp(-dt * 180));
      const freq = chordNotes[stepIdx];
      sample = (0.62 * Math.sin(2 * Math.PI * freq * t) + 0.28 * Math.sin(2 * Math.PI * freq * 2 * t)) * env;
    }

    const clamped = Math.max(-0.95, Math.min(0.95, sample));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  // Standard 44-byte RIFF WAVE header
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(1, 22); // NumChannels = 1
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  header.writeUInt16LE(2, 32); // BlockAlign
  header.writeUInt16LE(16, 34); // BitsPerSample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

function extractJsonObjectFromText(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
  const candidate = fence ? fence[1].trim() : rawText.trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Compiles an LLM-authored multi-oscillator acoustic recipe into a 44.1kHz 16-bit PCM WAV buffer.
 */
function compileAcousticRecipeToWav(recipe, kind = 'audio_sfx') {
  const sampleRate = 44100;
  const dur = Math.max(0.6, Math.min(4.5, Number(recipe.durationSec) || (kind === 'audio_bgm' ? 3.2 : 1.4)));
  const totalSamples = Math.floor(sampleRate * dur);
  const floatBuf = new Float32Array(totalSamples);
  const layers = Array.isArray(recipe.layers) ? recipe.layers.slice(0, 10) : [];

  for (const layer of layers) {
    const startSec = Math.max(0, Number(layer.startSec) || 0);
    const layerDur = Math.max(0.08, Math.min(dur - startSec, Number(layer.durationSec) || 0.5));
    const f0 = Math.max(40, Math.min(4000, Number(layer.freqFrom) || 440));
    const f1 = Math.max(40, Math.min(4000, Number(layer.freqTo) || f0));
    const gain = Math.max(0.05, Math.min(0.75, Number(layer.gain) || 0.35));
    const vibHz = Math.max(0, Math.min(20, Number(layer.vibratoHz) || 0));
    const wave = String(layer.wave || 'sine').toLowerCase();

    const iStart = Math.floor(startSec * sampleRate);
    const iEnd = Math.min(totalSamples, Math.floor((startSec + layerDur) * sampleRate));
    let phase = 0;

    for (let i = iStart; i < iEnd; i++) {
      const lt = (i - iStart) / sampleRate;
      const prog = lt / layerDur;
      const freq = f0 * Math.pow(f1 / f0, prog) * (vibHz > 0 ? 1 + 0.025 * Math.sin(2 * Math.PI * vibHz * lt) : 1);
      phase += (2 * Math.PI * freq) / sampleRate;
      const attack = Math.min(1, lt / 0.015);
      const decay = Math.exp(-prog * 3.4);
      const env = attack * decay * gain;

      let osc = 0;
      if (wave === 'noise') {
        osc = ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 2 - 1;
      } else if (wave === 'square') {
        osc = Math.sin(phase) >= 0 ? 0.8 : -0.8;
      } else if (wave === 'saw') {
        osc = ((phase / (2 * Math.PI)) % 1) * 2 - 1;
      } else if (wave === 'triangle') {
        osc = (2 / Math.PI) * Math.asin(Math.sin(phase));
      } else {
        osc = Math.sin(phase);
      }
      floatBuf[i] += osc * env;
    }
  }

  const pcm = Buffer.alloc(totalSamples * 2);
  for (let i = 0; i < totalSamples; i++) {
    const softClipped = Math.tanh(floatBuf[i]);
    pcm.writeInt16LE(Math.round(softClipped * 32000), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function buildParametric3dParts(slotId, label, prompt = '') {
  const lower = `${slotId} ${label} ${prompt}`.toLowerCase();
  if (/torii|鸟居|gate|门|shrine|祠/.test(lower)) {
    return [
      {
        name: 'left_pillar',
        shape: 'cylinder',
        pos: [-0.9, 1.1, 0],
        scale: [0.16, 2.2, 0.16],
        color: '#dc2626',
        emissive: 0.05
      },
      {
        name: 'right_pillar',
        shape: 'cylinder',
        pos: [0.9, 1.1, 0],
        scale: [0.16, 2.2, 0.16],
        color: '#dc2626',
        emissive: 0.05
      },
      {
        name: 'top_kasagi',
        shape: 'box',
        pos: [0, 2.25, 0],
        scale: [2.6, 0.2, 0.28],
        color: '#b91c1c',
        emissive: 0.08
      },
      { name: 'sub_nuki', shape: 'box', pos: [0, 1.75, 0], scale: [2.1, 0.12, 0.16], color: '#ef4444', emissive: 0.05 },
      {
        name: 'lantern_core',
        shape: 'sphere',
        pos: [0, 1.45, 0],
        scale: [0.22, 0.28, 0.22],
        color: '#fde047',
        emissive: 0.85
      }
    ];
  }
  return [
    {
      name: 'cloak_body',
      shape: 'cone',
      pos: [0, 0.75, 0],
      scale: [0.65, 1.5, 0.65],
      color: '#1e3a8a',
      emissive: 0.05
    },
    { name: 'head', shape: 'sphere', pos: [0, 1.58, 0], scale: [0.34, 0.34, 0.34], color: '#fde68a', emissive: 0.08 },
    { name: 'hood_brim', shape: 'cone', pos: [0, 1.88, 0], scale: [0.52, 0.45, 0.52], color: '#3b82f6', emissive: 0.1 },
    {
      name: 'lantern_arm',
      shape: 'box',
      pos: [0.48, 1.22, 0.18],
      scale: [0.42, 0.09, 0.09],
      color: '#92400e',
      emissive: 0
    },
    {
      name: 'lantern_glow',
      shape: 'sphere',
      pos: [0.68, 1.02, 0.18],
      scale: [0.22, 0.28, 0.22],
      color: '#facc15',
      emissive: 0.92
    }
  ];
}

function render3dPartsPreviewSvg(parts, label) {
  const items = (parts || [])
    .slice(0, 12)
    .map(p => {
      const [x = 0, y = 0.8, z = 0] = Array.isArray(p.pos) ? p.pos : [0, 0.8, 0];
      const [sx = 0.5, sy = 0.5] = Array.isArray(p.scale) ? p.scale : [0.5, 0.5];
      const cx = Math.round(128 + (x - z * 0.45) * 56);
      const cy = Math.round(206 - y * 68 + z * 18);
      const rw = Math.max(12, Math.round(sx * 48));
      const rh = Math.max(12, Math.round(sy * 52));
      const col = /^#[0-9a-fA-F]{6}$/.test(p.color || '') ? p.color : '#38bdf8';
      if (p.shape === 'sphere') {
        return `<ellipse cx="${cx}" cy="${cy}" rx="${rw}" ry="${rh}" fill="${col}" stroke="#e2e8f0" stroke-opacity="0.45" stroke-width="2"/>`;
      }
      if (p.shape === 'cone') {
        return `<polygon points="${cx},${cy - rh} ${cx + rw},${cy + rh} ${cx - rw},${cy + rh}" fill="${col}" stroke="#e2e8f0" stroke-opacity="0.4" stroke-width="2"/>`;
      }
      return `<rect x="${cx - rw}" y="${cy - rh}" width="${rw * 2}" height="${rh * 2}" rx="5" fill="${col}" stroke="#e2e8f0" stroke-opacity="0.4" stroke-width="2"/>`;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="stage3d" cx="50%" cy="78%" r="55%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#090d1a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse cx="128" cy="208" rx="92" ry="24" fill="url(#stage3d)" stroke="#38bdf8" stroke-opacity="0.4" stroke-width="1.5"/>
  ${items}
  <text x="128" y="244" text-anchor="middle" fill="#7dd3fc" font-size="11" font-family="sans-serif">GLB 3D · ${String(label || '').slice(0, 14)}</text>
</svg>`;
}

function buildPrimitiveGeometry(shape = 'box') {
  if (shape === 'box') {
    const pos = new Float32Array([
      // Front
      -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
      // Back
      0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5,
      // Top
      -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
      // Bottom
      -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
      // Right
      0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5,
      // Left
      -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5
    ]);
    const norm = new Float32Array([
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
      -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0
    ]);
    const idx = new Uint16Array(36);
    for (let f = 0; f < 6; f++) {
      const b = f * 4;
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], f * 6);
    }
    return { pos, norm, idx };
  }

  // UV Sphere / Cylinder / Cone generator
  const segs = 12;
  const rings = shape === 'sphere' ? 8 : 1;
  const positions = [];
  const normals = [];
  const indices = [];

  if (shape === 'sphere') {
    for (let r = 0; r <= rings; r++) {
      const v = r / rings;
      const phi = v * Math.PI;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const theta = u * Math.PI * 2;
        const nx = Math.sin(phi) * Math.cos(theta);
        const ny = Math.cos(phi);
        const nz = Math.sin(phi) * Math.sin(theta);
        positions.push(nx * 0.5, ny * 0.5, nz * 0.5);
        normals.push(nx, ny, nz);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * (segs + 1) + s;
        const b = a + segs + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  } else {
    const topR = shape === 'cone' ? 0.02 : 0.5;
    const botR = 0.5;
    for (let r = 0; r <= 1; r++) {
      const rad = r === 0 ? botR : topR;
      const y = r === 0 ? -0.5 : 0.5;
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const cx = Math.cos(th);
        const cz = Math.sin(th);
        positions.push(cx * rad, y, cz * rad);
        normals.push(cx, shape === 'cone' ? 0.45 : 0, cz);
      }
    }
    for (let s = 0; s < segs; s++) {
      const a = s;
      const b = s + segs + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  return {
    pos: new Float32Array(positions),
    norm: new Float32Array(normals),
    idx: new Uint16Array(indices)
  };
}

function hexToRgb01(hex) {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || '').trim());
  if (!m) return [0.22, 0.74, 0.97];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Spec-Compliant glTF 2.0 Binary (`.glb`) Compiler — Zero External Dependencies!
 */
function compilePartsToGlbBuffer(parts = []) {
  const validParts = (Array.isArray(parts) && parts.length ? parts : buildParametric3dParts('prop', 'Prop')).slice(
    0,
    16
  );
  const binChunks = [];
  let byteOffset = 0;

  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const meshes = [];
  const nodes = [];

  function pushAlignedBuffer(typedArr, target) {
    const rawBuf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const pad = (4 - (rawBuf.length % 4)) % 4;
    const bvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: rawBuf.length,
      ...(target ? { target } : {})
    });
    binChunks.push(rawBuf);
    if (pad > 0) binChunks.push(Buffer.alloc(pad));
    byteOffset += rawBuf.length + pad;
    return bvIdx;
  }

  validParts.forEach((p, idx) => {
    const shape = ['box', 'sphere', 'cylinder', 'cone'].includes(p.shape) ? p.shape : 'box';
    const geom = buildPrimitiveGeometry(shape);

    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < geom.pos.length; i += 3) {
      minX = Math.min(minX, geom.pos[i]);
      maxX = Math.max(maxX, geom.pos[i]);
      minY = Math.min(minY, geom.pos[i + 1]);
      maxY = Math.max(maxY, geom.pos[i + 1]);
      minZ = Math.min(minZ, geom.pos[i + 2]);
      maxZ = Math.max(maxZ, geom.pos[i + 2]);
    }

    const posBv = pushAlignedBuffer(geom.pos, 34962);
    const normBv = pushAlignedBuffer(geom.norm, 34962);
    const idxBv = pushAlignedBuffer(geom.idx, 34963);

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv,
      componentType: 5126, // FLOAT
      count: geom.pos.length / 3,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ]
    });

    const normAcc = accessors.length;
    accessors.push({
      bufferView: normBv,
      componentType: 5126,
      count: geom.norm.length / 3,
      type: 'VEC3'
    });

    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxBv,
      componentType: 5123, // UNSIGNED_SHORT
      count: geom.idx.length,
      type: 'SCALAR'
    });

    const [r, g, b] = hexToRgb01(p.color);
    const em = Math.max(0, Math.min(1, Number(p.emissive) || 0));
    const matIdx = materials.length;
    materials.push({
      name: `mat_${idx}`,
      pbrMetallicRoughness: {
        baseColorFactor: [r, g, b, 1.0],
        metallicFactor: 0.15,
        roughnessFactor: 0.65
      },
      ...(em > 0 ? { emissiveFactor: [r * em, g * em, b * em] } : {})
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: String(p.name || `part_${idx}`),
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: matIdx
        }
      ]
    });

    const posArr = Array.isArray(p.pos) && p.pos.length === 3 ? p.pos.map(Number) : [0, 0.5, 0];
    const scaleArr =
      Array.isArray(p.scale) && p.scale.length === 3 ? p.scale.map(v => Math.max(0.05, Number(v) || 1)) : [1, 1, 1];
    nodes.push({
      name: String(p.name || `node_${idx}`),
      mesh: meshIdx,
      translation: posArr,
      scale: scaleArr
    });
  });

  const gltfJson = {
    asset: { version: '2.0', generator: 'Egret Wing Omni Primary-Brain 3D Compiler' },
    scene: 0,
    scenes: [{ name: 'WingScene', nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }]
  };

  const jsonBytes = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonChunkData = jsonPad > 0 ? Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]) : jsonBytes;

  const binChunkData = Buffer.concat(binChunks);
  const totalLength = 12 + 8 + jsonChunkData.length + 8 + binChunkData.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4); // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(jsonChunkData.length, 0);
  jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binChunkData.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonChunkHeader, jsonChunkData, binChunkHeader, binChunkData]);
}

function build4PoseAnimatedSvgFrames(slotId, label, prompt = '') {
  const lower = `${slotId} ${label} ${prompt}`.toLowerCase();
  let primary = '#38bdf8',
    accent = '#fde047',
    deep = '#0f172a';
  if (/moon|月|gold|灯|bell|钟/.test(lower)) {
    primary = '#facc15';
    accent = '#fef08a';
    deep = '#422006';
  } else if (/seal|海豹|penguin/.test(lower)) {
    primary = '#cbd5e1';
    accent = '#fb7185';
    deep = '#1e293b';
  } else if (/beast|河灵|怪|dragon|蛟/.test(lower)) {
    primary = '#2dd4bf';
    accent = '#99f6e4';
    deep = '#042f2e';
  } else if (/boat|ferry|船|潜艇|sub/.test(lower)) {
    primary = '#22d3ee';
    accent = '#fde68a';
    deep = '#164e63';
  }

  const makeFrame = poseIdx => {
    const dy = poseIdx === 1 ? 6 : poseIdx === 3 ? -8 : 0;
    const tilt = poseIdx === 2 ? 13 : poseIdx === 3 ? -4 : 0;
    const eyeH = poseIdx === 1 ? 2.2 : 9;
    const auraR = poseIdx === 3 ? 120 : 104;
    const speedLines =
      poseIdx === 2
        ? `<line x1="16" y1="88" x2="72" y2="88" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity="0.85"/>
         <line x1="8" y1="132" x2="64" y2="132" stroke="${primary}" stroke-width="6" stroke-linecap="round" opacity="0.9"/>
         <line x1="22" y1="176" x2="76" y2="176" stroke="${accent}" stroke-width="4" stroke-linecap="round" opacity="0.75"/>`
        : '';
    const actionBurst =
      poseIdx === 3
        ? `<circle cx="128" cy="120" r="112" fill="none" stroke="${accent}" stroke-width="7" stroke-dasharray="18 10"/>
         <polygon points="128,8 144,48 188,48 152,74 166,116 128,90 90,116 104,74 68,48 112,48" fill="${accent}" opacity="0.42"/>`
        : '';
    const leftWingY = poseIdx === 1 ? 146 : poseIdx === 2 ? 156 : poseIdx === 3 ? 98 : 138;
    const rightWingY = poseIdx === 1 ? 146 : poseIdx === 2 ? 122 : poseIdx === 3 ? 98 : 138;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="g${poseIdx}" cx="50%" cy="46%" r="50%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.88"/>
      <stop offset="58%" stop-color="${primary}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${primary}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="b${poseIdx}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="62%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="${deep}"/>
    </linearGradient>
  </defs>
  <circle cx="128" cy="128" r="${auraR}" fill="url(#g${poseIdx})"/>
  ${speedLines}
  ${actionBurst}
  <g transform="translate(128,${128 + dy}) rotate(${tilt}) translate(-128,-128)">
    <ellipse cx="52" cy="${leftWingY}" rx="26" ry="13" fill="${primary}" stroke="${accent}" stroke-width="3"/>
    <ellipse cx="204" cy="${rightWingY}" rx="26" ry="13" fill="${primary}" stroke="${accent}" stroke-width="3"/>
    <polygon points="128,32 194,98 170,204 86,204 62,98" fill="url(#b${poseIdx})" stroke="${accent}" stroke-width="5" stroke-linejoin="round"/>
    <ellipse cx="102" cy="112" rx="8.5" ry="${eyeH}" fill="#090d1a"/>
    <ellipse cx="154" cy="112" rx="8.5" ry="${eyeH}" fill="#090d1a"/>
    ${poseIdx !== 1 ? '<circle cx="99" cy="109" r="3.2" fill="#ffffff"/><circle cx="151" cy="109" r="3.2" fill="#ffffff"/>' : ''}
    <circle cx="128" cy="${poseIdx === 3 ? 58 : 68}" r="${poseIdx === 3 ? 18 : 13}" fill="${accent}"/>
  </g>
</svg>`;
  };

  return [makeFrame(0), makeFrame(1), makeFrame(2), makeFrame(3)];
}

function build4FrameContactStripSvg(framesSvg = []) {
  const inner = framesSvg
    .slice(0, 4)
    .map((f, idx) => {
      const body = f.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
      return `<g transform="translate(${idx * 128}, 0) scale(0.5)">${body}</g>`;
    })
    .join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="128" viewBox="0 0 512 128">
  <rect width="512" height="128" rx="10" fill="#070b14"/>
  ${inner}
  <text x="64" y="122" text-anchor="middle" fill="#94a3b8" font-size="10">待机1</text>
  <text x="192" y="122" text-anchor="middle" fill="#94a3b8" font-size="10">呼吸2</text>
  <text x="320" y="122" text-anchor="middle" fill="#67e8f9" font-size="10">疾跑冲刺</text>
  <text x="448" y="122" text-anchor="middle" fill="#fde047" font-size="10">战技爆发</text>
</svg>`;
}
