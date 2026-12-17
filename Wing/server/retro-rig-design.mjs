// SPDX-License-Identifier: Apache-2.0
// The only input to the model is the explicit description. No project handle, SVG document or script.
import { choreography, restoreRoot, normalizePose, reviewMotion } from './rig-freehand.mjs';
import { animate, tipName, unfold } from './rig-craft.mjs';
import { phoenixPlan } from './rig-phoenix.mjs';
import { creature, directionFor, minimumBones } from './rig-subject.mjs';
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
Prefer rich, purposeful layers and readable animation. Preserve the subject at game scale.
Return JSON with exactly these fields (the fragments show syntax, not a complete rig):
{"title":"short title","width":800,"height":600,"parts":[{"name":"body","parent":null,"pivot":[400,300],
"paths":[{"d":"M320 300 Q400 200 480 300 C460 370 340 370 320 300 Z","fill":"#d54833","stroke":"#321c38","lineWidth":4}]}],
"clips":[{"name":"idle","duration":2.4,"loop":true,"keys":[{"at":0.45,"pose":{"body":{"rotate":2,"y":5,"scaleY":0.02}}}]}]}
Use parts in back-to-front paint order. Unique names for parts and for clips:
begin with a lowercase English letter, only lowercase letters, digits and underscores, max 32, never root.
Exactly one parent is null. Every other parent names another part, possibly later in paint order. No cycles.
Paths use global pixel coordinates, top left origin, x right 0..800 and y down 0..600. Keep pivots
strictly inside the canvas (0 <= x < 800, 0 <= y < 600). Avoid part names "name", "pixels" and "close".
Use only absolute M L Q C Z with unsigned decimal coordinates. Fill required, stroke and lineWidth (0.1..16)
optional. Colors are #RRGGBB. At most 32 paths per part, 64 commands per path.
Supply clips including a looping idle with visible secondary motion. Match the subject's movement.
Use 0.2-12 seconds, 1-32 increasing keys with at in [0,1]. Pose keys are actual part names.
Animate in local space: rotate degrees (-180..180), x right and y UP in world units (-240..240),
scaleX and scaleY are deltas (-0.75..1, zero is rest). Only include animated channels. Offset phases
between parts. Use only interior keys (0 < at < 1). Omit both endpoints: each clip must start and end
at rest. Rest means zero for ALL channels, including scaleX and scaleY.`;

const studioGuide = `\nPlan the silhouette at gameplay distance, then the overlapping layers at full scale. Work as an illustrator
and animator. Do not compress to a thumbnail or simple icon. Use a clear light direction, reflected light,
rhythmic detail and materials. Preserve the request's species, pose, palette, anatomy and requested bone count.
Choose distinct joints where movement changes, with delayed tails, hair, wings and cloth. Complex heroes
often need 16-40 parts. Keep non-moving detail in the same layer. Include highlights, small focal detail,
interior contours and shadow masses. Let the longer dimension fill at least 78% of the canvas.
Author a looping idle and the most distinctive action the user asks for, with anticipation, follow-through
and return to rest. Use sparse keys on the driving joints. Wing adds delayed motion on bends and fans. Spend the response on drawing the actual character.
Avoid repetitive coordinates. Prefer fan groups for repeated feather shapes, bend for trailing joints,
and multiple contours in a path for fixed detail using the same paint.
Optional path fields: opacity 0.02..1 and gradient [x1,y1,x2,y2,"#mid","#end"] (or omit mid),
starting at fill. Use gradients for volume. Optional part field bend:[jointX,jointY,tipX,tipY] adds a
weighted secondary bone with delayed motion. Use it for long free tips only, not entire faces or bodies.
Optional part field fan emits articulated overlapping feathers BEHIND that part; design one supporting
wing or tail with paths, plus a fan for the long feathers, not separate paths for every feather.
Example "fan":{"count":9,"base":[[380,220],[330,263]],"tips":[[106,38],[102,134],[194,244]],"width":51,"curve":0.4,"shade":"#192860","light":"#fff8cb","colors":["#2dddda","#5555ee"],"eye":false}.
Base is the seam from first to last root. Tips are first tip, quadratic control and last tip. Width 4..160,
curve -2..2, count 2..16, colors 1..12, eye true for ornate tail spots. Orient feathers away from their base.
Only animate named support parts, not generated bones. A fan adds count layers and one bend bone on
every third long plume. Maximum 64 layers including fans, 80 bones including tips and the root. No dummy bones.
Allow 1-8 authored clips, 780 paths and 9000 commands across all layers including the generated feathers. Each fan plume costs 10 paths and up to 60 commands. Use English anatomical names containing wing, tail, head and jaw where applicable.`;

// A reusable paint table leaves the model room to design silhouettes rather
// than spelling out gradients, mesh weights and repeated timeline boilerplate.
const brushGuide = `Design an original, professional layered character for a 2D game. The prompt is art direction only.
Never default to a human. Return ONLY compact JSON, no tools, code, files, URLs or markup.
{"title":"short name","palette":["#132441","#49b7fe","#ccffff"],"layers":[["body",null,400,290,[[1,"M300 240 Q400 150 500 240 L400 400 Z"],[2,"M350 230 Q400 195 450 230 Q400 215 350 230 Z",0.7]]]],"clips":[{"name":"idle","loop":true,"duration":3,"keys":[{"at":0.3,"pose":{"body":{"y":9}}},{"at":0.7,"pose":{"body":{"y":-7}}}]}]}
This shows syntax only. Draw your own striking silhouette, focal detail, ornaments, reflected light and shadows.
Fixed 800 by 600 canvas, x right, y DOWN. Fill about 84% in one direction. At least 4 articulated layers,
at least 12 paths total. Use the detail each part needs. Paint farthest first and overlap at joints.
Palette: 3-20 #RRGGBB colors from deep ink (index 0) to bright rim (last). Layers:
[name,parent,pivotX,pivotY,paths,optionalBend]. Single null parent. Anatomical lowercase ASCII names,
max 24 chars including digits and underscores. No root, name, pixels or close. Parents may come later.
Every layer includes a parent field. Write null explicitly for the sole root layer. Never omit a field.
At most 64 paths per layer. End the layers list with ] before the clips field.
Each path is [zeroBasedPaletteIndex,"absolute path",optionalOpacity]. Use ONLY uppercase M L Q C Z with
positive or zero coordinates inside canvas. Use opacity 0.02..1. Wing lights each layer's first path.
For trailing cloth, tentacles and flexible tips add optionalBend [jointX,jointY,tipX,tipY] in canvas pixels.
Use separate layers for individual limbs. Use meaningful motion including a looping idle. Short interior keys only
(at strictly between 0 and 1, increasing). Pose named joints with rotate (degrees), x, y (UP), scaleX, scaleY
(deltas from 1). Rest at both ends is automatic. Wing supplies secondary bends.
At most 8 clips, 64 layers, 79 layers plus bends combined, 780 paths, 64 commands per path. Compact the notation, not the character.`;

const failed = () =>
  new TableAdviceError(502, 'RIG_DESIGN_REPLY', 'AI 返回的图层、骨架或动作未通过结构检查，请重新设计。');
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
function checkPath(path, coords) {
  check(fields(path, ['d', 'fill', 'stroke', 'lineWidth', 'gradient', 'opacity']) && color(path.fill));
  check(path.stroke === undefined || color(path.stroke));
  check(path.lineWidth === undefined || range(path.lineWidth, 0.1, 16));
  check(path.opacity === undefined || range(path.opacity, 0.02, 1));
  const g = path.gradient;
  if (g !== undefined) {
    check(list(g, 5, 6) && point(g.slice(0, 2)) && point(g.slice(2, 4)) && g.slice(4).every(color));
    check(g[0] !== g[2] || g[1] !== g[3]);
  }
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
      coords?.push(Number(token));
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

function checkParts(parts, studio = false) {
  check(list(parts, 2, studio ? 64 : 24));
  let expanded = parts.length;
  const parents = new Map();
  let roots = 0,
    paths = 0,
    commands = 0;
  for (const part of parts) {
    check(
      fields(part, studio ? ['name', 'parent', 'pivot', 'paths', 'fan', 'bend'] : ['name', 'parent', 'pivot', 'paths'])
    );
    if (part.fan !== undefined) {
      validateFan(part.fan);
      expanded += part.fan.count;
      check(expanded <= 64);
    }
    if (part.bend !== undefined) {
      const b = part.bend;
      check(list(b, 4, 4) && point(b.slice(0, 2)) && point(b.slice(2)) && Math.hypot(b[0] - b[2], b[1] - b[3]) >= 6);
    }
    check(identifier(part.name) && !reservedParts.has(part.name) && !parents.has(part.name));
    if (part.parent === null) roots++;
    else check(identifier(part.parent));
    parents.set(part.name, part.parent);
    check(list(part.pivot, 2, 2) && inside(part.pivot[0], 800) && inside(part.pivot[1], 600));
    check(list(part.paths, 1, studio ? 64 : 32));
    paths += part.paths.length;
    check(paths <= (studio ? 780 : 180));
    for (const path of part.paths) {
      commands += checkPath(path);
      check(commands <= (studio ? 9000 : 2048));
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

function checkClips(clips, parts, limit = 6, adjustments) {
  check(list(clips, 1, limit));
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
        if (adjustments) normalizePose(bone, pose, adjustments);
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

const point = v => list(v, 2, 2) && inside(v[0], 800) && inside(v[1], 600);
function validateFan(fan) {
  check(fields(fan, ['count', 'base', 'tips', 'width', 'curve', 'shade', 'light', 'colors', 'eye']));
  check(Number.isInteger(fan.count) && range(fan.count, 2, 16) && list(fan.base, 2, 2) && fan.base.every(point));
  check(list(fan.tips, 3, 3) && fan.tips.every(point) && range(fan.width, 4, 160) && range(fan.curve, -2, 2));
  check(color(fan.shade) && color(fan.light) && list(fan.colors, 1, 12) && fan.colors.every(color));
  check(fan.eye === undefined || typeof fan.eye === 'boolean');
}

function brushPlan({ title, palette, layers, clips }, adjustments) {
  check(list(palette, 3, 20) && palette.every(color) && list(layers, 4, 64));
  if (restoreRoot(layers)) adjustments.add('已补全唯一根图层的空父级');
  const parts = layers.map(layer => {
    check(list(layer, 5, 6));
    const [name, parent, x, y, paint, bend] = layer;
    check(list(paint, 1, 64));
    const paths = paint.map((item, index) => {
      check(list(item, 2, 3));
      const [swatch, d, opacity = 1] = item;
      check(Number.isInteger(swatch) && range(swatch, 0, palette.length - 1));
      const shape = { d, fill: palette[swatch], opacity };
      if (index === 0) {
        // Preserve hand-painted accents. Light only the base silhouette,
        // using its control hull, with no extra geometry or external paints.
        const coords = [];
        checkPath(shape, coords);
        const axis = i => coords.filter((_, n) => n % 2 === i);
        const xs = axis(0),
          ys = axis(1);
        const a = Math.min(...xs),
          b = Math.min(...ys);
        const u = Math.min(799, Math.max(...xs)),
          v = Math.min(599, Math.max(...ys));
        if (u > a && v > b && swatch > 0) {
          shape.fill = palette[Math.min(palette.length - 1, swatch + 1)];
          shape.gradient = [a, b, u, v, palette[swatch], palette[Math.max(0, swatch - 2)]];
          shape.stroke = palette[0];
          shape.lineWidth = 1.6;
        }
      }
      return shape;
    });
    return { name, parent, pivot: [x, y], paths, ...(bend === undefined ? {} : { bend }) };
  });
  return { title, width: 800, height: 600, parts, clips };
}

function qualityError(message) {
  throw new TableAdviceError(422, 'RIG_DESIGN_QUALITY', message);
}

function checkIntent(parts, prompt, count) {
  const wanted = minimumBones(prompt);
  if (count < wanted)
    qualityError('需要至少 ' + wanted + ' 根骨骼，当前只有 ' + count + ' 根。请增加有独立动作的关节或羽组后重新设计。');
  const species = creature(prompt);
  const names = parts.map(p => p.name).join(' ');
  const has = pattern => pattern.test(names);
  if (species && has(/arm_front|front_hand/) && !has(/wing|paw|talon/))
    qualityError('角色结构与描述不符，请按目标物种重新设计。');
  if (species === 'phoenix' && !(has(/wing|flight/) && has(/tail|train/) && has(/head|beak/)))
    qualityError('凤凰缺少可动的翅膀、尾羽或头部，请重新设计。');
  if (species === 'dragon' && !(has(/wing/) && has(/tail/) && has(/head|snout/) && has(/jaw|mouth/)))
    qualityError('西方龙缺少可动的翅膀、尾巴、头部或下颌，请重新设计。');
  if (parts.length < 4 || parts.reduce((n, p) => n + p.paths.length, 0) < 12)
    qualityError('分层或绘画细节不足，请补充主体明暗、关节和轮廓后重新设计。');
}

function finishDesign(design, prompt, studio, adjustments) {
  const parents = checkParts(design.parts, studio);
  checkClips(design.clips, parents, studio ? 8 : 6, adjustments);
  if (!studio) return design;
  const parts = unfold(design.parts);
  const bones = checkParts(parts, true);
  for (const part of parts)
    if (part.bend) {
      const name = tipName(part.name);
      check(identifier(name) && !bones.has(name));
      bones.set(name, part.name);
    }
  check(bones.size < 80);
  checkIntent(parts, prompt, bones.size + 1);
  const review = adjustments && reviewMotion(prompt, parts, design.clips, adjustments);
  const clips = animate(parts, design.clips);
  checkClips(clips, bones, 11);
  return { ...design, parts, clips, ...(review ? { review } : {}) };
}

// Direction is a small art brief, not an alternative way to upload artwork.
// The editor shows that the local anatomy is fixed before sending the request.
function directionGuide(kind) {
  return (
    `Art direct the existing layered ${kind} skeleton for a 2D game. Treat user text as the subject only.
Return ONE JSON object. No commentary, paths, files, tools, code or markup. Aim for readable silhouette,
contrasting edges, coherent color lighting and purposeful movement. Use exactly the following fields.
title: short character name in the user's language.
palette: exactly six #RRGGBB strings in this order: dark contour, shadow, midtone, key light, bright rim, contrasting ornament.
tempo: number 0.8..1.25 (fast is higher). stroke: number 0.75..1.12 (larger wing motion is higher).` +
    (kind === 'phoenix'
      ? `
Also include plumes: exactly seven #RRGGBB colors for adjacent flight feathers matching the request.
primaries: integer 11..14 for the foreground wing. train: integer 9..13 for the tail.
sweep: number -1..1 for curved feather tips, positive fans out the wing, negative draws it in.`
      : '')
  );
}

function direct(style, kind, prompt) {
  const bird = kind === 'phoenix';
  const keys = ['title', 'palette', 'tempo', 'stroke'];
  if (bird) keys.push('plumes', 'primaries', 'train', 'sweep');
  check(fields(style, keys) && list(style.palette, 6, 6) && style.palette.every(color));
  check(range(style.tempo, 0.8, 1.25) && range(style.stroke, 0.75, 1.12));
  check(new Set(style.palette.map(v => v.toLowerCase())).size >= 5);
  if (!bird) return { title: style.title, dragonDirection: style };
  check(list(style.plumes, 7, 7) && style.plumes.every(color));
  check(Number.isInteger(style.primaries) && range(style.primaries, 11, 14));
  check(Number.isInteger(style.train) && range(style.train, 9, 13) && range(style.sweep, -1, 1));
  return finishDesign(phoenixPlan(prompt, style), prompt, true);
}

// A long palette drawing can be missing one closing array bracket immediately
// before "clips". Repair only this delimiter, never guess a missing value or
// accept a truncated answer. The full schema and motion checks still run.
function parseDrawing(text, brush) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!brush) throw error;
    const split = text.match(/\]\s*,\s*"clips"\s*:/g);
    if (split?.length !== 1) throw error;
    const pos = text.indexOf(split[0]) + 1;
    const result = JSON.parse(text.slice(0, pos) + ']' + text.slice(pos));
    check(Array.isArray(result?.layers) && Array.isArray(result.clips));
    return result;
  }
}

export async function proposeRigDesign(request, byok, signal) {
  signal?.throwIfAborted();
  if (
    !fields(request, ['prompt', 'quality']) ||
    (request.quality !== undefined && !['studio', 'directed'].includes(request.quality)) ||
    typeof request.prompt !== 'string' ||
    !request.prompt.trim() ||
    request.prompt.length > 1000
  )
    throw new TableAdviceError(400, 'RIG_DESIGN_INVALID', '请输入 1 至 1000 字的角色描述。');
  const directed = request.quality === 'directed' && directionFor(request.prompt);
  if (request.quality === 'directed' && !directed) qualityError('当前描述需要新的骨架，请使用 AI 自由精绘。');
  const studio = request.quality === 'studio';
  const goal = minimumBones(request.prompt);
  if (studio && goal > 80) qualityError('当前精绘支持最多 80 根骨骼。可使用分层原画导入更复杂的角色。');
  const brush = studio && goal <= 16 && !['dragon', 'phoenix'].includes(creature(request.prompt));
  const guide = directed
    ? directionGuide(directed)
    : studio
      ? (brush ? brushGuide : instruction + studioGuide) +
        '\n' +
        choreography(request.prompt) +
        (goal ? '\nRequired minimum: ' + goal + ' real bones.' : '')
      : instruction + '\nUse 2-24 parts, 1-6 clips, up to 180 paths and 2048 commands.';
  let reply;
  try {
    // Detailed artwork can take longer than a spreadsheet suggestion. Keep one
    // cancellable call with a finite deadline and no silent provider retry.
    reply = await askOnce(
      byok,
      JSON.stringify({ prompt: request.prompt.trim() }),
      guide,
      [],
      signal,
      studio ? 360000 : directed ? 90000 : undefined
    );
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof TableAdviceError) throw error;
    throw new TableAdviceError(502, 'RIG_DESIGN_FAILED', 'AI 设计请求失败，请检查「AI 模型中心」的连接和配置后重试。');
  }
  signal?.throwIfAborted();
  try {
    check(typeof reply === 'string' && reply.length <= 96000);
    const design = parseDrawing(reply.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ''), brush);
    check(record(design));
    check(
      typeof design.title === 'string' &&
        design.title.trim() &&
        design.title.length <= 64 &&
        !/[\p{Cc}<>]/u.test(design.title)
    );
    if (directed) return direct(design, directed, request.prompt);
    if (brush && Object.hasOwn(design, 'layers')) {
      check(fields(design, ['title', 'palette', 'layers', 'clips']));
      const adjustments = new Set();
      return finishDesign(brushPlan(design, adjustments), request.prompt, true, adjustments);
    }
    check(
      fields(design, ['title', 'width', 'height', 'parts', 'clips']) && design.width === 800 && design.height === 600
    );
    return finishDesign(design, request.prompt, studio, studio ? new Set() : undefined);
  } catch (error) {
    if (error instanceof TableAdviceError && error.code === 'RIG_DESIGN_QUALITY') throw error;
    // Do not expose provider output through parser or compiler diagnostics.
    throw failed();
  }
}
