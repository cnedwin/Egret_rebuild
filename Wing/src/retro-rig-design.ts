// SPDX-License-Identifier: Apache-2.0
import { creature, minimumBones } from '../server/rig-subject.mjs';
import { base64, type Artwork } from './retro-rig-import';

export type RigKind = 'human' | 'dragon' | 'beast' | 'phoenix';
type MotionReview = {
  groundStrike?: boolean;
  authored: string[];
  supplied: string[];
  adjustments: string[];
  warnings: string[];
  spots: { clip: string; at: number; part: string; distance: number }[];
};
type MotionKey = { pose?: Record<string, { x?: number; y?: number }> };
export type RigDraft = {
  review?: MotionReview;
  title: string;
  preview: string;
  bones: number;
  clips: string[];
  artwork: Artwork;
  size?: [number, number];
  scale?: number;
  repaint?: (scale: number, signal: AbortSignal) => Promise<RigDraft>;
};
type DesignRequest = {
  projectId: string;
  projectKey: string;
  prompt: string;
  kind: RigKind | 'ai' | 'directed';
  signal: AbortSignal;
};
type Layer = { name: string; parent: string | null; pivot: [number, number] };
type PaintedLayer = Layer & { svg: string };
type Shape = {
  d: string;
  fill: string;
  stroke?: string;
  lineWidth?: number;
  gradient?: [number, number, number, number, string, string?];
  opacity?: number;
};
type GeneratedLayer = Layer & { paths: Shape[]; bend?: [number, number, number, number] };
export type Design = {
  title: string;
  width: number;
  height: number;
  parts: GeneratedLayer[];
  clips: { name: string }[];
};

// Match the subject conservatively. Dragon riders, Chinese dragons, props and
// unsupported creatures should never be silently converted to a biped.
export function recognizeRig(prompt: string): RigKind | null {
  const s = prompt.trim().toLowerCase();
  if (!s) return 'human';
  if (creature(s) === 'phoenix' && !/龙|狼|dragon|wolf/.test(s)) return 'phoenix';
  if (
    /龙骑士|龙骑兵|屠龙|驯龙|龙女|龙王|龙人|龙袍|dragon[ -]?(knight|rider|slayer)|werewolf|狼人|人马|骑着|骑在|东方龙|中国龙|蛟龙|神龙|舞龙|chinese dragon|eastern dragon|恐龙|飞龙在天|龙虾|龙舟|火龙果/.test(
      s
    )
  )
    return null;
  const dragon = /(?:西方|西式|西洋|欧式|喷火|火焰|烈焰|火|巨|飞|恶|红|黑|冰|幼|翼)龙|^龙$|\bdragons?\b/.test(s);
  const beast =
    /灰狼|野狼|白狼|雪狼|冰狼|火狼|巨狼|小狼|黑狼|狼王|^狼$|一[只头匹]狼|四足兽|\b(wolf|wolves|quadruped)\b/.test(s);
  const human =
    /骑士|武士|少女|少年|法师|巫师|牧师|弓箭手|人类|人形|勇士|勇者|侠客|战士|剑士|剑客|小人|女孩|男孩|\b(human|hero|knight|wizard|mage|swordsman|warrior|boy|girl)\b/.test(
      s
    );
  if (Number(dragon) + Number(beast) + Number(human) !== 1) return null;
  return dragon ? 'dragon' : beast ? 'beast' : 'human';
}

async function propose({ projectId, projectKey, prompt, signal, kind }: DesignRequest): Promise<Plan> {
  const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/retro-rig-design', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'x-wing-project-key': projectKey },
    body: JSON.stringify({ prompt: prompt.trim(), quality: kind === 'directed' ? 'directed' : 'studio' })
  });
  const result = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw Error(result.error || '未能完成角色设计，请重试。');
  if (kind === 'directed' && result.dragonDirection) {
    return { title: result.title, ...(await import('./retro-rig-dragon-art')).directDragon(result.dragonDirection) };
  }
  return { ...result, clips: result.clips.map((clip: object) => ({ ...clip, units: 'world' })) };
}

function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('无法创建角色预览画布。');
  return ctx;
}

async function png(ctx: CanvasRenderingContext2D, signal: AbortSignal) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    ctx.canvas.toBlob(data => (data ? resolve(data) : reject(Error('角色图层编码失败。'))), 'image/png')
  );
  return base64(new File([blob], 'part.png'), signal);
}

function json(path: string, value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { path, data: btoa(text) };
}

async function paintLocal(ctx: CanvasRenderingContext2D, part: PaintedLayer) {
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(part.svg);
  await image.decode();
  ctx.drawImage(image, 0, 0);
}

// Only the bundled illustrations above can reach the image decoder. Model
// replies supply bounded path coordinates and validated color stops, never markup.
function paintPaths(ctx: CanvasRenderingContext2D, part: GeneratedLayer) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const { d, fill, stroke, lineWidth, gradient, opacity } of part.paths) {
    const path = new Path2D(d);
    ctx.globalAlpha = opacity ?? 1;
    if (gradient) {
      const [x, y, u, v, mid, end] = gradient;
      const paint = ctx.createLinearGradient(x, y, u, v);
      paint.addColorStop(0, fill);
      if (end) paint.addColorStop(0.5, mid);
      paint.addColorStop(1, end ?? mid);
      ctx.fillStyle = paint;
    } else ctx.fillStyle = fill;
    ctx.fill(path);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth ?? 2;
      ctx.stroke(path);
    }
  }
}

function bounds(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let y = 0, i = 3; y < height; y++)
    for (let x = 0; x < width; x++, i += 4)
      if (data[i]) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
  if (right < left) throw Error('有图层不可见，请重新设计。');
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

async function humanPreview({ prompt, signal }: DesignRequest): Promise<RigDraft> {
  const worker = new Worker(new URL('./retro-rig-human.worker.mjs', import.meta.url), { type: 'module' });
  try {
    const result = await new Promise<{ bones: number; source: { width: number; height: number; data: Uint8Array } }>(
      (resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.onmessage = event => resolve(event.data);
        worker.onerror = () => reject(Error('人形预览不可用，请重试。'));
        worker.postMessage(prompt);
      }
    );
    const { width, height, data } = result.source;
    const ctx = canvas(width, height);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
    return {
      title: '人形 · 基础角色',
      bones: result.bones,
      preview: 'data:image/png;base64,' + (await png(ctx, signal)),
      clips: ['idle', 'move', 'attack', 'hit'],
      artwork: []
    };
  } finally {
    worker.terminate();
  }
}

export async function designRig(request: DesignRequest): Promise<RigDraft> {
  const { kind, signal, prompt } = request;
  signal.throwIfAborted();
  const goal = minimumBones(prompt);
  if (kind === 'human') {
    if (creature(prompt)) throw Error('描述与人形骨架不匹配，请切换本地骨架或使用 AI 设计。');
    const draft = await humanPreview(request);
    checkCount(goal, draft.bones);
    return draft;
  }
  const plan =
    kind === 'ai' || kind === 'directed'
      ? await propose(request)
      : kind === 'phoenix'
        ? (await import('../server/rig-phoenix.mjs')).localPhoenix(prompt)
        : kind === 'dragon'
          ? { title: '西方火龙', ...(await import('./retro-rig-dragon')).dragonParts() }
          : { title: '四足兽 · 灰狼', ...(await import('./retro-rig-beast')).beastParts() };
  return renderDraft(plan, goal, signal, plan.parts.every(p => 'paths' in p) ? 1.5 : 1);
}

function checkCount(goal: number, actual: number) {
  if (actual < goal)
    throw Error('当前骨架为 ' + actual + ' 根，描述要求至少 ' + goal + ' 根。请调整设计或导入分层原画。');
}

type Plan = {
  review?: MotionReview;
  title: string;
  width: number;
  height: number;
  parts: (GeneratedLayer | PaintedLayer)[];
  clips: { name: string; keys?: MotionKey[] }[];
};
function scaleMotion(clips: Plan['clips'], scale: number) {
  const copy = structuredClone(clips) as {
    name: string;
    keys?: { pose?: Record<string, { x?: number; y?: number }> }[];
  }[];
  // Translations are in artwork pixels, angles and stretch factors are dimensionless.
  for (const clip of copy)
    for (const key of clip.keys ?? [])
      for (const p of Object.values(key.pose ?? {})) {
        if (p.x !== undefined) p.x *= scale;
        if (p.y !== undefined) p.y *= scale;
      }
  return copy;
}

// Re-rasterizing for a different target never calls a model or changes the design.
async function renderDraft(plan: Plan, goal: number, signal: AbortSignal, scale: number): Promise<RigDraft> {
  signal.throwIfAborted();
  const width = Math.round(plan.width * scale),
    height = Math.round(plan.height * scale);
  const preview = canvas(width, height),
    layer = canvas(width, height);
  // Fit a small subject before rasterization. Translation keys, pivots and end
  // joints use the same transform as the artwork, including any motion margin.
  let factor = scale,
    dx = 0,
    dy = 0;
  if (plan.parts.every(p => 'paths' in p)) {
    // Measure at source resolution before choosing a final raster density.
    for (const part of plan.parts) paintPaths(layer, part as GeneratedLayer);
    const rect = bounds(layer);
    const ratio = Math.max(rect.width / plan.width, rect.height / plan.height);
    if (ratio < 0.68) {
      if (ratio < 0.14) throw Error('主体太小，无法可靠地检查轮廓。请重新设计。');
      factor *= 0.84 / ratio;
      dx = width / 2 - (rect.left + rect.width / 2) * factor;
      dy = height / 2 - (rect.top + rect.height / 2) * factor;
    }
  }
  const toPixel = (n: number, i: number) => n * factor + (i % 2 ? dy : dx);
  const parts = [],
    artwork: Artwork = [];
  let bones = 1,
    pixels = 0;
  for (const [i, part] of plan.parts.entries()) {
    signal.throwIfAborted();
    layer.clearRect(0, 0, width, height);
    layer.save();
    layer.translate(dx, dy);
    layer.scale(factor, factor);
    if ('paths' in part) paintPaths(layer, part);
    else await paintLocal(layer, part);
    layer.restore();
    const rect = bounds(layer);
    pixels += rect.width * rect.height;
    if (pixels > 16 * 1024 * 1024) throw Error('角色图层总面积超过 1600 万像素，请减少重叠。');
    const out = canvas(rect.width, rect.height);
    out.drawImage(layer.canvas, -rect.left, -rect.top);
    const file = 'layer-' + i + '.png';
    const { name, parent } = part;
    const pivot = part.pivot.map(toPixel);
    const bend = 'bend' in part ? part.bend : undefined;
    // Rigid overlaps protect jaws and eyes. A free tip instead uses a bounded
    // two-bone mesh with a soft transition and a short parent attachment radius.
    const length = bend ? Math.hypot(bend[2] - bend[0], bend[3] - bend[1]) * factor : 0;
    // Explicit extension must carry the base of the mesh with it. Otherwise
    // parent weights resist the translation and can invert cells near the hinge.
    const sliding =
      bend &&
      parent &&
      plan.review &&
      plan.clips.some(clip =>
        clip.keys?.some(k => {
          const pose = k.pose?.[name];
          return pose && Math.hypot(pose.x ?? 0, pose.y ?? 0) > 0;
        })
      );
    const binding = bend
      ? {
          binding: sliding ? 'sliding' : 'weighted',
          joint_radius: Math.max(3, Math.min(length * 0.22, 18 * scale)),
          mesh_joint: {
            name: name + '_bend',
            pivot: bend.slice(0, 2).map(toPixel),
            towards: bend.slice(2).map(toPixel),
            transition: Math.max(5, length * 0.65),
            grid: Math.max(6, Math.ceil(Math.max(rect.width, rect.height) / 16))
          }
        }
      : { binding: 'rigid' };
    parts.push({ name, parent, pivot, file, ...binding, ...rect });
    bones += bend ? 2 : 1;
    preview.drawImage(out.canvas, rect.left, rect.top);
    artwork.push({ path: 'parts/' + file, data: await png(out, signal) });
  }
  checkCount(goal, bones);
  const visible = bounds(preview);
  if (Math.max(visible.width / width, visible.height / height) < 0.48)
    throw Error('主体占画面过小，请放大原画并保留关节重叠后重新设计。');
  const bytes = await png(preview, signal);
  artwork.push(
    json('parts/rig-design.json', { width, height, parts }),
    json('motion-brief.json', { clips: scaleMotion(plan.clips, factor) })
  );
  return {
    title: plan.title,
    ...(plan.review && { review: plan.review }),
    bones,
    preview: 'data:image/png;base64,' + bytes,
    clips: plan.clips.map(c => c.name),
    artwork,
    size: [visible.width, visible.height],
    scale,
    repaint: plan.parts.every(p => 'paths' in p) ? (next, abort) => renderDraft(plan, goal, abort, next) : undefined
  };
}
