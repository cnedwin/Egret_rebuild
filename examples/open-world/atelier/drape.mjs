// SPDX-License-Identifier: Apache-2.0
// Resolve the lowest folds in actor space. Sample the hem and intermediate
// pleats through the actual skin weights. No readback and no changes to the rig.
export function floorDrape(W, actor, sheet) {
  const { bones, inverseBindMatrices } = actor.figure.skeleton;
  const { hemStart, count, col, positions: p, weights, joints, plain } = sheet;
  const radii = [0, 0.08, 0.32, 0.68, 1],
    strands = [],
    links = [];
  const matrix = () => new Float32Array(16);
  const inv = matrix(),
    scratch = matrix();
  const local = bones.map((bone, i) => {
    const match = /^coat(\d+)_(\d+)$/.exec(bone.name);
    if (!match) return null;
    const [, id, k] = match,
      chain = (strands[+id] ??= { lift: 0, parts: [] });
    const bind = W.mat4Multiply(matrix(), inverseBindMatrices.subarray(i * 16, i * 16 + 16), plain.bindMatrix);
    const link = { bone, chain, k: +k, bind, pose: matrix(), actor: matrix() };
    chain.parts.push(link);
    links.push(link);
    return link;
  });
  const samples = [];
  for (let row = count - 1; row >= count * 0.28; row -= 2) {
    for (let c = 0; c < col; c++) {
      const i = hemStart + row * col + c,
        influence = [];
      let factor = 0;
      for (let j = i * 4; j < i * 4 + 4; j++) {
        const link = local[joints[j]],
          w = weights[j];
        if (!link || !w) continue;
        influence.push({ link, w });
        factor += radii[link.k] * w;
      }
      if (factor > 0.03) samples.push({ at: 3 * i, factor, influence });
    }
  }
  const band = strands.filter(Boolean);
  return () => {
    const a = actor.actions,
      move = a.name;
    if (a.blend >= 1 && move !== 'crouch' && move !== 'jump' && move !== 'guard' && move !== 'crawl' && move !== 'hit')
      return;
    actor.object.updateWorldMatrix();
    if (!W.mat4Invert(inv, actor.object.matrixWorld)) return;
    for (const link of links) {
      link.bone.updateWorldMatrix();
      W.mat4Multiply(link.actor, inv, link.bone.matrixWorld);
      W.mat4Multiply(link.pose, link.actor, link.bind);
      link.chain.lift = 0;
    }
    let contact = false;
    for (const { at, factor, influence } of samples) {
      const x = p[at],
        y = p[at + 1],
        z = p[at + 2];
      let h = 0;
      for (const { link, w } of influence) {
        const m = link.pose;
        h += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      }
      if (h >= 0.004) continue;
      contact = true;
      const lift = (0.004 - h) / factor;
      for (const { link } of influence) link.chain.lift = Math.max(link.chain.lift, lift);
    }
    if (!contact) return;
    for (let i = 0; i < band.length; i++) {
      const { parts, lift } = band[i];
      const room = Math.max(lift, 0.55 * (band[i - 1]?.lift ?? 0), 0.55 * (band[i + 1]?.lift ?? 0));
      if (!room) continue;
      for (const { bone, k } of parts) {
        if (k === 0) continue;
        // Express actor up in the joint parent's frame. A prone pelvis has
        // a different local up, even if the actor stands on level ground.
        const m = parts[k - 1].actor,
          h = room * (radii[k] - radii[k - 1]);
        if (!W.mat4Invert(scratch, m)) continue;
        const v = bone.position;
        bone.setPosition(v[0] + scratch[4] * h, v[1] + scratch[5] * h, v[2] + scratch[6] * h);
      }
    }
  };
}
