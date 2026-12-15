// SPDX-License-Identifier: Apache-2.0
// The editor previews the same plan that the server recomputes against both saved revisions.
const groups = [
  ['root', '根', '根骨', '根骨骼', '根节点'],
  ['head', '头', '头部', '脑袋'],
  ['neck', '颈', '脖子', '颈部'],
  ['body', '躯干', '身体', 'torso'],
  ['hips', 'pelvis', '骨盆', '胯部', 'hip'],
  ['chest', '胸', '胸部'],
  ['spine', '脊柱', '脊椎'],
  ['hair', '头发'],
  ['tail', '尾巴'],
  ['hand', '手', '手掌'],
  ['arm', 'upperarm', '手臂', '上臂', '大臂'],
  ['forearm', 'lowerarm', '前臂', '小臂'],
  ['leg', 'upperleg', 'thigh', 'upleg', '腿', '大腿'],
  ['lowerleg', 'calf', 'shin', '小腿'],
  ['foot', '脚', '足'],
  ['shoulder', '肩', '肩膀']
];
const alias = new Map(groups.flatMap(group => group.map(word => [word, group[0]])));
function label(name) {
  let token = name
    .normalize('NFKC')
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  let side = '';
  const left = /(^left|left$|^左|左$|^l[\s_.:-]|[\s_.:-]l$)/;
  const right = /(^right|right$|^右|右$|^r[\s_.:-]|[\s_.:-]r$)/;
  if (left.test(token)) {
    side = 'L:';
    token = token.replace(left, '');
  } else if (right.test(token)) {
    side = 'R:';
    token = token.replace(right, '');
  }
  token = token.replace(/[\s_.:-]/g, '');
  return side + (alias.get(token) ?? token);
}
// Use the player's setup transforms, including the root and animated ancestors.
// Each segment is measured in the same space even across scaled helper bones.
const identity = [1, 0, 0, 1];
function index(doc) {
  const result = new Map();
  for (const bone of doc.bones) {
    const parent = bone.parent ? result.get(bone.parent)?.axes : identity;
    if (!parent || result.has(bone.name)) return null;
    const [a, b, c, d] = parent,
      x = bone.x ?? 0,
      y = bone.y ?? 0;
    const rx = (((bone.rotation ?? 0) + (bone.shearX ?? 0)) * Math.PI) / 180;
    const ry = (((bone.rotation ?? 0) + (bone.shearY ?? 0)) * Math.PI) / 180;
    const e = (bone.scaleX ?? 1) * Math.cos(rx),
      f = -(bone.scaleY ?? 1) * Math.sin(ry),
      g = (bone.scaleX ?? 1) * Math.sin(rx),
      h = (bone.scaleY ?? 1) * Math.cos(ry);
    result.set(bone.name, {
      parent: bone.parent,
      frame: parent,
      axes: [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h],
      length: Math.hypot(a * x + b * y, c * x + d * y)
    });
  }
  return result;
}

// A single positive scalar can convert both translation channels only when
// the bases agree up to uniform scale. Check direction as well as handedness.
function relativeScale(from, to) {
  const size = Math.hypot(...from),
    other = Math.hypot(...to);
  const scale = other / size;
  if (!Number.isFinite(scale) || scale <= 0) return 0;
  const [a, b, c, d] = from.map(v => v / size);
  const [e, f, g, h] = to.map(v => v / other);
  const first = a * d - b * c,
    second = e * h - f * g;
  if (first * second <= 0 || Math.min(Math.abs(first), Math.abs(second)) < 1e-8) return 0;
  if (Math.hypot(a - e, c - g) > 1e-6 * Math.hypot(a, c) || Math.hypot(b - f, d - h) > 1e-6 * Math.hypot(b, d))
    return 0;
  return scale;
}

// Static links may vary, but shared landmarks must appear in the same order.
function link(bones, name, selected) {
  const path = [];
  const { frame, axes } = bones.get(name);
  let length = 0,
    current = bones.get(name);
  while (current.parent) {
    length += current.length;
    if (selected.has(current.parent)) return { parent: current.parent, length, path, frame, axes };
    path.push(current.parent);
    current = bones.get(current.parent);
  }
  return { parent: null, length, path, frame, axes };
}
export function planRetarget(source, target, clip, manual = {}) {
  const names = Object.keys(source.animations[clip]?.bones ?? {});
  const from = index(source),
    to = index(target),
    keys = new Set(names),
    dest = new Set();
  const boneMap = Object.create(null),
    ratios = Object.create(null),
    warnings = [];
  const plan = error => ({ names, boneMap: { ...boneMap }, ratios: { ...ratios }, warnings, error });
  if (!from || !to) return plan('骨架的父子顺序无效或存在重名骨骼。');
  if (!names.length) return plan('动作没有可重定向的骨骼轨道。');
  if (!manual || typeof manual !== 'object' || Array.isArray(manual) || Object.keys(manual).some(k => !keys.has(k)))
    return plan('骨骼映射只能包含当前动作轨道。');
  const candidates = new Map();
  for (const key of to.keys()) {
    const id = label(key);
    candidates.set(id, candidates.has(id) ? null : key);
  }
  const commonBones = new Map([...from.keys()].map(name => [name, to.has(name) ? name : candidates.get(label(name))]));
  let issue = '';
  for (const name of names) {
    const match = Object.hasOwn(manual, name) ? manual[name] : commonBones.get(name);
    if (!from.has(name) || !to.has(match)) {
      issue ||= '请选择对应骨骼：' + name;
      continue;
    }
    if (dest.has(match)) issue ||= '多个轨道不能共用目标：' + match;
    boneMap[name] = match;
    dest.add(match);
  }
  if (issue) return plan(issue);
  if (['slots', 'attachments', 'drawOrder'].some(field => Object.keys(source.animations[clip][field] ?? {}).length))
    return plan('动作含专属插槽、网格或绘制顺序，无法安全迁移。请选择仅含骨骼和事件的动作。');
  const ratio = target.skeleton.height / source.skeleton.height;
  if (!Number.isFinite(ratio) || ratio <= 0) return plan('骨架高度无效。');
  let bridge = false,
    local = false;
  for (const name of names) {
    const a = link(from, name, keys),
      b = link(to, boneMap[name], dest);
    if ((a.parent === null ? null : boneMap[a.parent]) !== b.parent) return plan('映射后的父子关系不一致：' + name);
    const tracks = source.animations[clip].bones[name];
    const translation = tracks.translate || tracks.translatex || tracks.translatey;
    const positionByName = new Map(b.path.map((n, i) => [n, i]));
    let last = -1;
    for (const node of a.path) {
      const common = commonBones.get(node);
      if (!common) continue;
      const position = positionByName.get(common) ?? -1;
      if (position <= last) return plan('静态父链跨越不同分支：' + name);
      last = position;
    }
    const scale = relativeScale(a.frame, b.frame);
    if (!scale || !relativeScale(a.axes, b.axes))
      return plan('骨骼或父链的坐标轴不兼容，请检查方向、镜像和缩放：' + name);
    bridge ||= a.path.length !== b.path.length;
    const worldRatio =
      (a.parent !== null || (a.path.length && b.path.length)) && a.length > 1e-5 && b.length > 1e-5
        ? b.length / a.length
        : ratio;
    const factor = worldRatio / scale;
    if (!Number.isFinite(factor) || factor <= 0) return plan('骨链位移比例无效：' + name);
    ratios[name] = factor;
    if (translation && Math.abs(factor - ratio) > 1e-5) local = true;
  }
  if (bridge) warnings.push('已跨过静态辅助骨，检查关节方向');
  if (Math.abs(ratio - 1) > 1e-5) warnings.push('整体位移按身高 ×' + Number(ratio.toFixed(3)));
  if (local) warnings.push('肢体位移按骨链长度单独缩放');
  return plan('');
}

// Build a local-pose clip in target coordinates before passing it through
// the existing event, atlas, attachment and full-playback validation.
export function adaptRetarget(source, target, clip, plan) {
  if (plan.error) throw Error(plan.error);
  const action = structuredClone(source.animations[clip]);
  action.bones = Object.fromEntries(
    plan.names.map(name => {
      const tracks = action.bones[name],
        ratio = plan.ratios[name];
      for (const channel of ['translate', 'translatex', 'translatey']) {
        for (const key of tracks[channel] ?? []) {
          for (const k of channel === 'translate' ? ['x', 'y'] : ['value']) if (Object.hasOwn(key, k)) key[k] *= ratio;
          if (Array.isArray(key.curve)) for (let i = 1; i < key.curve.length; i += 2) key.curve[i] *= ratio;
        }
      }
      return [plan.boneMap[name], tracks];
    })
  );
  return {
    format: source.format,
    skeleton: target.skeleton,
    bones: target.bones,
    events: source.events,
    animations: { [clip]: action }
  };
}
