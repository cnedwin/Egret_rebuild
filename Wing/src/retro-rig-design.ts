// SPDX-License-Identifier: Apache-2.0
import { base64, type Artwork } from './retro-rig-import';

export type RigKind = 'human' | 'dragon' | 'beast';
export type RigDraft = { title: string; preview: string; bones: number; clips: string[]; artwork: Artwork };
type DesignRequest = {
  projectId: string;
  projectKey: string;
  prompt: string;
  kind: RigKind | 'ai';
  signal: AbortSignal;
};
type Layer = { name: string; parent: string | null; pivot: [number, number] };
type PaintedLayer = Layer & { svg: string };
type Shape = { d: string; fill: string; stroke?: string; lineWidth?: number };
type GeneratedLayer = Layer & { paths: Shape[] };
type Design = { title: string; width: number; height: number; parts: GeneratedLayer[]; clips: { name: string }[] };

// Match the subject conservatively. Dragon riders, Chinese dragons, props and
// unsupported creatures should never be silently converted to a biped.
export function recognizeRig(prompt: string): RigKind | null {
  const s = prompt.trim().toLowerCase();
  if (!s) return 'human';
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

async function propose({ projectId, projectKey, prompt, signal }: DesignRequest): Promise<Design> {
  const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/retro-rig-design', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'x-wing-project-key': projectKey },
    body: JSON.stringify({ prompt: prompt.trim() })
  });
  const result = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw Error(result.error || '未能完成角色设计，请重试。');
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
// replies supply bounded path coordinates and solid colors, never markup.
function paintPaths(ctx: CanvasRenderingContext2D, part: GeneratedLayer) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const { d, fill, stroke, lineWidth } of part.paths) {
    const path = new Path2D(d);
    ctx.fillStyle = fill;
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
  const { kind, signal } = request;
  signal.throwIfAborted();
  if (kind === 'human') return humanPreview(request);
  const plan =
    kind === 'ai'
      ? await propose(request)
      : kind === 'dragon'
        ? { title: '西方火龙', ...(await import('./retro-rig-dragon')).dragonParts() }
        : { title: '四足兽 · 灰狼', ...(await import('./retro-rig-beast')).beastParts() };
  signal.throwIfAborted();
  const { width, height, clips } = plan;
  const preview = canvas(width, height),
    layer = canvas(width, height);
  const parts = [],
    artwork: Artwork = [];
  for (const [i, part] of plan.parts.entries()) {
    signal.throwIfAborted();
    layer.clearRect(0, 0, width, height);
    if (kind === 'ai') paintPaths(layer, part as GeneratedLayer);
    else await paintLocal(layer, part as PaintedLayer);
    signal.throwIfAborted();
    const rect = bounds(layer);
    const out = canvas(rect.width, rect.height);
    out.drawImage(layer.canvas, -rect.left, -rect.top);
    const file = 'layer-' + i + '.png';
    const { name, parent, pivot } = part;
    // These cutouts carry their own hidden joint overlap. Parent falloff can
    // invert the wing or jaw mesh during large rotations and squash.
    parts.push({ name, parent, pivot, file, binding: 'rigid', ...rect });
    preview.drawImage(out.canvas, rect.left, rect.top);
    artwork.push({ path: 'parts/' + file, data: await png(out, signal) });
  }
  const bytes = await png(preview, signal);
  artwork.push(json('parts/rig-design.json', { width, height, parts }), json('motion-brief.json', { clips }));
  return {
    title: plan.title,
    bones: parts.length + 1,
    preview: 'data:image/png;base64,' + bytes,
    clips: clips.map(c => (c as { name: string }).name),
    artwork
  };
}
