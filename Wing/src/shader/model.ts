// SPDX-License-Identifier: Apache-2.0
/** Custom 2D shaders as the workbench edits them. The shapes are those of `server/shader-check.mjs`. */
export type Words = { en: string; zh: string };
export type Problem = {
  path: string;
  line: number;
  column: number;
  endColumn?: number;
  severity: 'error' | 'warning';
  code: string;
  message: Words;
};
export type Value = number | number[];
export type Param = {
  name: string;
  type: 'float' | 'vec2' | 'vec3' | 'vec4' | 'color';
  value: Value;
  declared?: Value;
  min?: number;
  max?: number;
  step?: number;
  label?: Words;
  color?: true;
};
export type ShaderKind = 'material' | 'filter' | 'both';
export type Stage = {
  fragment?: string;
  vertex?: string;
  uniforms: Record<string, Record<string, unknown>>;
  textures?: Record<string, Record<string, unknown>>;
  lines?: unknown;
  [option: string]: unknown;
};
export type Target = { ok: boolean; text: string; problems: Problem[] };
export type Platform = 'webgl2' | 'webgpu' | 'metal';
export type ShaderItem = {
  path: string;
  key: string;
  name: string;
  export?: string;
  kind: ShaderKind;
  params: Param[];
  textures: { name: string; kind: string }[];
  usesTime: boolean;
  usesScreen: boolean;
  usesVertex?: boolean;
  problems: Problem[];
  batching: { rowVectors: number; perDraw: string; note?: Words };
  targets?: Record<Platform, Target>;
  stage?: Stage | null;
  shape?: string;
  items?: ShaderItem[];
};
export type Effect = {
  id: string;
  export: string;
  use: 'material' | 'filter';
  name: Words;
  about: Words;
  goodFor?: Words;
  avoid?: Words;
  advice?: Words;
  cost?: { samples?: number; screen?: boolean; time?: boolean };
  /** Values that show the effect at once; the defaults of many effects are "not hit yet". */
  suggested?: Record<string, Value>;
  thumbnail: string;
  path: string;
  source: string;
};
export type Stats = {
  draws: number;
  batches: number;
  programs: number;
  screenCopies: number;
  gpuMs?: number;
  compileMs?: number;
};

export const SHADER_DIR = 'src/shaders/';
export const hasErrors = (problems: Problem[]) => problems.some(one => one.severity === 'error');
export const fileOf = (key: string) => key.split('#')[0];

const RESERVED =
  /^(?:break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield|await)$/;
/** A file name for a new shader: letters, digits and single dashes, and a name JavaScript can export. */
export function shaderName(text: string) {
  const id = text
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) && id.length <= 40 ? id : null;
}
export function exportName(id: string) {
  const name = id.replace(/-(.)/g, (_, c: string) => c.toUpperCase());
  return RESERVED.test(name) ? name + 'Effect' : name;
}
/** The first of `glow`, `glow-2`, `glow-3`… that no file has. Names differ by more than their case. */
export function freeName(id: string, taken: Iterable<string>) {
  const used = new Set([...taken].map(path => path.toLowerCase()));
  for (let n = 1; ; n++) {
    const next = n === 1 ? id : `${id}-${n}`;
    if (!used.has(`${SHADER_DIR}${next}.ts`)) return next;
  }
}

/** A new shader that already does something, so that the first slider and the first edit are seen at once. */
export function blankShader(id: string, kind: 'material' | 'filter') {
  const body =
    kind === 'material'
      ? `  uniforms: {
    amount: { type: 'float', value: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tone: { type: 'color', value: 0x65dcd1, label: 'Color / 颜色' }
  },
  fragment: \`
vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(mix(color.rgb, tone, amount), color.a);
}\``
      : `  uniforms: {
    amount: { type: 'float', value: 6, min: 0, max: 24, step: 0.5, label: 'Distance / 距离' },
    speed: { type: 'float', value: 2, min: 0, max: 8, step: 0.1, label: 'Speed / 速度' }
  },
  fragment: \`
vec4 customFragment(vec4 color, vec2 uv) {
  float wave = sin(uv.y * 24.0 + time * speed);
  return texture(source, uv + vec2(wave * amount * pixelSize.x, 0.0));
}\``;
  return `import { createShader2D } from '@egret/engine/shader2d';

export const ${exportName(id)} = createShader2D({
  name: '${id}',
${body}
});
`;
}
/** The source of a library effect under another file name keeps its export; only its license line is dropped. */
export const effectSource = (effect: Effect) => effect.source.replace(/^\/\/ SPDX-License-Identifier:[^\n]*\n/, '');

/** What a shader costs, in words for somebody who has never heard of a draw call. */
export function costNotes(item: ShaderItem): { id: string; heavy: boolean; text: Words }[] {
  const notes: { id: string; heavy: boolean; text: Words }[] = [];
  if (item.usesScreen)
    notes.push({
      id: 'screen',
      heavy: true,
      text: {
        zh: '这个效果要读屏幕，每用一次就多复制一张画面。同屏放一两个没问题，不要给成群的角色用。',
        en: 'This effect reads the screen, so each use copies the picture once more. One or two on screen are fine; do not put it on a crowd.'
      }
    });
  if (item.kind === 'filter')
    notes.push({
      id: 'filter',
      heavy: true,
      text: {
        zh: '这是滤镜：每个用它的对象先单独画成一张图，再加效果，所以不能和别的对象合在一起画。',
        en: 'This is a filter: each object that wears it is first drawn into a picture of its own, so it cannot be drawn together with others.'
      }
    });
  const perDraw = Number(item.batching?.perDraw);
  if (item.kind !== 'filter' && !item.usesScreen && perDraw > 0)
    notes.push({
      id: 'batch',
      heavy: false,
      text: {
        zh: `同一张图集上用这个效果的对象会合在一起画，每个对象的参数可以不同，一次最多 ${perDraw} 个。`,
        en: `Objects from one atlas that wear this effect are drawn together, each with its own values, up to ${perDraw} at a time.`
      }
    });
  if (item.textures.length > 0 && item.kind !== 'filter')
    notes.push({
      id: 'pictures',
      heavy: false,
      text: {
        zh: '它还要用额外的贴图。贴图不同的对象不能合在一起画，尽量共用同一张。',
        en: 'It also needs extra pictures. Objects with different pictures are not drawn together, so share one where you can.'
      }
    });
  if (item.usesTime)
    notes.push({
      id: 'time',
      heavy: false,
      text: {
        zh: '它一直在动，所以画面每一帧都要重画，也不能放进静态图层。',
        en: 'It keeps moving, so the picture is drawn anew every frame and it cannot go into a static layer.'
      }
    });
  return notes;
}

/**
 * What one more use added to the frame. The game goes on drawing meanwhile, so fewer draws say nothing about the shader
 * and are left out.
 */
export function wornNote(before: Stats | null, now: Stats | null): Words | null {
  if (!before || !now) return null;
  const batches = now.batches - before.batches;
  const draws = now.draws - before.draws;
  const copies = now.screenCopies - before.screenCopies;
  const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const zh: string[] = [];
  const en: string[] = [];
  if (draws > 0) {
    zh.push(`每帧多画 ${draws} 次`);
    en.push(`${count(draws, 'more draw')} a frame`);
  }
  if (batches > 0) {
    zh.push(`多了 ${batches} 批`);
    en.push(count(batches, 'more batch', 'more batches'));
  }
  if (copies > 0) {
    zh.push(`多复制 ${copies} 张画面`);
    en.push(count(copies, 'more screen copy', 'more screen copies'));
  }
  if (zh.length === 0) return { zh: '用上以后，绘制次数没有增加。', en: 'After putting it on: no more draws.' };
  return { zh: `用上以后，${zh.join('，')}。`, en: `After putting it on: ${en.join(', ')}.` };
}

/** Copies of the screen in one frame. The stage counts them from its start. */
export function copiesPerFrame(
  last: { at: number; copies: number } | undefined,
  now: { at: number; copies: number },
  fps: number
) {
  if (!last || now.copies <= last.copies || now.at <= last.at || !(fps > 0)) return 0;
  return Math.max(1, Math.round((now.copies - last.copies) / (((now.at - last.at) / 1000) * fps)));
}

// ——— values ———
export const hex = (value: Value) =>
  '#' +
  Math.max(0, Math.min(0xffffff, typeof value === 'number' ? value : 0))
    .toString(16)
    .padStart(6, '0');
export const fromHex = (text: string) => parseInt(text.replace('#', ''), 16);
export const isColor = (param: Param) => param.type === 'color' || param.color === true;
/** A range that is wide enough for a declaration that gives none. */
export function rangeOf(param: Param) {
  const values = [param.value, param.declared ?? param.value].flat();
  const top = Math.max(1, ...values.map(Math.abs)) * (values.some(v => Math.abs(v) > 1) ? 2 : 1);
  const min = param.min ?? (values.some(v => v < 0) ? -top : 0);
  const max = param.max ?? Math.max(top, min + 1);
  return { min, max, step: param.step ?? Number(((max - min) / 200).toPrecision(1)) };
}
export const same = (a: Value | undefined, b: Value | undefined) => JSON.stringify(a) === JSON.stringify(b);
export const shown = (value: number) => String(Number(value.toFixed(3)));

// ——— words for an agent, sent only when the creator presses the button ———
export function repairBrief(path: string, problems: Problem[]) {
  const lines = problems
    .filter(one => one.severity === 'error')
    .slice(0, 8)
    .map(one => `- ${one.path}:${one.line}:${one.column} ${one.code} ${one.message.zh || one.message.en}`);
  return `请修好着色器 ${path}，保持它的参数名和效果不变，改完用 wing_check_shader 核对。报错：\n${lines.join('\n')}`;
}
export function makeBrief(wish: string, target?: { id: string; label: string } | null) {
  return (
    `请给这个游戏做一个 2D 着色器效果：${wish.trim()}\n` +
    (target ? `用在舞台上的「${target.label}」（${target.id}）。\n` : '') +
    '先看引擎自带效果和效果库够不够用；要写就放进 src/shaders/，给参数写好范围和中英文名，用 wing_check_shader 核对后告诉我怎么调。'
  );
}

/** Reads a server answer, or throws with the words it gives. */
export async function answer(reply: Response) {
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) {
    const said = data?.error?.message ?? data?.error ?? data?.message ?? `HTTP ${reply.status}`;
    throw Object.assign(new Error(String(said)), { status: reply.status, code: data?.code });
  }
  return data;
}
