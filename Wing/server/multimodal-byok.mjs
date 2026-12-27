// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing BYOK Cloud Multimodal Hub (Expanded Multi-Provider & Full Model Switching Edition)
 *
 * Supported Ecosystems:
 *  - Code & Multimodal Vision Brains (6):
 *      Google Gemini · Anthropic Claude · OpenAI · DeepSeek · Alibaba Bailian Qwen · ByteDance Volcano Engine Doubao
 *  - 2D Game Sprites, Concept Art & Whole Game Screens (5):
 *      Google Gemini (Nano Banana 3) · OpenAI (gpt-image 2.5 / 2.6) · FAL.ai (FLUX / Recraft)
 *      · Alibaba Tongyi Wanxiang (Wan 2.7) · ByteDance Jimeng (Seedream 5.5)
 *  - 3D Mesh / GLB Modeling (4):
 *      Tripo 3D · Tencent Hunyuan 3D · Meshy AI · Hyper3D Rodin
 *  - Game SFX, Voice & BGM Music (2 + Studio WAV Synth):
 *      ElevenLabs (Sound Effects v3 / Eleven v4 TTS / Music v2.5) · MiniMax (Speech 2.8 / music for its earlier users)
 *
 * The interfaces and models are those each service's documentation gave on 6 December 2026; settings an earlier Wing
 * saved that name what a service retired are read as their successors (`withoutRetiredSettings`).
 *
 * Keys are stored strictly locally in ~/.egret-wing/providers.local.json and masked in UI responses.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync } from 'fflate';
import { getUserWingHome } from './memory-engine.mjs';
import { pictureHeader } from './build-film.mjs';
import { throwIfStopped } from './build-jobs.mjs';
import { readJsonChecked, writeJsonDurable } from './durable-file.mjs';
import { AGENT_EFFORTS, AGENT_PHASES, agentChoice, agentModels, savedAgentChoices } from './agent-models.mjs';
import { CODEX_SANDBOX_MODES, DEFAULT_STALL_MINUTES, codexSandboxMode } from './agent-environment.mjs';
import { isModelCli, makeCliModel, modelCliPresence } from './model-cli.mjs';
import { compileParametricModel, modelDesignRequest } from './parametric-model.mjs';
export { settleParametricParts } from './parametric-model.mjs';
import { CONSISTENCY_REVIEW_MODES, consistencyMode } from './game-quality.mjs';
import { heroRounds } from './model-heroes.mjs';
import { MODELS_MADE_AT_ONCE } from './studio-replies.mjs';

export const PROVIDER_CATALOG = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    icon: '✨',
    subtitle: '文本架构 · 多模态视觉理解 · Nano Banana 生图',
    categories: ['brain', 'image'],
    envVar: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    textModels: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（推荐：日常编码与智能体）' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon（最强推理）' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon（快速完成复杂编码）' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash（快速多模态）' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（大批量、低成本）' }
    ],
    imageModels: [
      { id: 'gemini-nano-banana-3', label: 'Nano Banana 3（推荐：透明背景角色与道具）' },
      { id: 'gemini-nano-banana-2.1', label: 'Nano Banana 2.1（角色与道具生图）' },
      { id: 'gemini-3-pro-image', label: 'Gemini 3 Pro Image（高精度原画与界面贴图）' },
      { id: 'gemini-3.1-flash-lite-image', label: 'Gemini 3.1 Flash-Lite Image（快速、低成本）' }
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
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5（推荐：长时间编码与智能体）' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5（高效编码）' },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2（最强）' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5（快速、低成本）' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI',
    icon: '🎨',
    subtitle: 'GPT-6 推理大脑 · gpt-image 原生透明通道精灵',
    categories: ['brain', 'image'],
    envVar: 'OPENAI_API_KEY',
    defaultBaseUrl: 'https://api.openai.com/v1',
    textModels: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol（推荐：编码与智能体）' },
      { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra（旗舰：复杂推理与编码）' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra（上一代深度推理）' },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra（均衡）' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna（快速、低成本）' }
    ],
    imageModels: [
      { id: 'gpt-image-2.5-flare', label: 'gpt-image-2.5 Flare（推荐：透明背景游戏精灵）' },
      { id: 'gpt-image-2.5-sunburst', label: 'gpt-image-2.5 Sunburst（透明背景，更精细）' },
      { id: 'gpt-image-2.6-flare', label: 'gpt-image-2.6 Flare（最新，快速）' },
      { id: 'gpt-image-2.6-sunburst', label: 'gpt-image-2.6 Sunburst（最新，精细）' }
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    icon: '🐋',
    subtitle: '国产高性价比代码生成与深度推理',
    categories: ['brain'],
    envVar: 'DEEPSEEK_API_KEY',
    defaultBaseUrl: 'https://api.deepseek.com',
    textModels: [
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro（推荐：代码生成）' },
      { id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash 1214（快速，默认带思考）' }
    ]
  },
  {
    id: 'qwen',
    name: '阿里百炼 · 通义千问 & 万相',
    icon: '☁️',
    subtitle: '单 Key 贯通通义千问代码与视觉、通义万相 2D 原画',
    categories: ['brain', 'image'],
    envVar: 'DASHSCOPE_API_KEY',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultImageBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    textModels: [
      { id: 'qwen4-max', label: 'Qwen4-Max（推荐：代码与复杂推理，可看图）' },
      { id: 'qwen3.7-plus', label: 'Qwen3.7-Plus（均衡，可看图）' },
      { id: 'qwen3.8-flash', label: 'Qwen3.8-Flash（快速、低成本，可看图）' }
    ],
    imageModels: [
      { id: 'wan2.7-image-pro', label: '通义万相 2.7 Pro（推荐：高精细角色与场景）' },
      { id: 'wan2.7-image', label: '通义万相 2.7（游戏原画）' }
    ]
  },
  {
    id: 'doubao',
    name: '字节火山方舟 · 豆包 & 即梦',
    icon: '🌋',
    subtitle: '单 Key 贯通豆包 Seed 2.1 多模态大脑与即梦同源 Seedream 5.5 生图（支持 ep- 接入点）',
    categories: ['brain', 'image'],
    envVar: 'ARK_API_KEY',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    textModels: [
      { id: 'doubao-seed-2-1-pro-260915', label: '豆包 Seed 2.1 Pro（推荐：多模态全能）' },
      { id: 'doubao-seed-2-2-turbo-261215', label: '豆包 Seed 2.2 Turbo（最新，快速）' },
      { id: 'doubao-seed-2-1-turbo-260628', label: '豆包 Seed 2.1 Turbo（快速）' },
      { id: 'doubao-seed-2-1-lite-260915', label: '豆包 Seed 2.1 Lite（低成本）' }
    ],
    imageModels: [{ id: 'doubao-seedream-5-5-261028', label: '即梦 Seedream 5.5 文生图（中英双语角色原画）' }]
  },
  {
    id: 'fal',
    name: 'FAL.ai · Flux & Recraft 精灵工坊',
    icon: '🖌️',
    subtitle: '全球热门独立游戏美术源：Recraft 图标贴图 & FLUX 原画',
    categories: ['image'],
    envVar: 'FAL_KEY',
    defaultBaseUrl: 'https://fal.run',
    imageModels: [
      { id: 'fal-ai/recraft/v4.1/text-to-image', label: 'Recraft V4.1（推荐：游戏 UI 徽章与道具）' },
      { id: 'fal-ai/recraft/v3/text-to-image', label: 'Recraft V3（数字插画风格）' },
      { id: 'blackforestlabs/flux-3.1/text-to-image', label: 'FLUX 3.1（Black Forest Labs 最新原画）' },
      { id: 'fal-ai/flux-2-flex', label: 'FLUX.2 Flex（新一代原画）' },
      { id: 'fal-ai/flux-pro/v1.1', label: 'FLUX 1.1 Pro（商业概念原画）' },
      { id: 'fal-ai/flux/schnell', label: 'FLUX.1 Schnell（极速草图）' }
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
      { id: 'P2-20260801', label: 'Tripo P2（游戏资产：原生四边面低模，实时渲染）' },
      { id: 'P1-20260311', label: 'Tripo P1（最低面数，适合手游）' },
      { id: 'v3.0-20250812', label: 'Tripo v3.0（稳定版）' }
    ]
  },
  {
    id: 'hunyuan3d',
    name: '腾讯混元 3D (Hunyuan 3D)',
    icon: '🐉',
    subtitle: '国产旗舰 3D 生成：国风建筑、Q 版角色与 PBR 道具 GLB',
    categories: ['model3d'],
    envVar: 'TENCENTCLOUD_SECRET_ID',
    keyHint: '腾讯云 API 密钥 SecretId:SecretKey（中间用英文冒号）',
    defaultBaseUrl: 'https://ai3d.tencentcloudapi.com',
    model3dList: [
      { id: 'rapid', label: '混元生3D 极速版（直接出 GLB）' },
      { id: '3.1', label: '混元生3D 专业版 3.1（高精度）' },
      { id: '3.0', label: '混元生3D 专业版 3.0' }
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
      { id: 'meshy-7.1', label: 'Meshy-7.1（上一代，GLB 文件更小）' },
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
    defaultBaseUrl: 'https://api.hyper3d.com/api/v2',
    model3dList: [
      { id: 'Gen-2.5-Low', label: 'Rodin Gen-2.5 Low（基础权限可用）' },
      { id: 'Gen-2.5-Medium', label: 'Rodin Gen-2.5 Medium（需完整权限）' },
      { id: 'Gen-2.5-High', label: 'Rodin Gen-2.5 High（需完整权限）' },
      { id: 'Gen-2.5-Extreme-Low', label: 'Rodin Gen-2.5 Extreme Low（最快，基础权限可用）' },
      { id: 'Gen-2.5-Extreme-High', label: 'Rodin Gen-2.5 Extreme High（需完整权限，每个多 0.5 点）' },
      { id: 'Gen-2.5-Max', label: 'Rodin Gen-2.5 Max（需完整权限，面数上限最高）' }
    ]
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs 音效与配音',
    icon: '🔊',
    subtitle: '一句话直接生成游戏 SFX 音效、多语种 NPC 配音与背景音乐',
    categories: ['audio'],
    envVar: 'ELEVENLABS_API_KEY',
    defaultBaseUrl: 'https://api.elevenlabs.io/v1',
    audioModels: [
      {
        id: 'eleven_v4',
        label: 'Eleven v4（推荐：中文与 90 多种语言的角色配音；音效用 Sound Effects v3，配乐用 Music v2.5）'
      },
      { id: 'eleven_v4_turbo', label: 'Eleven v4 Turbo（低延迟配音）' },
      { id: 'eleven_v3', label: 'Eleven v3（上一代配音模型）' },
      { id: 'eleven_flash_v2_5', label: 'Flash v2.5（超低延迟旁白）' }
    ]
  },
  {
    id: 'minimax',
    name: 'MiniMax 海螺语音与配乐',
    icon: '🎵',
    subtitle: '国产超拟真角色语音合成 Speech 2.8（音乐生成仅对老付费用户开放）',
    categories: ['audio'],
    envVar: 'MINIMAX_API_KEY',
    defaultBaseUrl: 'https://api.minimax.cn/v1',
    audioModels: [
      { id: 'speech-2.8-hd', label: 'Speech 2.8 HD（推荐：高表现力国语配音）' },
      { id: 'speech-2.8-turbo', label: 'Speech 2.8 Turbo（快速剧情语音）' }
    ]
  }
];

const CATALOG_MAP = new Map(PROVIDER_CATALOG.map(item => [item.id, item]));
// Use the same automatic order for the panel, the service badge and batch generation.
const SLOT_MODEL_PROVIDERS = ['tripo', 'meshy', 'hunyuan3d', 'rodin'];

function slotModelChoice(cfg, override) {
  const chosen = override && override !== 'auto' ? override : cfg.preferred3dProvider;
  return chosen && chosen !== 'auto' ? chosen : SLOT_MODEL_PROVIDERS.find(id => cfg[id]?.apiKey);
}

function slotModelHint(cfg, primary, writer) {
  const route = slotModelChoice(cfg);
  const missing = { badge: '待配置', detail: '指定的建模服务或主模型不可用，请检查 AI 中心。' };
  if (SLOT_MODEL_PROVIDERS.includes(route)) {
    if (!cfg[route]?.apiKey) return missing;
    const name = CATALOG_MAP.get(route).name;
    return cfg.autoFill3dModels === true
      ? {
          badge: '3D 服务 · 自动生成',
          detail: `3D 游戏做好或改完后，自动用 ${name} 生成最多 ${MODELS_MADE_AT_ONCE} 个模型。`
        }
      : { badge: '3D 服务 · 逐个生成', detail: `在美术面板逐个点「生成 3D 模型」，由 ${name} 按描述生成。` };
  }
  if (isModelCli(route)) return { badge: '建模服务 CLI', detail: `在美术面板用 ${route} 逐个生成模型。` };
  const local = writer?.kind === 'local-cli';
  const available = local
    ? ['codex', 'claude'].includes(writer.id)
    : primary &&
      (cfg.preferredBrain === primary ||
        (cfg.preferredBrain === 'auto' && (!cfg.preferredCli || cfg.preferredCli === 'auto')));
  if (route === 'agent' || route === 'agent-model' || (!route && (writer || cfg.preferredBrain === 'local-cli'))) {
    return available
      ? { preview: true, badge: 'Agent 建模', detail: `在美术面板用 ${writer.name} 设计静态 GLB，预览后再应用。` }
      : { ...missing, preview: true };
  }
  if (
    (route && route !== 'primary-brain') ||
    (!primary && route === 'primary-brain') ||
    (cfg.preferredBrain && !['auto', 'builtin-synth', primary].includes(cfg.preferredBrain))
  )
    return missing;
  return primary
    ? {
        badge: '主模型建模',
        detail: `由 ${CATALOG_MAP.get(primary).name} 设计曲面、部件和材质，Wing 在本地编译静态 GLB。`
      }
    : { badge: '内置示意模型', detail: '未连接建模服务或主模型，仅为空槽位生成示意模型。' };
}

/** The version of Anthropic's API Wing speaks: the latest its documentation listed on 6 December 2026. */
const ANTHROPIC_VERSION = '2026-10-21';

/** The version of Tencent Cloud's ai3d API, and the region it is offered in. */
const TENCENT_AI3D = { service: 'ai3d', version: '2025-05-13', region: 'ap-guangzhou' };

/**
 * The headers of a Tencent Cloud API 3.0 call, signed by TC3-HMAC-SHA256 as its documentation gives it: the canonical
 * request of the method, path `/`, the content type, host and action, and the hash of the body; the string to sign of
 * the time, the date's credential scope and the canonical request's hash; and a key derived from the secret through
 * the date, the service and `tc3_request`.
 */
export function tencentSignedHeaders({ secretId, secretKey, host, action, body, timestamp, service, version, region }) {
  const sha256 = text => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
  const hmac = (key, text) => crypto.createHmac('sha256', key).update(text, 'utf8').digest();
  const contentType = 'application/json; charset=utf-8';
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonical = [
    'POST',
    '/',
    '',
    `content-type:${contentType}\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`,
    signedHeaders,
    sha256(body)
  ].join('\n');
  const scope = `${date}/${service}/tc3_request`;
  const toSign = ['TC3-HMAC-SHA256', String(timestamp), scope, sha256(canonical)].join('\n');
  const signing = hmac(hmac(hmac(`TC3${secretKey}`, date), service), 'tc3_request');
  const signature = crypto.createHmac('sha256', signing).update(toSign, 'utf8').digest('hex');
  return {
    Authorization: `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'Content-Type': contentType,
    Host: host,
    'X-TC-Action': action,
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Version': version,
    'X-TC-Region': region
  };
}

/**
 * Calls an action of Tencent's ai3d API with secrets kept as one key, `SecretId:SecretKey`, and resolves with its
 * reply, `{ Response: { …, Error? } }`. Throws for a key that is not two secrets, or a reply that is not JSON.
 */
async function tencentAi3d({ baseUrl, apiKey, action, body }) {
  const [secretId, ...rest] = String(apiKey || '').split(':');
  const secretKey = rest.join(':');
  if (!secretId || !secretKey) throw new Error('腾讯云的密钥要写成 SecretId:SecretKey');
  const url = new URL(baseUrl);
  const payload = JSON.stringify(body);
  const headers = tencentSignedHeaders({
    secretId: secretId.trim(),
    secretKey: secretKey.trim(),
    host: url.host,
    action,
    body: payload,
    timestamp: Math.floor(Date.now() / 1000),
    ...TENCENT_AI3D
  });
  // `fetch` sets the host itself from the address it is given.
  delete headers.Host;
  const res = await reach('腾讯云', url.origin + '/', { method: 'POST', headers, body: payload });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`腾讯云的回复不是 JSON（HTTP ${res.status}）：${text.slice(0, 120)}`);
  }
}

/**
 * The voice of MiniMax's system voices that a line's description fits: a woman's or a man's, young or older, Mandarin
 * for a line in Chinese characters and English otherwise. Both platforms list these Mandarin voices and English ones
 * (read on 18 December 2026), except the international list's narrator, which the Chinese list (`china`) lacks.
 */
export function minimaxVoice(description = '', line = '', { china = false } = {}) {
  const said = String(description).toLowerCase();
  const woman = /女|姑娘|少女|夫人|娘|婆|妈|姐|妹|woman|girl|lady|female|she\b/.test(said);
  const young = /少年|少女|男孩|女孩|小|young|boy|girl|teen|child/.test(said);
  const old = /老|长者|爷|婆|old|elder|grand/.test(said);
  if (!/[一-鿿]/.test(String(line))) {
    if (woman) return 'English_Graceful_Lady';
    if (old) return 'English_Gentle-voiced_man';
    return china ? 'English_Diligent_Man' : 'English_expressive_narrator';
  }
  if (woman) return young ? 'Chinese (Mandarin)_Warm_Girl' : 'Chinese (Mandarin)_Sweet_Lady';
  if (old) return 'Chinese (Mandarin)_Gentleman';
  return young ? 'Chinese (Mandarin)_Gentle_Youth' : 'Chinese (Mandarin)_Male_Announcer';
}

/** The GLB a downloaded model is: itself, or the first `.glb` of a zip a service packs its files in. */
export function glbOf(bytes) {
  if (bytes.length >= 4 && bytes.toString('latin1', 0, 4) === 'glTF') return bytes;
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(new Uint8Array(bytes));
    const name = Object.keys(files).find(file => /\.glb$/i.test(file));
    if (name) return Buffer.from(files[name]);
    throw new Error('模型压缩包里没有 GLB 文件');
  }
  return bytes;
}

/** Whether the model `model` of a service that writes is shown the pictures of a request. */
function modelSeesPictures(provider, model) {
  // Qwen's current Max, Plus and Flash see pictures, its coders and reasoners do not; Doubao's Seed models do.
  return (
    ['gemini', 'claude', 'openai'].includes(provider) ||
    (provider === 'qwen' && !/coder|qwq|math/i.test(model)) ||
    (provider === 'doubao' && /seed|vision/i.test(model))
  );
}

/** The services that draw pictures, in the order they are tried while the creator has picked none. */
const PICTURE_PROVIDERS = ['openai', 'gemini', 'fal', 'doubao', 'qwen'];

/** The picture service picked for one request, or else in AI Center: its id, `auto`, or `procedural-hd` for none. */
function pictureChoice(cfg, override) {
  return override && override !== 'auto' ? override : cfg.preferredImageProvider;
}

/** The services a picture is asked of, one after another: the one picked, if it has a key, or every one that has. */
function pictureProviders(cfg, chosen) {
  if (chosen === 'procedural-hd') return [];
  if (PICTURE_PROVIDERS.includes(chosen) && cfg[chosen]?.apiKey) return [chosen];
  return PICTURE_PROVIDERS.filter(id => cfg[id]?.apiKey);
}

/**
 * How a sprite is asked of each service: a square picture of one subject, on a transparent background where the model
 * draws one (`clear`) and on a clean dark one elsewhere. Each request for it is sent once (`tries`).
 */
const SPRITE_PICTURE = {
  background: 'transparent',
  tries: 1,
  openai: {
    size: '1024x1024',
    words: (prompt, clear) =>
      clear
        ? `${prompt}. Clean 2D game sprite asset, crisp silhouette, high contrast, centered.`
        : `${prompt}. Clean 2D game sprite asset on clean dark background, centered.`
  },
  gemini: {
    ratio: '1:1',
    words: (prompt, clear) =>
      `Generate a high-craft game sprite illustration on ${
        clear ? 'a transparent background' : 'dark clean background'
      }: ${prompt}`
  },
  fal: {
    size: 'square_hd',
    ratio: '1:1',
    words: prompt => `${prompt}, game asset icon sprite, centered, clean silhouette`
  },
  doubao: {
    size: '1024x1024',
    words: prompt => `${prompt}，高品质2D游戏角色/道具独立贴图，主体居中，轮廓清晰`
  },
  qwen: {
    size: '1024*1024',
    wanxSize: '1024*1024',
    polls: 50,
    words: prompt => `${prompt}，精美游戏精灵资产设定，干净深色背景，主体居中`
  }
};

/**
 * How a whole screen of a game is asked of each service, on its side or upright (`portrait`): opaque, and in the size
 * nearest 16:9 or 9:16 that the service's documentation takes, as read on 22 December 2026:
 * - OpenAI (developers.openai.com/api/docs/guides/image-generation): gpt-image 2.5 and 2.6 take edges that are
 *   multiples of 16, as in the guide's own 1536x864; the standard 1536x1024 is only 3:2.
 * - Gemini (ai.google.dev/api/generate-content): `imageConfig.aspectRatio` takes 16:9 and 9:16.
 * - fal (fal.ai/models/<model>/llms.txt): `image_size` takes `landscape_16_9` and `portrait_16_9`, and FLUX 3.1's
 *   `aspect_ratio` 16:9 and 9:16. Recraft V3 refuses a description of over 1000 characters.
 * - Volcano Ark (docs.volcengine.com/docs/ark/image-generation-api): 2048x1152 and 1152x2048 are the 16:9 and 9:16 it
 *   lists for Seedream 5.5 and 5.0, and in the range of 4.0, which an endpoint may serve.
 * - Alibaba (help.aliyun.com/zh/model-studio/text-to-image): 1696*960 and 960*1696 are the 16:9 and 9:16 it lists for
 *   Wan, and in the range of Wan 2.7, which draws a square when the size is only `1K` or `2K`; the older Wanx takes
 *   edges of 512 to 1440. It suggests giving a task two minutes.
 * Nothing stands in for a screen, so one that a service has taken up is asked for up to three times (`tries`) when a
 * request for it goes astray.
 */
function screenPicture(portrait) {
  const english = prompt =>
    `Generate one whole screen of a game in the middle of play, ${
      portrait ? 'portrait 9:16' : 'landscape 16:9'
    }, filling the picture from edge to edge: no border, no device around it, no watermark.\n\n${prompt}`;
  const chinese = prompt =>
    `生成一整屏游戏画面，正在玩的样子，${
      portrait ? '竖向 9:16' : '横向 16:9'
    }，铺满整幅：不要边框，不要设备外壳，不要水印。\n\n${prompt}`;
  return {
    background: 'opaque',
    tries: 3,
    openai: { size: portrait ? '864x1536' : '1536x864', words: english },
    gemini: { ratio: portrait ? '9:16' : '16:9', words: english },
    fal: {
      size: portrait ? 'portrait_16_9' : 'landscape_16_9',
      ratio: portrait ? '9:16' : '16:9',
      recraftV3Limit: 1000,
      words: english
    },
    doubao: { size: portrait ? '1152x2048' : '2048x1152', words: chinese },
    qwen: {
      size: portrait ? '960*1696' : '1696*960',
      wanxSize: portrait ? '720*1280' : '1280*720',
      polls: 100,
      words: chinese
    }
  };
}

/**
 * What a service says of a request it did not serve, for the creator to read: on one line, cut short, and with the key
 * it was asked with masked, as Google names a key it has suspended.
 */
function quoted(said, key) {
  const secret = key.trim();
  return String(said)
    .replace(/\s+/g, ' ')
    .trim()
    .replaceAll(secret, () => maskSecret(secret))
    .slice(0, 180);
}

/**
 * What a service's reply says is wrong: OpenAI, Claude, Gemini and Volcano Ark say it in `error.message`, DashScope in
 * `message`, fal in `detail`, as a text or as a list of `msg`, and ElevenLabs in `detail.message`. A gateway may say it
 * in `error` itself.
 */
function problemIn({ error, message, detail }) {
  const problems = Array.isArray(detail) ? detail.map(each => each?.msg).join('; ') : (detail?.message ?? detail);
  return [error?.message, message, error, problems].find(each => typeof each === 'string' && each);
}

/** What is wrong by a reply that came as an answer: a gateway may so pass on what the service behind it refused. */
const refusedIn = data => (data?.error ? problemIn(data) : undefined);

/** Why a service refused a request, from its reply. */
async function refusalOf(res, key) {
  const text = await res.text().catch(() => '');
  let said;
  try {
    said = problemIn(JSON.parse(text)) || text;
  } catch {
    // Not JSON, as a page from a proxy on the way is: only its words are passed on.
    said = text.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ');
  }
  said = quoted(said, key);
  return `HTTP ${res.status}${said && `：${said}`}`;
}

/** What `fetch` gives up with once a service it reached has said nothing for five minutes. */
const NO_ANSWER = ['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'];

/**
 * Why a request brought no answer, in words that may go on to the creator's page and into its file, to stand after the
 * name of the service. `fetch` gives the reason as the cause of its error. An error without one is of a request that
 * could not be made, and its message may repeat the key, or the address with a password in it: it is not passed on.
 */
function unansweredWhy(error) {
  if (error instanceof SyntaxError) return '的回复不是 JSON，请检查网关地址';
  const why = error?.cause?.code || error?.cause?.message;
  if (NO_ANSWER.includes(why)) return '等了 5 分钟没有回应';
  return why
    ? `连不上它的服务器（${why}），请检查网络、代理和网关地址`
    : '请求发不出去，请检查「AI 模型中心」里填的密钥和网关地址';
}

/** What `fetch` resolves with for a request to a service, `name` to the creator, who may read why it brought none. */
async function reach(name, url, options) {
  try {
    return await fetch(url, options);
  } catch (error) {
    throw new Error(`${name} ${unansweredWhy(error)}`);
  }
}

/**
 * What a service, `name` to the creator, answers to a request made with `key`, read as JSON. Throws in words they may
 * read why it refused the request or did not answer it; one that was stopped by its `signal` throws what `fetch` does.
 */
async function answerOf(name, key, url, options) {
  let problem;
  try {
    const res = await fetch(url, options);
    if (res.ok) {
      const data = await res.json();
      const refused = refusedIn(data);
      if (!refused) return data;
      problem = `没有给出结果：${quoted(refused, key)}`;
    } else problem = await refusalOf(res, key);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    problem = unansweredWhy(error);
  }
  throw new Error(`${name} ${problem}`);
}

/**
 * A service that draws pictures, with the model its settings name: its `name`, and `draw(prompt, picture)`, where
 * `picture` is how that kind of picture is asked of each service (`SPRITE_PICTURE`, `screenPicture`). It resolves with
 * `{ bytes, ext }`, or with `{ refused }`, why the service gave none; a request that does not reach the service, or an
 * answer that is not JSON, throws.
 */
function pictureService(id, entry) {
  const base = entry.baseUrl.replace(/\/$/, '');
  const ask = (url, headers, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  const pause = () => new Promise(r => setTimeout(r, 1200));
  // Asks for what a service has of a picture it took up: how its task stands, or the file. The picture is paid for by
  // then, and asking for it draws no other, so a request that is lost on the way, or that the service is too busy for,
  // is sent again, up to `tries` times in all.
  const follow = async (url, options, tries, read) => {
    for (let left = tries - 1; ; left--) {
      try {
        const res = await fetch(url, options);
        if (!left || (res.status !== 429 && res.status < 500)) return await read(res);
      } catch (error) {
        if (!left) throw error;
      }
      await pause();
    }
  };
  const download = (url, ext, tries) =>
    follow(url, undefined, tries, async res => {
      if (!res.ok) return { refused: `画好的图片下载失败（HTTP ${res.status}）` };
      return { bytes: Buffer.from(await res.arrayBuffer()), ext };
    });
  const refusal = async res => ({ refused: await refusalOf(res, entry.apiKey) });
  const nothing = why => ({ refused: `没有给出图片${why ? `：${quoted(why, entry.apiKey)}` : ''}` });

  // 1. OpenAI's GPT image models, which answer in base64 by themselves; `response_format` was for the retired
  // DALL·E models. OpenAI documents a transparent background for gpt-image 2.5; with another model the sprite is
  // drawn on a clean dark background. An opaque one they all take.
  if (id === 'openai') {
    const model = entry.imageModel || 'gpt-image-2.5-flare';
    return {
      name: `OpenAI (${model})`,
      async draw(prompt, { background, openai: { size, words } }) {
        const takes = background === 'opaque' || /^gpt-image-2\.5/i.test(model);
        const res = await ask(
          `${base}/images/generations`,
          { Authorization: `Bearer ${entry.apiKey}` },
          { model, prompt: words(prompt, takes), size, ...(takes ? { background, output_format: 'png' } : {}) }
        );
        if (!res.ok) return refusal(res);
        const data = await res.json();
        const b64 = data?.data?.[0]?.b64_json;
        return b64 ? { bytes: Buffer.from(b64, 'base64'), ext: 'png' } : nothing(refusedIn(data));
      }
    };
  }

  // 2. Google Gemini's image models (Nano Banana) through generateContent; Imagen was shut down in 2025 and 2026.
  // Nano Banana 3, released on 8 December 2026, is the one that takes `imageConfig.background`: it draws the sprite
  // on a transparent background, as a PNG; the others draw it on a dark one. A model may answer an opaque picture
  // as a JPEG, which is kept as one.
  if (id === 'gemini') {
    const model = entry.imageModel || 'gemini-nano-banana-3';
    return {
      name: `Gemini (${model})`,
      async draw(prompt, { background, gemini: { ratio, words } }) {
        const takes = /^gemini-nano-banana-3(?:-|$)/i.test(model);
        const res = await ask(
          `${base}/models/${encodeURIComponent(model)}:generateContent`,
          { 'x-goog-api-key': entry.apiKey },
          {
            contents: [{ parts: [{ text: words(prompt, takes) }] }],
            generationConfig: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig: { aspectRatio: ratio, ...(takes ? { background: background.toUpperCase() } : {}) }
            }
          }
        );
        if (!res.ok) return refusal(res);
        const data = await res.json();
        const answer = data?.candidates?.[0];
        // A picture among the model's thoughts is a try at the composition, not its answer.
        const parts = (answer?.content?.parts || []).filter(part => !part.thought);
        const drawn = parts.find(part => part.inlineData?.data || part.inline_data?.data);
        const inline = drawn?.inlineData || drawn?.inline_data;
        if (!inline) {
          // Why is told in how the answer ended or in its words, or in the feedback when the prompt was blocked.
          const said = parts
            .map(part => part.text || '')
            .join(' ')
            .trim();
          const ended = answer?.finishReason === 'STOP' ? '' : answer?.finishReason;
          return nothing(answer?.finishMessage || said || data?.promptFeedback?.blockReason || ended);
        }
        const mime = String(inline.mimeType || inline.mime_type || '');
        const ext = /^image\/jpe?g$/i.test(mime) ? 'jpg' : /^image\/webp$/i.test(mime) ? 'webp' : 'png';
        return { bytes: Buffer.from(inline.data, 'base64'), ext };
      }
    };
  }

  // 3. FAL.ai: Recraft and FLUX.2 take `image_size`, and all answer `images[0].url`. Recraft V3 draws a realistic
  // image unless told otherwise; a game's picture is a digital illustration. FLUX 3 and 3.1, which Black Forest Labs
  // serves on fal under its own name, take `aspect_ratio` and `resolution` instead, and answer a JPEG unless asked
  // for a PNG.
  if (id === 'fal') {
    const model = (entry.imageModel || 'fal-ai/recraft/v4.1/text-to-image').replace(/^\/+/, '');
    const recraftV3 = /^fal-ai\/recraft(?:-v3|\/v3\/)/.test(model);
    const flux3 = /^blackforestlabs\/flux-3/.test(model);
    return {
      name: `FAL.ai (${model})`,
      async draw(prompt, { tries, fal: { size, ratio, recraftV3Limit, words } }) {
        const res = await ask(
          `${base}/${model}`,
          { Authorization: `Key ${entry.apiKey}` },
          {
            prompt: words(prompt).slice(0, recraftV3 ? recraftV3Limit : undefined),
            ...(flux3 ? { aspect_ratio: ratio, output_format: 'png' } : { image_size: size }),
            ...(recraftV3 ? { style: 'digital_illustration' } : {})
          }
        );
        if (!res.ok) return refusal(res);
        const data = await res.json();
        // A picture the safety checker of FLUX.1 flags comes back as a black one.
        if (data?.has_nsfw_concepts?.[0] === true) return nothing('内容没有通过它的安全检查');
        const url = data?.images?.[0]?.url;
        if (!url) return nothing();
        return download(url, url.includes('.svg') ? 'svg' : url.includes('.webp') ? 'webp' : 'png', tries);
      }
    };
  }

  // 4. ByteDance Jimeng / Volcano Ark Seedream 5.5, which marks its pictures "AI 生成" unless told not to. Seedream
  // 5.5 draws a sprite on a transparent background as a PNG (`background`, `output_format`); Seedream 5.0, which an
  // endpoint (`ep-`) may serve, draws no transparent picture from text, so an endpoint is asked without them.
  if (id === 'doubao') {
    const model = entry.imageModel || 'doubao-seedream-5-5-261028';
    return {
      name: `字节即梦 Seedream (${model})`,
      async draw(prompt, { background, tries, doubao: { size, words } }) {
        const takes = /^doubao-seedream-5-5(?:-|$)/i.test(model);
        const res = await ask(
          `${base}/images/generations`,
          { Authorization: `Bearer ${entry.apiKey}` },
          {
            model,
            prompt: words(prompt),
            size,
            ...(takes ? { background, output_format: 'png' } : {}),
            response_format: 'b64_json',
            watermark: false
          }
        );
        if (!res.ok) return refusal(res);
        const data = await res.json();
        const drawn = data?.data?.[0];
        if (drawn?.b64_json) return { bytes: Buffer.from(drawn.b64_json, 'base64'), ext: 'png' };
        if (drawn?.url) return download(drawn.url, 'png', tries);
        return nothing(refusedIn(data) || drawn?.error?.message);
      }
    };
  }

  // 5. Alibaba Tongyi Wanxiang 2.7: an asynchronous image generation, asked in messages, whose picture comes back
  // in the task's choices. Wanx 2.1, asked by prompt at text2image, retires in March 2027.
  const model = entry.imageModel || 'wan2.7-image-pro';
  const dashApiRoot = (entry.imageBaseUrl || 'https://dashscope.aliyuncs.com/api/v1').replace(/\/$/, '');
  const wanx = /^wanx/i.test(model);
  const key = { Authorization: `Bearer ${entry.apiKey}` };
  return {
    name: `阿里通义万相 (${model})`,
    async draw(prompt, { tries, qwen: { size, wanxSize, polls, words } }) {
      const text = words(prompt);
      const res = await ask(
        `${dashApiRoot}/services/aigc/${wanx ? 'text2image/image-synthesis' : 'image-generation/generation'}`,
        { ...key, 'X-DashScope-Async': 'enable' },
        wanx
          ? { model, input: { prompt: text }, parameters: { size: wanxSize, n: 1 } }
          : {
              model,
              input: { messages: [{ role: 'user', content: [{ text }] }] },
              parameters: { size, n: 1, watermark: false }
            }
      );
      if (!res.ok) return refusal(res);
      const submitted = await res.json();
      const taskId = submitted?.output?.task_id;
      if (!taskId) return nothing(submitted?.message);
      for (let attempt = 0; attempt < polls; attempt++) {
        await pause();
        const task = await follow(
          `${dashApiRoot}/tasks/${encodeURIComponent(taskId)}`,
          { headers: key },
          tries,
          pollRes => (pollRes.ok ? pollRes.json() : refusal(pollRes))
        );
        if (task?.refused) return task;
        const output = task?.output;
        if (output?.task_status === 'SUCCEEDED') {
          const content = output.choices?.[0]?.message?.content;
          const url =
            (Array.isArray(content) ? content.find(part => part?.image)?.image : null) || output.results?.[0]?.url;
          return url ? download(url, 'png', tries) : nothing(output.results?.[0]?.message);
        }
        if (['FAILED', 'CANCELED'].includes(output?.task_status)) {
          return nothing(output.message || task.message || output.task_status);
        }
      }
      return { refused: `等了 ${Math.round(polls * 1.2)} 秒还没有画完` };
    }
  };
}

/** Writes a picture into a game's `assets/` under a name of its own, and says where it lies and where it is served. */
function keepPicture(projectDir, name, { bytes, ext }) {
  const assetsDir = path.resolve(projectDir, 'assets');
  const filename = `${name}-${Date.now()}.${ext}`;
  // Joined, not resolved: a slot's id that is an absolute path would put the picture outside the game.
  const file = path.join(assetsDir, filename);
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(file, bytes);
  return { file, url: `/games-live/${path.basename(projectDir)}/assets/${filename}` };
}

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
    // 'auto' | 'agent' (the agent's models in code only) | 'tripo' | 'hunyuan3d' | 'meshy' | 'rodin' | 'tripo-cli' |
    // 'meshy-cli' (the service's own command-line tool, a slot at a time) | 'primary-brain'
    preferred3dProvider: 'auto',
    // Whether a cloud 3D service makes a game's empty model slots on its own once the game is built or changed. Each
    // model costs the creator credits and takes the place of one the code built, so it is off until they turn it on.
    autoFill3dModels: false,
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
 * Addresses and models a service retired, deprecated or set a shutdown date for, by provider, and what Wing uses in
 * their place, so that settings saved by an earlier Wing keep working: each model goes to the current one of its kind
 * (a flagship to the flagship, a fast one to the fast one). As each service's documentation stood on 18 December 2026:
 * - Gemini shut its 2.5 Pro and Flash on 1 December 2026 and routed Argon to Carbon on 15 December; it shut its Imagen
 *   models in 2025 and August 2026 and its 3 Pro Image preview in June 2026, and 2.5 Flash Image shuts by March 2027.
 * - Anthropic retired Sonnet 4 and Opus 4 in June 2026 and Sonnet 4.5 in November 2026, and retires Opus 4.5, by its
 *   dated name and its alias, on 22 January 2027; Haiku 4.5's date has passed.
 * - OpenAI shut o4-mini, gpt-image-1 and DALL·E 3, shut GPT-5, its mini, nano and pro, o3 and o3-pro on 11 December
 *   2026, and shuts GPT-4.1, GPT-4o and their minis on 14 January 2027 and GPT-5.1, 5.3 Codex and 5.4 nano in April
 *   2027.
 * - DeepSeek's `deepseek-flash` became V4.1 Flash 1214 on 14 December 2026; it retired `deepseek-chat` and
 *   `deepseek-reasoner` on 24 July 2026, and documents no `/v1` path.
 * - Alibaba took Qwen3-Coder-Plus, QwQ-Plus, Qwen-Max, Qwen-VL-Max and Flux-Merged offline, takes Qwen3.5-Plus
 *   offline on 19 January 2027, and retires Qwen-Plus, Qwen-Flash, Qwen3.5-Flash and Wanx 2.1 in March 2027.
 * - Volcengine's model list no longer has Seed 1.6, Doubao 1.5 or Seedream 3.0, and Seed 2.0 Pro reaches its end of
 *   service on 22 January 2027.
 * - fal names Recraft V3 `fal-ai/recraft/v3/text-to-image`.
 * - Tencent's 3D generation is its ai3d API, signed with a SecretId and SecretKey, of models 3.0 and 3.1 and a rapid
 *   job; the address Wing used is documented nowhere.
 * - Meshy's documented models no longer list Meshy-5 or 4; it makes no models with Meshy-7 after 31 December 2026 or
 *   Meshy-6 after 28 January 2027 and names Meshy-7.1 and Meshy-7.5 in their place; `latest` is Meshy-7.5, whose GLB
 *   files are often two or three times larger.
 * - Hyper3D moved Rodin to api.hyper3d.com, and its current tiers are Gen-2.5.
 * - ElevenLabs deprecated Sound Effects v2, which it removes on 1 March 2027, Music v1 (31 January 2027) and Turbo v2
 *   and v2.5; Eleven v4, which speaks Chinese among more than 90 languages, is its flagship.
 * - MiniMax documents its Chinese platform at api.minimax.cn, and its speech models up to 2.8.
 * - Tripo moved to its v3 API at another address, where `v2.5-20250123` was retired on 1 December 2026 and only v3
 *   tasks can be rigged.
 */
const RETIRED_SETTINGS = {
  gemini: {
    textModel: {
      'gemini-2.5-pro': 'gemini-4-hydrogen',
      'gemini-2.5-flash': 'gemini-3.8-flash',
      'gemini-3-flash-preview': 'gemini-3.8-flash',
      'gemini-4-argon': 'gemini-4-carbon'
    },
    imageModel: {
      'gemini-2.5-flash-image': 'gemini-nano-banana-2.1',
      'gemini-3-pro-image-preview': 'gemini-3-pro-image',
      'gemini-3.1-flash-image': 'gemini-nano-banana-2.1',
      'imagen-3.0-generate-002': 'gemini-nano-banana-2.1',
      'imagen-4.0-generate-001': 'gemini-nano-banana-2.1',
      'imagen-4.0-ultra-generate-001': 'gemini-3-pro-image',
      'imagen-4.0-fast-generate-001': 'gemini-3.1-flash-lite-image'
    }
  },
  claude: {
    textModel: {
      'claude-sonnet-4-20250514': 'claude-sonnet-5-5',
      'claude-opus-4-20250514': 'claude-opus-5-5',
      'claude-sonnet-4-5': 'claude-sonnet-5-5',
      'claude-sonnet-4-5-20250929': 'claude-sonnet-5-5',
      'claude-opus-4-5-20251101': 'claude-opus-5-5',
      'claude-opus-4-5': 'claude-opus-5-5',
      'claude-haiku-4-5': 'claude-haiku-5-5',
      'claude-haiku-4-5-20251001': 'claude-haiku-5-5'
    }
  },
  openai: {
    textModel: {
      'gpt-5': 'gpt-6.2-sol',
      'gpt-5-2025-08-07': 'gpt-6.2-sol',
      'gpt-5-mini': 'gpt-6.1-terra',
      'gpt-5-mini-2025-08-07': 'gpt-6.1-terra',
      'gpt-5-nano': 'gpt-6-luna',
      'gpt-5-nano-2025-08-07': 'gpt-6-luna',
      'gpt-5-pro': 'gpt-6.2-sol',
      'gpt-5-pro-2025-10-06': 'gpt-6.2-sol',
      'gpt-5.1': 'gpt-6.2-sol',
      'gpt-5.3-codex': 'gpt-6.2-sol',
      'gpt-5.4-nano': 'gpt-6-luna',
      'o3-pro': 'gpt-6.2-sol',
      'gpt-4o-mini': 'gpt-6-luna',
      'gpt-4.1-mini': 'gpt-6-luna',
      o3: 'gpt-6.2-sol',
      'o4-mini': 'gpt-6.1-terra',
      'gpt-4.1': 'gpt-6-luna',
      'gpt-4o': 'gpt-6-luna'
    },
    imageModel: {
      'gpt-image-1': 'gpt-image-2.5-flare',
      'gpt-image-1-mini': 'gpt-image-2.5-flare',
      'gpt-image-1.5': 'gpt-image-2.5-flare',
      'gpt-image-2': 'gpt-image-2.6-flare',
      'dall-e-3': 'gpt-image-2.5-sunburst',
      'dall-e-2': 'gpt-image-2.5-flare'
    }
  },
  deepseek: {
    baseUrl: { 'https://api.deepseek.com/v1': 'https://api.deepseek.com' },
    textModel: {
      'deepseek-chat': 'deepseek-flash',
      'deepseek-reasoner': 'deepseek-v4-pro',
      'deepseek-v4-flash': 'deepseek-flash'
    }
  },
  qwen: {
    textModel: {
      'qwen3-coder-plus': 'qwen4-max',
      'qwq-plus': 'qwen4-max',
      'qwen-max-latest': 'qwen4-max',
      'qwen-max': 'qwen4-max',
      'qwen-plus-latest': 'qwen3.7-plus',
      'qwen-plus': 'qwen3.7-plus',
      'qwen3.5-plus': 'qwen3.7-plus',
      'qwen-vl-max-latest': 'qwen3.7-plus',
      'qwen-vl-max': 'qwen3.7-plus',
      'qwen3-vl-plus': 'qwen3.7-plus',
      'qwen3-coder-flash': 'qwen3.8-flash',
      'qwen-flash': 'qwen3.8-flash',
      'qwen3.5-flash': 'qwen3.8-flash'
    },
    imageModel: {
      'wanx2.1-t2i-turbo': 'wan2.7-image',
      'wanx2.1-t2i-plus': 'wan2.7-image-pro',
      'flux-merged': 'wan2.7-image'
    }
  },
  doubao: {
    textModel: {
      'doubao-seed-1-6-250615': 'doubao-seed-2-1-pro-260915',
      'doubao-seed-1-6-thinking-250615': 'doubao-seed-2-1-pro-260915',
      'doubao-seed-1-6-flash-250615': 'doubao-seed-2-1-turbo-260628',
      'doubao-1-5-pro-32k-250115': 'doubao-seed-2-1-pro-260915',
      'doubao-1-5-vision-pro-32k-250115': 'doubao-seed-2-1-pro-260915',
      'doubao-seed-2-0-pro-260215': 'doubao-seed-2-1-pro-260915'
    },
    imageModel: {
      'doubao-seedream-3-0-t2i-250415': 'doubao-seedream-5-5-261028',
      'doubao-seededit-3-0-i2i-250628': 'doubao-seedream-5-5-261028'
    }
  },
  fal: { imageModel: { 'fal-ai/recraft-v3': 'fal-ai/recraft/v3/text-to-image' } },
  hunyuan3d: {
    baseUrl: { 'https://api.hunyuan.cloud.tencent.com/v1': 'https://ai3d.tencentcloudapi.com' },
    model3d: { 'hunyuan-3d-2.5': '3.1', 'hunyuan-3d-2.0-turbo': 'rapid', 'hunyuan-3d-2.0-mini': 'rapid' }
  },
  rodin: {
    baseUrl: { 'https://hyperhuman.deemos.com/api/v2': 'https://api.hyper3d.com/api/v2' },
    model3d: { 'Gen-2': 'Gen-2.5-Low', 'Gen-1.5-Sketch': 'Gen-2.5-Extreme-Low' }
  },
  elevenlabs: {
    audioModel: {
      eleven_text_to_sound_v2: 'eleven_v4',
      eleven_turbo_v2_5: 'eleven_flash_v2_5',
      eleven_turbo_v2: 'eleven_flash_v2'
    }
  },
  minimax: {
    baseUrl: { 'https://api.minimax.chat/v1': 'https://api.minimax.cn/v1' },
    audioModel: { 'speech-02-hd': 'speech-2.8-hd', 'speech-02-turbo': 'speech-2.8-turbo', 'music-01': 'speech-2.8-hd' }
  },
  tripo: {
    baseUrl: { 'https://api.tripo3d.ai/v2/openapi': 'https://openapi.tripo3d.ai/v3' },
    model3d: {
      'v2.5-20250123': 'v3.1-20260211',
      'Turbo-v1.0-20250506': 'v3.1-20260211',
      'v2.0-20240919': 'v3.1-20260211'
    }
  },
  meshy: { model3d: { 'meshy-5': 'latest', 'meshy-4': 'latest', 'meshy-6': 'meshy-7.5', 'meshy-7': 'meshy-7.1' } }
};

/**
 * The voice a game's lines are spoken in: Eldrin, which ElevenLabs names in place of George, one of its default voices.
 * Those expire on 31 December 2026, and accounts created since March 2026 never had them.
 */
const ELEVENLABS_VOICE = '6WwXjDDEMyNmFG95zycZ';

/**
 * The moves Wing asks a rigged figure for, as `wing.act` names them: idle, walk, attack, hit and die. Tripo takes its
 * presets in one task: `idle`, `walk`, `slash` for the attack and `jump`. Its `hurt` is left out: on 9 December 2026
 * it was a fall held on the ground for 13.9 seconds, which every hit played; a figure without a clip of a hit or a
 * death makes the move by itself in the runtime. Meshy takes moves of its library by number: 0 Idle, 30 Casual_Walk,
 * 4 Attack, 178 Hit_Reaction and 8 Dead, which name the clips of the file it makes. Read in Tripo's and Meshy's API
 * documentation on 6 December 2026.
 */
const TRIPO_BIPED_MOVES = ['preset:idle', 'preset:walk', 'preset:slash', 'preset:jump'];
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
  // Tencent Cloud signs with two secrets; Wing keeps them as one key, `SecretId:SecretKey`.
  if (spec.id === 'hunyuan3d') {
    const { TENCENTCLOUD_SECRET_ID: id, TENCENTCLOUD_SECRET_KEY: key } = process.env;
    return id && key ? `${id}:${key}` : '';
  }
  return process.env[spec.envVar] || '';
}

/**
 * Whether a model takes no sampling temperature: OpenAI's reasoning models and GPT-5 and GPT-6, which reject or are
 * told to omit it, and the thinking models of earlier names.
 */
function isReasoningNoTempModel(modelId = '') {
  return /^(o1|o3|o4|gpt-5|gpt-6|deepseek-reasoner|qwq)/i.test(String(modelId).trim());
}

/** What the key file holds for a provider: its own entry, or the one under `providers` of an older layout. */
const savedProvider = (saved, id) => saved[id] || saved.providers?.[id] || {};

export class MultimodalByokHub {
  constructor(homeDir) {
    this.configPath = path.join(getUserWingHome(homeDir), 'providers.local.json');
  }

  /**
   * What the key file holds, `{}` when there is none. A file that cannot be parsed is kept aside under a `.corrupt-`
   * name and reported, never read as the defaults that the next save would write over the creator's keys; a read that
   * keeps failing is an error.
   */
  #readSaved() {
    return readJsonChecked(this.configPath, {
      fallback: {},
      validate: value => !!value && typeof value === 'object' && !Array.isArray(value)
    }).value;
  }

  /**
   * The settings in use: what the key file holds over the defaults. A provider with no saved key uses the key of its
   * environment variable (`envVar`), read each time and never saved.
   */
  loadRawConfig() {
    const saved = this.#readSaved();
    const merged = {
      byokMode: saved.byokMode || DEFAULT_PROVIDERS.byokMode,
      preferredBrain: saved.preferredBrain || DEFAULT_PROVIDERS.preferredBrain,
      preferredCli: saved.preferredCli || DEFAULT_PROVIDERS.preferredCli,
      customCliPaths:
        saved.customCliPaths && typeof saved.customCliPaths === 'object' ? { ...saved.customCliPaths } : {},
      preferredImageProvider: saved.preferredImageProvider || DEFAULT_PROVIDERS.preferredImageProvider,
      preferred3dProvider: saved.preferred3dProvider || DEFAULT_PROVIDERS.preferred3dProvider,
      // Only a saved `true` lets Wing spend credits unasked. Settings from before this choice, or a value that is no
      // boolean, leave each model to the creator's click.
      autoFill3dModels: saved.autoFill3dModels === true,
      preferredAudioProvider: saved.preferredAudioProvider || DEFAULT_PROVIDERS.preferredAudioProvider,
      // Codex and Claude Code write a new game in a folder of their own unless this is false, and Wing playtests it
      // this many times (0 to 4) before showing it, letting it play itself this many seconds (0 to 60) each time.
      // With fresh sessions, each part of the work is a session of its own, handed on through the game's journal.
      studio: saved.studio !== false,
      ...(Number.isInteger(saved.studioReviewRounds) ? { studioReviewRounds: saved.studioReviewRounds } : {}),
      // How many times the models of a 3D game's heroes are judged and improved (0 to 2, `model-heroes.mjs`).
      ...(Number.isInteger(saved.studioHeroRounds) ? { studioHeroRounds: saved.studioHeroRounds } : {}),
      ...(Number.isInteger(saved.studioAutoplaySeconds) ? { studioAutoplaySeconds: saved.studioAutoplaySeconds } : {}),
      ...(typeof saved.studioFreshSessions === 'boolean' ? { studioFreshSessions: saved.studioFreshSessions } : {}),
      // How long a build may go without a heartbeat before its agent is ended (0: never), and the sandbox mode Wing
      // passes Codex on Windows (`auto` passes none).
      ...(Number.isInteger(saved.studioStallMinutes) ? { studioStallMinutes: saved.studioStallMinutes } : {}),
      ...(CODEX_SANDBOX_MODES.includes(saved.codexSandbox) ? { codexSandbox: saved.codexSandbox } : {}),
      // The model and effort of each phase, as AI Center saved them (`agentChoice`).
      ...(saved.studioAgents && typeof saved.studioAgents === 'object' ? { studioAgents: saved.studioAgents } : {}),
      // Whether a reviewer reads a whole game's documents, data and tests against its code (`game-quality.mjs`).
      ...(CONSISTENCY_REVIEW_MODES.includes(saved.studioConsistencyReview)
        ? { studioConsistencyReview: saved.studioConsistencyReview }
        : {})
    };

    for (const spec of PROVIDER_CATALOG) {
      const savedEntry = savedProvider(saved, spec.id);
      const defEntry = DEFAULT_PROVIDERS[spec.id];
      merged[spec.id] = withoutRetiredSettings(spec.id, {
        ...defEntry,
        ...savedEntry,
        baseUrl: String(savedEntry.baseUrl || defEntry.baseUrl).trim(),
        apiKey: savedEntry.apiKey || getEnvApiKey(spec) || ''
      });
    }
    return merged;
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
    const saved = this.#readSaved();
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
        // Where the key in use comes from: the key file (`saved`), the provider's environment variable (`env`), or none.
        keySource: savedProvider(saved, spec.id).apiKey ? 'saved' : p.apiKey ? 'env' : null,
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
    const modelService = this.pick3dProvider();
    const writers = this.listGameWriters(raw);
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
        model3d: slotModelHint(raw, mainId, writers[0]),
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
      autoFill3dModels: raw.autoFill3dModels === true,
      preferredAudioProvider: raw.preferredAudioProvider,
      // How Codex and Claude Code work in a folder of their own: on or off, the playtest rounds after a new game, and
      // the seconds a playtest lets the game play itself.
      studio: {
        on: raw.studio !== false,
        reviewRounds: Number.isInteger(raw.studioReviewRounds) ? raw.studioReviewRounds : 2,
        heroRounds: heroRounds(raw),
        autoplaySeconds: Number.isInteger(raw.studioAutoplaySeconds) ? raw.studioAutoplaySeconds : 20,
        freshSessions: raw.studioFreshSessions === true,
        // Minutes without a heartbeat before a build's agent is ended, and the sandbox mode of Codex on Windows.
        stallMinutes: Number.isInteger(raw.studioStallMinutes) ? raw.studioStallMinutes : DEFAULT_STALL_MINUTES,
        codexSandbox: codexSandboxMode(raw),
        consistencyReview: consistencyMode(raw.studioConsistencyReview),
        // The model and effort Codex and Claude Code work with in each phase, and what each offers.
        agents: Object.fromEntries(
          ['codex', 'claude'].map(kind => {
            const models = agentModels(kind);
            return [
              kind,
              {
                models,
                efforts: AGENT_EFFORTS[kind],
                automatic: Object.fromEntries(
                  AGENT_PHASES.map(phase => [phase, agentChoice({}, kind, phase, models, true)])
                ),
                overrides: savedAgentChoices(raw.studioAgents)?.[kind] || {},
                choices: Object.fromEntries(AGENT_PHASES.map(phase => [phase, agentChoice(raw, kind, phase, models)]))
              }
            ];
          })
        )
      },
      gameWriters: writers,
      mainModel,
      // The cloud service that makes a 3D game's models: a slot at a time as the creator asks in the art panel, or on
      // its own when `autoFill3dModels` is on. Null leaves them as the game's code builds them.
      modelService: modelService
        ? { id: modelService, name: CATALOG_MAP.get(modelService)?.name || modelService }
        : null,
      // Which 3D services' command-line tools are on this computer's PATH, for AI Center's choice of `tripo-cli` and
      // `meshy-cli`.
      modelClis: modelCliPresence(),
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
    const saved = this.#readSaved();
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
      autoFill3dModels: typeof patch.autoFill3dModels === 'boolean' ? patch.autoFill3dModels : cur.autoFill3dModels,
      preferredAudioProvider: patch.preferredAudioProvider ?? cur.preferredAudioProvider,
      studio: typeof patch.studio === 'boolean' ? patch.studio : cur.studio,
      ...(Number.isInteger(patch.studioReviewRounds ?? cur.studioReviewRounds)
        ? { studioReviewRounds: Math.max(0, Math.min(4, patch.studioReviewRounds ?? cur.studioReviewRounds)) }
        : {}),
      ...(Number.isInteger(patch.studioHeroRounds ?? cur.studioHeroRounds)
        ? { studioHeroRounds: heroRounds({ studioHeroRounds: patch.studioHeroRounds ?? cur.studioHeroRounds }) }
        : {}),
      ...(Number.isInteger(patch.studioAutoplaySeconds ?? cur.studioAutoplaySeconds)
        ? {
            studioAutoplaySeconds: Math.max(0, Math.min(60, patch.studioAutoplaySeconds ?? cur.studioAutoplaySeconds))
          }
        : {}),
      ...(typeof (patch.studioFreshSessions ?? cur.studioFreshSessions) === 'boolean'
        ? { studioFreshSessions: patch.studioFreshSessions ?? cur.studioFreshSessions }
        : {}),
      ...(Number.isInteger(patch.studioStallMinutes ?? cur.studioStallMinutes)
        ? { studioStallMinutes: Math.max(0, Math.min(240, patch.studioStallMinutes ?? cur.studioStallMinutes)) }
        : {}),
      ...(CODEX_SANDBOX_MODES.includes(patch.codexSandbox) || CODEX_SANDBOX_MODES.includes(cur.codexSandbox)
        ? { codexSandbox: CODEX_SANDBOX_MODES.includes(patch.codexSandbox) ? patch.codexSandbox : cur.codexSandbox }
        : {}),
      ...(CONSISTENCY_REVIEW_MODES.includes(patch.studioConsistencyReview)
        ? { studioConsistencyReview: patch.studioConsistencyReview }
        : CONSISTENCY_REVIEW_MODES.includes(cur.studioConsistencyReview)
          ? { studioConsistencyReview: cur.studioConsistencyReview }
          : {}),
      ...(patch.studioAgents || cur.studioAgents
        ? { studioAgents: savedAgentChoices(patch.studioAgents ?? cur.studioAgents) }
        : {})
    };

    const incomingProviders = patch.providers || {};
    for (const spec of PROVIDER_CATALOG) {
      const curP = cur[spec.id] || DEFAULT_PROVIDERS[spec.id];
      const inc = incomingProviders[spec.id] || patch[spec.id] || {};
      // Only a key the creator saved is written. A key from the environment stays there: it is read each time, and
      // clearing the saved key brings it back into use.
      let nextKey = String(savedProvider(saved, spec.id).apiKey || '');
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
      const inUse = { ...entry, apiKey: nextKey || getEnvApiKey(spec) || '' };
      const retested = ['apiKey', 'baseUrl', 'textModel', 'imageModel', 'model3d', 'audioModel'].some(
        field => inUse[field] !== curP[field]
      );
      if (inc.checked && typeof inc.checked === 'object') entry.checked = inc.checked;
      else if (retested || !inUse.apiKey) delete entry.checked;
      next[spec.id] = entry;
    }

    // Whole and flushed. No `.bak` is kept: a key the creator cleared must not stay on disk in a second file.
    writeJsonDurable(this.configPath, next, { keepPrevious: false });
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
      textModel: String(draft.textModel || cur.textModel || spec.textModels?.[0]?.id || ''),
      imageModel: String(draft.imageModel || cur.imageModel || spec.imageModels?.[0]?.id || ''),
      model3d: String(draft.model3d || cur.model3d || spec.model3dList?.[0]?.id || ''),
      audioModel: String(draft.audioModel || cur.audioModel || spec.audioModels?.[0]?.id || '')
    });
    const baseUrl = asked.baseUrl.trim().replace(/\/$/, '');
    const textModel = asked.textModel.trim();
    const imageModel = asked.imageModel.trim();
    const model3d = asked.model3d.trim();
    const audioModel = asked.audioModel.trim();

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
        const url = `${baseUrl}/models/${encodeURIComponent(textModel)}`;
        const res = await fetch(url, { method: 'GET', signal, headers: { 'x-goog-api-key': apiKey } });
        const latencyMs = Date.now() - t0;
        if (!res.ok) {
          const message = await refusalOf(res, apiKey);
          return { ok: false, providerId, latencyMs, modelTested: textModel, message };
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
            'anthropic-version': ANTHROPIC_VERSION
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
            message: await refusalOf(res, apiKey)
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
        // OpenAI deprecated `max_tokens` for `max_completion_tokens`; the services that copy its interface keep the first.
        const payload = {
          model: textModel,
          messages: [{ role: 'user', content: 'ping' }],
          ...(providerId === 'openai' || isReasoningNoTempModel(textModel)
            ? { max_completion_tokens: 16 }
            : { max_tokens: 4, temperature: 0 })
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
            message: await refusalOf(res, apiKey)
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
        // A queue address names the owner and the app alone (`fal-ai/flux`); one with the endpoint's path is refused
        // with 405. A request no one made is not found to a good key, and refused to a bad one.
        const app = imageModel.replace(/^\/+/, '').split('/').slice(0, 2).join('/');
        const queue = baseUrl.replace('://fal.run', '://queue.fal.run');
        const queueCheckUrl = `${queue}/${app}/requests/00000000-0000-0000-0000-000000000000/status`;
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
            message: await refusalOf(res, apiKey)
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
            message: await refusalOf(res, apiKey)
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

      if (providerId === 'hunyuan3d') {
        // A job no one made is not found to good secrets; Tencent answers bad ones with an AuthFailure code.
        const reply = await tencentAi3d({ baseUrl, apiKey, action: 'QueryHunyuanTo3DRapidJob', body: { JobId: '0' } });
        const latencyMs = Date.now() - t0;
        const code = reply?.Response?.Error?.Code || '';
        if (/^AuthFailure|SecretId|Signature/i.test(code)) {
          return {
            ok: false,
            providerId,
            latencyMs,
            modelTested: model3d,
            message: `鉴权失败：${code} ${quoted(reply.Response.Error.Message || '', apiKey)}`.trim()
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

      if (providerId === 'rodin') {
        const res = await fetch(`${baseUrl}/check_balance`, {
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
            message: await refusalOf(res, apiKey)
          };
        }
        const data = await res.json().catch(() => ({}));
        const balance = data?.balance !== undefined ? ` · 余额 ${data.balance}` : '';
        return {
          ok: true,
          providerId,
          latencyMs,
          modelTested: model3d,
          message: `连通成功 (${latencyMs}ms · ${model3d}${balance})`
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
            message: await refusalOf(res, apiKey)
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
        // The list of models answers a key and costs nothing; MiniMax-Text-01 is no longer among its models.
        const res = await fetch(`${baseUrl}/models`, {
          method: 'GET',
          signal,
          headers: { Authorization: `Bearer ${apiKey}` }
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
            message: `MiniMax 鉴权错误: ${quoted(data.base_resp.status_msg, apiKey)}`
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
        message: signal.aborted
          ? '9 秒内没有回应'
          : err instanceof TypeError || err instanceof SyntaxError
            ? unansweredWhy(err)
            : // What Wing itself says of a key, such as that Tencent's has two halves.
              quoted(err?.message || err, apiKey)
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

  /**
   * Whether the model that writes is shown the pictures of a request, that of `provider` or else of the service
   * `pickAvailableLlm` picks. For a model that takes none, `generateMultimodalText` leaves them out.
   */
  seesPictures(provider = this.pickAvailableLlm()) {
    return modelSeesPictures(provider, this.loadRawConfig()[provider]?.textModel);
  }

  /**
   * Whether a picture model is configured: one `generateSlotAsset` would draw a picture with, not a built-in shape, and
   * without which `generateScreenPicture` draws nothing.
   */
  imageProviderAvailable() {
    const cfg = this.loadRawConfig();
    return pictureProviders(cfg, cfg.preferredImageProvider).length > 0;
  }

  /**
   * Whether a music model is configured: ElevenLabs composes music with Eleven Music, and MiniMax for the accounts
   * it still offers music to; it stopped offering it to new users on 20 August 2026.
   */
  musicProviderAvailable() {
    const cfg = this.loadRawConfig();
    const chosen = cfg.preferredAudioProvider;
    if (cfg.elevenlabs?.apiKey && ['auto', 'elevenlabs', undefined].includes(chosen)) return true;
    return Boolean(cfg.minimax?.apiKey) && ['auto', 'minimax', undefined].includes(chosen);
  }

  /** The service that speaks a game's lines: ElevenLabs or MiniMax, as AI Center picks or has a key for; else null. */
  voiceProvider() {
    const cfg = this.loadRawConfig();
    const chosen = cfg.preferredAudioProvider;
    if (['elevenlabs', 'minimax'].includes(chosen)) return cfg[chosen]?.apiKey ? chosen : null;
    if (!['auto', undefined].includes(chosen)) return null;
    return ['elevenlabs', 'minimax'].find(id => cfg[id]?.apiKey) || null;
  }

  /**
   * Multimodal Text & Egret 7 Code Generation across:
   * Gemini · Anthropic Claude · OpenAI · DeepSeek · Alibaba Bailian Qwen · ByteDance Volcano Engine Doubao
   */
  async generateMultimodalText({
    systemPrompt,
    userPrompt,
    attachments = [],
    providerOverride = null,
    strictProvider = false,
    signal
  }) {
    const cfg = this.loadRawConfig();
    // A request with a named writer stays with that writer, even if the settings have just changed.
    const provider = strictProvider ? providerOverride : this.pickAvailableLlm(providerOverride);
    if (!provider || (strictProvider && !cfg[provider]?.apiKey)) return null;

    if (provider === 'gemini') {
      const parts = [{ text: userPrompt }];
      for (const att of attachments) {
        const m = /^data:([^;]+);base64,(.+)$/s.exec(att.dataUrl || '');
        if (m) {
          parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
        }
      }
      // The key goes in its header, out of the address. Gemini 3.6 and later ignore a temperature, and Google says
      // later generations refuse one.
      const url = `${cfg.gemini.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(cfg.gemini.textModel)}:generateContent`;
      const data = await answerOf('Gemini API', cfg.gemini.apiKey, url, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.gemini.apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }]
        })
      });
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
      const url = `${cfg.claude.baseUrl.replace(/\/$/, '')}/messages`;
      const data = await answerOf('Claude API', cfg.claude.apiKey, url, {
        method: 'POST',
        signal,
        // Current models think before they answer, and the thinking counts toward `max_tokens`: 8192 could end a
        // game before its code. The API version of October 2026 takes no sampling parameters, and none are sent.
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.claude.apiKey,
          'anthropic-version': ANTHROPIC_VERSION
        },
        body: JSON.stringify({
          model: cfg.claude.textModel,
          max_tokens: 32000,
          system: systemPrompt,
          messages: [{ role: 'user', content }]
        })
      });
      const text = (data?.content || [])
        .filter(block => block?.type === 'text')
        .map(block => block.text || '')
        .join('\n');
      return { provider: `Claude (${cfg.claude.textModel})`, text };
    }

    // OpenAI-Compatible Family: OpenAI, DeepSeek, Alibaba Bailian Qwen, ByteDance Volcano Engine Doubao
    if (['openai', 'deepseek', 'qwen', 'doubao'].includes(provider)) {
      const pCfg = cfg[provider];
      const spec = CATALOG_MAP.get(provider);
      const modelId = pCfg.textModel;
      let userContent = userPrompt;
      if (attachments.some(a => (a.dataUrl || '').startsWith('data:image/')) && modelSeesPictures(provider, modelId)) {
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

      const url = `${pCfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
      const data = await answerOf(`${spec?.name || provider} API`, pCfg.apiKey, url, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pCfg.apiKey}`
        },
        body: JSON.stringify(body)
      });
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
    const route = slotModelChoice(cfg);
    return SLOT_MODEL_PROVIDERS.includes(route) && cfg[route]?.apiKey ? route : null;
  }

  /**
   * The cloud 3D service that makes a 3D game's models on its own once the game is built or changed: the one
   * `pick3dProvider` picks, when the creator turned that on in AI Center (`autoFill3dModels`). Null otherwise: a key
   * alone is no leave to spend its credits, and the models wait for a click in the art panel.
   */
  modelFillingProvider() {
    return this.loadRawConfig().autoFill3dModels === true ? this.pick3dProvider() : null;
  }

  /**
   * The command-line tool of a 3D service the creator picked in AI Center (`tripo-cli` or `meshy-cli`), which makes a
   * slot's model when the creator asks for it in the art panel; null when another way was picked.
   */
  modelCliChoice() {
    const choice = this.loadRawConfig().preferred3dProvider;
    return isModelCli(choice) ? choice : null;
  }

  /**
   * A cloud 3D service whose tasks Wing follows: Tripo (v3), Meshy (v2), Tencent's ai3d or Hyper3D's Rodin. It makes
   * a model from a description (`make`), starts a task at a path of its interface (`start`, for Tripo's and Meshy's
   * rigging), and says how a task stands (`ask`), ended with its output, `{ model_url }` among it, or failed with why.
   * Throws for a service with no key or one Wing cannot ask.
   */
  modelService(provider) {
    const entry = this.loadRawConfig()[provider];
    if (!entry?.apiKey) throw new Error('没有可以查询的三维建模任务');
    const base = entry.baseUrl.replace(/\/$/, '');
    const headers = { Authorization: `Bearer ${entry.apiKey}`, 'Content-Type': 'application/json' };
    const name = { tripo: 'Tripo', meshy: 'Meshy', hunyuan3d: '腾讯混元 3D', rodin: 'Rodin' }[provider];
    if (!name) throw new Error(`Wing 还不能查询 ${provider} 的建模任务`);
    const read = async res => {
      if (!res.ok) throw new Error(`${name} ${await refusalOf(res, entry.apiKey)}`);
      const text = await res.text();
      try {
        return text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`${name} 的回复不是 JSON：${text.slice(0, 120)}`);
      }
    };
    const call = async (pathname, body) =>
      read(
        await reach(name, base + pathname, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers })
      );
    const id = encodeURIComponent;
    if (provider === 'tripo') {
      const service = {
        async start(pathname, body) {
          const reply = await call(pathname, body);
          const task = reply?.data?.task_id;
          if (!task) throw new Error(`Tripo 没有开始任务：${reply?.message || JSON.stringify(reply).slice(0, 120)}`);
          return task;
        },
        make: prompt =>
          service.start('/generation/text-to-model', {
            model: entry.model3d || 'v3.1-20260211',
            prompt: prompt.slice(0, 1024)
          }),
        async ask(task) {
          const data = (await call(`/tasks/${id(task)}`))?.data || {};
          // Tripo keeps a task's files for 7 days from 1 December 2026; after that the task names no model, and
          // taken up again it can only be made anew.
          if (data.files_expired === true) {
            const when = data.files_expire_at ? `（${String(data.files_expire_at).slice(0, 10)} 到期）` : '';
            return { failed: `Tripo 只保留任务文件 7 天，这个任务的文件已经过期${when}，请重新生成模型` };
          }
          if (data.status === 'success') return { output: data.output || {} };
          // Banned and expired are how earlier tasks ended; a status Tripo adds later is waited on.
          if (['failed', 'cancelled', 'banned', 'expired'].includes(data.status)) {
            return { failed: `Tripo 任务结束于 ${data.status}${data.error_message ? '：' + data.error_message : ''}` };
          }
          return {};
        }
      };
      return service;
    }
    if (provider === 'meshy') {
      const service = {
        async start(pathname, body) {
          const reply = await call(pathname, body);
          const task = reply?.id || reply?.result;
          if (!task) throw new Error(`Meshy 没有开始任务：${JSON.stringify(reply).slice(0, 120)}`);
          return task;
        },
        // One call makes the model; a figure to be rigged is textured, as Meshy rigs a textured model, and anything
        // else is the bare mesh the earlier preview mode gave.
        make: (prompt, { rig = false } = {}) =>
          service.start('/text-to-3d', {
            ai_model: entry.model3d || 'latest',
            prompt: prompt.slice(0, 800),
            should_texture: Boolean(rig),
            ...(rig ? { texture_model: 'meshy-7' } : {}),
            should_remesh: true
          }),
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
      return service;
    }
    if (provider === 'hunyuan3d') {
      // Tencent's ai3d: a rapid job gives one GLB from a description of 200 characters; a professional job of
      // model 3.0 or 3.1 gives its default files, OBJ and GLB, in a zip. A task is `rapid:<JobId>` or `pro:<JobId>`.
      const tencent = async (action, body) => {
        const reply = await tencentAi3d({ baseUrl: base, apiKey: entry.apiKey, action, body });
        const error = reply?.Response?.Error;
        if (error) throw new Error(`${name} ${error.Code}：${error.Message || ''}`.trim());
        return reply?.Response || {};
      };
      return {
        async make(prompt) {
          const rapid = !['3.0', '3.1'].includes(entry.model3d);
          const reply = rapid
            ? await tencent('SubmitHunyuanTo3DRapidJob', { Prompt: prompt.slice(0, 200), ResultFormat: 'GLB' })
            : await tencent('SubmitHunyuanTo3DProJob', { Model: entry.model3d, Prompt: prompt.slice(0, 1024) });
          if (!reply.JobId) throw new Error(`${name} 没有开始任务`);
          return `${rapid ? 'rapid' : 'pro'}:${reply.JobId}`;
        },
        async ask(task) {
          const [kind, job] = String(task).split(/:(.*)/s);
          const reply = await tencent(kind === 'pro' ? 'QueryHunyuanTo3DProJob' : 'QueryHunyuanTo3DRapidJob', {
            JobId: job
          });
          if (reply.Status === 'DONE') {
            const files = Array.isArray(reply.ResultFile3Ds) ? reply.ResultFile3Ds : [];
            const file = files.find(each => /glb/i.test(each?.Type || '')) || files[0];
            return { output: { model_url: file?.Url || null } };
          }
          if (reply.Status === 'FAIL') {
            return { failed: `${name} 任务失败${reply.ErrorMessage ? '：' + reply.ErrorMessage : ''}` };
          }
          return {};
        }
      };
    }
    // Hyper3D Rodin: a task is submitted as a form, followed by the key of its jobs, and its files are listed by its
    // id once every job is done. A refusal can come with HTTP 201, as `{ error, message }`. A task is `<uuid>|<key>`.
    const refused = reply =>
      reply?.error ? new Error(`${name} ${reply.error}${reply.message ? '：' + reply.message : ''}`) : null;
    return {
      async make(prompt) {
        const form = new FormData();
        form.append('prompt', prompt);
        form.append('tier', entry.model3d || 'Gen-2.5-Low');
        form.append('geometry_file_format', 'glb');
        form.append('mesh_mode', 'Raw');
        form.append('quality', 'medium');
        const reply = await read(
          await reach(name, `${base}/rodin`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${entry.apiKey}` },
            body: form
          })
        );
        const error = refused(reply);
        if (error) throw error;
        if (!reply.uuid || !reply.jobs?.subscription_key) throw new Error(`${name} 没有开始任务`);
        return `${reply.uuid}|${reply.jobs.subscription_key}`;
      },
      async ask(task) {
        const [uuid, key] = String(task).split('|');
        const status = await call('/status', { subscription_key: key });
        const error = refused(status);
        if (error) return { failed: error.message };
        const jobs = Array.isArray(status.jobs) ? status.jobs : [];
        if (jobs.some(job => job?.status === 'Failed')) return { failed: `${name} 任务失败` };
        if (!jobs.length || jobs.some(job => job?.status !== 'Done')) return {};
        const files = await call('/download', { task_uuid: uuid });
        const listed = Array.isArray(files.list) ? files.list : [];
        const file = listed.find(each => /\.glb$/i.test(each?.name || '')) || listed[0];
        return { output: { model_url: file?.url || null } };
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
    if (!['tripo', 'meshy'].includes(provider)) {
      return { why: `${provider === 'rodin' ? 'Rodin' : '腾讯混元 3D'} 的模型还不能在 Wing 里绑骨骼` };
    }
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
    const plain = made.model_url || made.pbr_model || made.model || made.model_urls?.glb;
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
      // Tencent packs the files of a job in a zip.
      return glbOf(bytes);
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
    rig = false,
    modelPlanner = null,
    allowPlaceholder = true,
    voice = ''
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
        // A sound effect is made by Sound Effects v3, music by Eleven Music v2.5, and a voice by the speech model
        // AI Center picks, Eleven v4 unless it picks another; Sound Effects v2 and Music v1 are deprecated.
        const base = cfg.elevenlabs.baseUrl.replace(/\/$/, '');
        const chosen = cfg.elevenlabs.audioModel || 'eleven_v4';
        const speech = /text_to_sound|music/.test(chosen) ? 'eleven_v4' : chosen;
        const [endpoint, body, model] =
          kind === 'audio_bgm'
            ? [
                `${base}/music`,
                {
                  prompt: effectivePrompt,
                  music_length_ms: 30000,
                  model_id: 'music_v2_5',
                  force_instrumental: true
                },
                'music_v2_5'
              ]
            : kind === 'audio_voice'
              ? [`${base}/text-to-speech/${ELEVENLABS_VOICE}`, { text: effectivePrompt, model_id: speech }, speech]
              : [
                  `${base}/sound-generation`,
                  {
                    text: effectivePrompt,
                    model_id: 'eleven_text_to_sound_v3',
                    duration_seconds: 2.2,
                    prompt_influence: 0.5
                  },
                  'eleven_text_to_sound_v3'
                ];

        const res = await reach('ElevenLabs', endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': cfg.elevenlabs.apiKey
          },
          body: JSON.stringify(body)
        });
        if (!res.ok) {
          throw new Error(`ElevenLabs ${await refusalOf(res, cfg.elevenlabs.apiKey)}`);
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
        const model = cfg.minimax.audioModel || 'speech-2.8-hd';
        const isMusic = kind === 'audio_bgm';
        const endpoint = isMusic ? `${base}/music_generation` : `${base}/t2a_v2`;
        // A line takes the voice its slot's description and language fit, of the list of the platform it is said on:
        // the international one at api.minimax.io, the Chinese one elsewhere.
        const speaker = minimaxVoice(voice, effectivePrompt, { china: !/minimax\.io/.test(base) });
        // MiniMax stopped offering music to new users on 20 August 2026; its earlier paying users keep it.
        const payload = isMusic
          ? { model: 'music-3.0', prompt: effectivePrompt.slice(0, 2000), is_instrumental: true, output_format: 'hex' }
          : {
              model,
              text: effectivePrompt,
              stream: false,
              voice_setting: { voice_id: speaker, speed: 1.0, vol: 1.0, pitch: 0 },
              audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
            };

        const res = await reach('MiniMax Audio', endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.minimax.apiKey}`
          },
          body: JSON.stringify(payload)
        });
        if (!res.ok && !isMusic) {
          throw new Error(`MiniMax Audio ${await refusalOf(res, cfg.minimax.apiKey)}`);
        }
        const data = res.ok ? await res.json().catch(() => ({})) : {};
        const hexAudio = data?.data?.audio;
        if (hexAudio && typeof hexAudio === 'string') {
          const filename = `${slotId}-${Date.now()}.mp3`;
          fs.writeFileSync(path.join(assetsDir, filename), Buffer.from(hexAudio, 'hex'));
          return {
            provider: `MiniMax (${isMusic ? 'music-3.0' : model})`,
            kind,
            url: `/games-live/${projectId}/assets/${filename}`
          };
        }
        // Music refused, as to an account opened since August 2026, is composed by Wing below.
      }

      // A line no voice service spoke is not made into a tone: it stays unvoiced, and the game shows it as text.
      if (kind === 'audio_voice') throw new Error('台词配音需要在「AI 模型中心」配置 ElevenLabs 或 MiniMax');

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
      const unavailable = message => Object.assign(new Error(message), { code: 'MODEL_PROVIDER_UNAVAILABLE' });
      const chosen3d = slotModelChoice(cfg, providerOverride);

      // A service's own command-line tool the creator signed in to makes it, from the game's own model of the slot.
      if (isModelCli(chosen3d))
        return makeCliModel(chosen3d, { projectDir, slotId, label, prompt: effectivePrompt, rig });
      // Each service makes the model as its interface does now (`modelService`), and Wing follows the task to its GLB.
      if (SLOT_MODEL_PROVIDERS.includes(chosen3d)) {
        if (!cfg[chosen3d]?.apiKey) throw unavailable('指定的三维建模服务尚未配置密钥，请检查 AI 中心。');
        const spec = CATALOG_MAP.get(chosen3d);
        const model = cfg[chosen3d].model3d || spec.model3dList[0].id;
        const taskId = await this.modelService(chosen3d).make(effectivePrompt, { rig });
        return {
          provider: `${spec.name} (${model})`,
          providerId: chosen3d,
          taskId,
          status: 'submitted',
          message: `已提交 ${spec.name} (${model}) 建模任务`
        };
      }

      const request = modelDesignRequest(label || slotId, effectivePrompt);
      // A selected planner owns this request. Invalid output must never silently replace the model with a stand-in.
      if (chosen3d === 'agent-model' || chosen3d === 'agent') {
        if (typeof modelPlanner !== 'function') throw unavailable('请选择美术面板的 Agent 建模，先生成预览。');
        const result = await modelPlanner(request);
        return writeParametricModel({
          projectDir,
          slotId,
          answer: result?.text,
          provider: result?.provider || 'Agent'
        });
      }
      if (chosen3d && chosen3d !== 'primary-brain') throw unavailable('未知的三维建模服务。');
      const preferred = cfg.preferredBrain || 'auto';
      if (preferred === 'local-cli') throw unavailable('请通过美术面板的 Agent 建模使用本地命令行。');
      const primary = this.pickAvailableLlm();
      if (
        (preferred !== 'auto' && preferred !== 'builtin-synth' && primary !== preferred) ||
        (!primary && chosen3d === 'primary-brain')
      )
        throw unavailable('指定主模型尚未配置，请检查 AI 中心。');
      if (primary) {
        const result = await this.generateMultimodalText({
          ...request,
          providerOverride: primary,
          strictProvider: true
        });
        return writeParametricModel({
          projectDir,
          slotId,
          answer: result?.text,
          provider: result?.provider || primary
        });
      }
      if (!allowPlaceholder)
        throw Object.assign(new Error('未连接建模服务或主模型，已保留原模型。'), { code: 'MODEL_PLACEHOLDER_BLOCKED' });
      return writeParametricModel({
        projectDir,
        slotId,
        answer: { parts: buildParametric3dParts(slotId, label, effectivePrompt) },
        placeholder: true,
        provider: 'Wing 内置示意模型'
      });
    }

    // =========================================================================
    // C. 2D SPRITE & CONCEPT ART SLOTS (`sprite2d`: OpenAI · Gemini · FAL · Wanxiang · Jimeng)
    // =========================================================================
    const targetImg = pictureChoice(cfg, providerOverride);
    for (const provider of pictureProviders(cfg, targetImg)) {
      const service = pictureService(provider, cfg[provider]);
      const drawn = await service.draw(effectivePrompt, SPRITE_PICTURE).catch(error => {
        throw new Error(`${service.name} ${unansweredWhy(error)}`);
      });
      // A service that gave no picture leaves the sprite to the next, and the last one to a drawing in vectors.
      if (drawn.bytes) return { provider: service.name, url: keepPicture(projectDir, slotId, drawn).url };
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
   * Draws one whole screen of a game as it is played, on its side or upright (`orientation`: `landscape` or
   * `portrait`), for the creator to say what the game is to look like before it is built. `prompt` describes all of it,
   * and `label` stands in for a missing one. Resolves with `{ file, url, provider }`, the picture written into the
   * project's `assets/`. Nothing stands in for a picture that was not drawn, as the game would be built to look like
   * it: without a picture service this throws, with the code `IMAGE_PROVIDER_UNAVAILABLE`, and when no service draws
   * one it throws with what each of them said.
   */
  async generateScreenPicture({
    id,
    label = '',
    prompt,
    orientation = 'landscape',
    projectDir,
    providerOverride = null
  }) {
    const cfg = this.loadRawConfig();
    const providers = pictureProviders(cfg, pictureChoice(cfg, providerOverride));
    if (!providers.length) {
      throw Object.assign(new Error('画目标画面要用画图服务，请先在「AI 模型中心」配置一个。'), {
        code: 'IMAGE_PROVIDER_UNAVAILABLE'
      });
    }
    const scene = String(prompt || label || '').trim();
    if (!scene) throw new Error('还没有说目标画面要画什么。');
    const picture = screenPicture(orientation === 'portrait');
    const refusals = [];
    for (const provider of providers) {
      // Another would draw, and be paid for, a picture nobody waits for any more.
      throwIfStopped();
      const service = pictureService(provider, cfg[provider]);
      let drawn;
      try {
        drawn = await service.draw(scene, picture);
      } catch (error) {
        // A service that cannot be reached leaves the picture to the next as well.
        drawn = { refused: unansweredWhy(error) };
      }
      // An agent looks at a picture by its extension, and a service may answer another kind than it was asked for.
      const kind = drawn.bytes && pictureHeader(drawn.bytes)?.kind;
      if (kind) {
        const ext = kind === 'jpeg' ? 'jpg' : kind;
        return { ...keepPicture(projectDir, id, { bytes: drawn.bytes, ext }), provider: service.name };
      }
      refusals.push(`${service.name} ${drawn.refused || '给的不是 PNG、JPEG 或 WebP 图片'}`);
    }
    throw new Error(`目标画面没有画成。${refusals.join('；')}`);
  }

  /**
   * Generates a 4-State Animated Character Sprite Sheet (`Idle A` · `Idle B` · `Move/Dash` · `Action/Skill`)
   * and outputs a `.sheet.json` manifest + 4-frame contact strip preview for instant zero-reload stage animation!
   */
  async generateAnimatedSheet({
    slotId,
    label,
    prompt,
    projectDir,
    projectId = path.basename(projectDir),
    providerOverride = null
  }) {
    const assetsDir = path.join(projectDir, 'assets');
    // The sheet itself names the frames, so they must use the registered game from the start.
    const assetBase = '/games-live/' + encodeURIComponent(projectId) + '/assets/';
    fs.mkdirSync(assetsDir, { recursive: true });
    const effectivePrompt = prompt || label || slotId;
    const ts = Date.now();

    let framesSvg = null;
    let providerLabel = 'Wing 内置四态骨骼序列帧编译器 (Idle/Move/Action)';
    const artist = pictureChoice(this.loadRawConfig(), providerOverride);
    // Only automatic routing and the primary model support a single response containing four SVG poses.
    const activeBrain = (!artist || artist === 'auto' || artist === 'primary-brain') && this.pickAvailableLlm();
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
      frameUrls.push(assetBase + fname);
    });

    const stripSvg = build4FrameContactStripSvg(framesSvg);
    const stripFile = `${slotId}-anim-${ts}-strip.svg`;
    fs.writeFileSync(path.join(assetsDir, stripFile), stripSvg, 'utf8');
    const previewUrl = assetBase + stripFile;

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
      url: assetBase + sheetFile,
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

/** Validate and compile the complete plan before creating either asset. Existing model files are never reused. */
export function writeParametricModel({ answer, projectDir, slotId, provider, placeholder = false }) {
  if (typeof slotId !== 'string' || !/^[\p{L}\p{N}._-]{1,128}$/u.test(slotId)) throw new Error('无效的三维模型槽位名');
  const { glb, previewSvg, stats } = compileParametricModel(answer);
  const assets = path.join(projectDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const stem = slotId + '-' + crypto.randomUUID();
  const model = stem + '.glb',
    preview = stem + '-preview.svg';
  const modelFile = path.join(assets, model);
  fs.writeFileSync(modelFile, glb, { flag: 'wx' });
  try {
    fs.writeFileSync(path.join(assets, preview), previewSvg, { flag: 'wx' });
  } catch (error) {
    fs.unlinkSync(modelFile);
    throw error;
  }
  const base = '/games-live/' + path.basename(projectDir) + '/assets/';
  return {
    kind: 'model3d',
    provider,
    placeholder,
    modelStats: stats,
    url: base + preview,
    glbUrl: base + model,
    message: placeholder
      ? '未连接建模服务或主模型，当前为内置示意模型。'
      : `已由 ${provider} 生成静态 GLB 与预览图，${stats.parts} 个部件，${stats.triangles} 个三角形。`
  };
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
