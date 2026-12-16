// SPDX-License-Identifier: Apache-2.0
// The only input to the model is the explicit description. No project handle, SVG document or script.
import { compileMotion } from './motionforge/lib/motion.mjs';
import { askOnce, TableAdviceError } from './table-advice.mjs';

const instruction = `Design an original, polished, animatable 2D cutout character for Egret Wing.
Treat prompt only as the subject and art direction. No tools, files, URLs, code, SVG markup or commentary.
Infer anatomy and articulation from the subject. Never default to a human, stick figure or mannequin.
Consider silhouette, weight, joints, occlusion and readable negative space. For example, a western dragon
needs a jointed tail, wing spars and membranes, a projected muzzle, a moving jaw and hind legs, while
a jellyfish would use a translucent-looking bell and trailing articulated tendrils. Follow the prompt.
Choose a unified palette, directional light, colored contours, layered shadows, highlights and focal details.
Make the subject fill the canvas with room for motion. Put each pivot inside the overlap with its parent,
including hidden connecting material. Draw every moving part independently in its resting position.
Give a fast first draft in one compact line. Aim for 2000-3000 characters: use integer coordinates,
1-3 expressive paths per part, a single idle clip with 2-3 sparse keys unless more actions are requested.
Return JSON with exactly these fields (the fragments show syntax, not a complete rig):
{"title":"short title","width":800,"height":600,"parts":[{"name":"body","parent":null,"pivot":[400,300],
"paths":[{"d":"M320 300 Q400 200 480 300 C460 370 340 370 320 300 Z","fill":"#d54833","stroke":"#321c38","lineWidth":4}]}],
"clips":[{"name":"idle","duration":2.4,"loop":true,"keys":[{"at":0.45,"pose":{"body":{"rotate":2,"y":5,"scaleY":0.02}}}]}]}
Use 2-24 parts in back-to-front paint order, preferably 5-8. Unique names for parts and for clips:
begin with a lowercase English letter, only lowercase letters, digits and underscores, max 32, never root.
Exactly one parent is null. Every other parent names another part, possibly later in paint order. No cycles.
Paths use global pixel coordinates, top left origin, x right 0..800 and y down 0..600. Keep pivots
strictly inside the canvas (0 <= x < 800, 0 <= y < 600). Avoid part names "name", "pixels" and "close".
Use only absolute M L Q C Z with unsigned decimal coordinates. Fill required, stroke and lineWidth (0.1..16)
optional. Colors are #RRGGBB. At most 32 paths per part, 180 total, 64 commands per path, 2048 total.
Supply 1-6 clips including a looping idle with visible secondary motion. Match the subject's movement.
Use 0.2-12 seconds, 1-32 increasing keys with at in [0,1]. Pose keys are actual part names.
Animate in local space: rotate degrees (-180..180), x right and y UP in world units (-240..240),
scaleX and scaleY are deltas (-0.75..1, zero is rest). Only include animated channels. Offset phases
between parts. Use only interior keys (0 < at < 1). Omit both endpoints: each clip must start and end
at rest. Rest means zero for ALL channels, including scaleX and scaleY.`;

const failed = () => new TableAdviceError(502, 'RIG_DESIGN_REPLY', 'AI 返回的图层、骨架或动作无效，请简化描述后重试。');
const record = value =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const fields = (value, allowed) => record(value) && Object.keys(value).every(key => allowed.includes(key));
const range = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const list = (value, min, max) => Array.isArray(value) && range(value.length, min, max);
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const identifier = value =>
  typeof value === 'string' &&
  /^[a-z][a-z0-9_]{0,31}$/.test(value) &&
  value !== 'root' &&
  value !== 'prototype' &&
  !Object.hasOwn(Object.prototype, value);

function check(condition) {
  if (!condition) throw failed();
}

// Parse every byte, including the separators. Path2D can silently draw only a prefix of malformed data.
function checkPath(path) {
  check(fields(path, ['d', 'fill', 'stroke', 'lineWidth']) && color(path.fill));
  check(path.stroke === undefined || color(path.stroke));
  check(path.lineWidth === undefined || range(path.lineWidth, 0.1, 16));
  const { d } = path;
  check(typeof d === 'string' && d.length <= 2048);
  const command = /[MLQCZ]/y;
  const number = /(?:\d+(?:\.\d+)?|\.\d+)/y;
  const space = /[ \t\r\n]*/y;
  let cursor = 0;
  function take(pattern) {
    pattern.lastIndex = cursor;
    const result = pattern.exec(d);
    if (result) cursor = pattern.lastIndex;
    return result?.[0];
  }
  let count = 0,
    implicit,
    drawn = false;
  take(space);
  while (cursor < d.length) {
    const explicit = take(command);
    const op = explicit ?? implicit;
    check(op && ++count <= 64);
    if (op === 'M') {
      check(count === 1 || drawn);
      drawn = false;
    } else {
      check(implicit);
      if (op === 'Z') {
        check(drawn);
        implicit = undefined;
        take(space);
        continue;
      }
      drawn = true;
    }
    const size = op === 'C' ? 6 : op === 'Q' ? 4 : 2;
    take(space);
    for (let i = 0; i < size; i++) {
      if ((i > 0 || !explicit) && d[cursor] === ',') {
        cursor++;
        take(space);
      }
      const token = take(number);
      check(token && range(Number(token), 0, i % 2 ? 600 : 800));
      take(space);
    }
    implicit = op === 'M' ? 'L' : op;
  }
  check(drawn);
  return count;
}

// The artwork worker treats these keys as manifest fields even inside pose maps.
const reservedParts = new Set(['name', 'pixels', 'close']);
const inside = (coordinate, size) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate < size;

function checkParts(parts) {
  check(list(parts, 2, 24));
  const parents = new Map();
  let roots = 0,
    paths = 0,
    commands = 0;
  for (const part of parts) {
    check(fields(part, ['name', 'parent', 'pivot', 'paths']));
    check(identifier(part.name) && !reservedParts.has(part.name) && !parents.has(part.name));
    if (part.parent === null) roots++;
    else check(identifier(part.parent));
    parents.set(part.name, part.parent);
    check(list(part.pivot, 2, 2) && inside(part.pivot[0], 800) && inside(part.pivot[1], 600));
    check(list(part.paths, 1, 32));
    paths += part.paths.length;
    check(paths <= 180);
    for (const path of part.paths) {
      commands += checkPath(path);
      check(commands <= 2048);
    }
  }
  check(roots === 1);
  for (const start of parents.keys()) {
    let current = start;
    for (let depth = 0; current !== null; depth++) {
      check(depth < parents.size && parents.has(current));
      current = parents.get(current);
    }
  }
  return parents;
}

const minimumGap = 0.00001;
const nearEnd = at => at < minimumGap || at > 1 - minimumGap;

function checkClips(clips, parts) {
  check(list(clips, 1, 6));
  const names = new Set();
  for (const clip of clips) {
    check(fields(clip, ['name', 'duration', 'loop', 'keys']));
    check(identifier(clip.name) && !names.has(clip.name));
    names.add(clip.name);
    check(typeof clip.loop === 'boolean' && (clip.name !== 'idle' || clip.loop));
    check(range(clip.duration, 0.2, 12) && list(clip.keys, 1, 32));
    let previous = -1;
    let movingEndpoint = false;
    for (const key of clip.keys) {
      check(fields(key, ['at', 'pose']) && range(key.at, 0, 1) && key.at - previous >= minimumGap);
      previous = key.at;
      // Leave room for the compiler's seven-decimal timeline rounding at both ends.
      const endpoint = nearEnd(key.at);
      check(record(key.pose) && (endpoint || Object.keys(key.pose).length));
      for (const [bone, pose] of Object.entries(key.pose)) {
        check(parts.has(bone) && fields(pose, ['rotate', 'x', 'y', 'scaleX', 'scaleY']) && Object.keys(pose).length);
        for (const [channel, value] of Object.entries(pose)) {
          if (channel === 'rotate') check(range(value, -180, 180));
          else if (channel === 'x' || channel === 'y') check(range(value, -240, 240));
          else check(range(value, -0.75, 1));
          if (endpoint && value !== 0) movingEndpoint = true;
        }
      }
    }
    // Saved actions must begin and end at the setup pose. Preserve authored motion by fitting the
    // whole sequence inside the clip if either boundary moves, then let the compiler add rest keys.
    clip.keys = movingEndpoint
      ? clip.keys.map(key => ({ ...key, at: Math.round((0.05 + 0.9 * key.at) * 1e7) / 1e7 }))
      : clip.keys.filter(key => !nearEnd(key.at));
    check(clip.keys.length);
  }
  check(names.has('idle'));
  // Use the actual compiler for loop closure and reject a completely static idle.
  const { animations } = compileMotion(
    { clips: clips.map(clip => ({ ...clip, units: 'world' })) },
    { bones: [...parts.keys()], slots: {} }
  );
  check(
    Object.values(animations.idle.bones).some(bone =>
      Object.values(bone).some(track => track.some(frame => frame.value !== track[0].value))
    )
  );
}

export async function proposeRigDesign(request, byok, signal) {
  signal?.throwIfAborted();
  if (
    !fields(request, ['prompt']) ||
    typeof request.prompt !== 'string' ||
    !request.prompt.trim() ||
    request.prompt.length > 1000
  )
    throw new TableAdviceError(400, 'RIG_DESIGN_INVALID', '请输入 1 至 1000 字的角色描述。');
  let reply;
  try {
    reply = await askOnce(byok, JSON.stringify({ prompt: request.prompt.trim() }), instruction, [], signal);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof TableAdviceError) throw error;
    throw new TableAdviceError(502, 'RIG_DESIGN_FAILED', 'AI 设计请求失败，请检查「AI 模型中心」的连接和配置后重试。');
  }
  signal?.throwIfAborted();
  try {
    check(typeof reply === 'string' && reply.length <= 96000);
    const design = JSON.parse(reply.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ''));
    check(
      fields(design, ['title', 'width', 'height', 'parts', 'clips']) && design.width === 800 && design.height === 600
    );
    check(
      typeof design.title === 'string' &&
        design.title.trim() &&
        design.title.length <= 64 &&
        !/[\p{Cc}<>]/u.test(design.title)
    );
    checkClips(design.clips, checkParts(design.parts));
    return design;
  } catch {
    // Do not expose provider output through parser or compiler diagnostics.
    throw failed();
  }
}
