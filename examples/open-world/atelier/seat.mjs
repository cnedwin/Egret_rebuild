// SPDX-License-Identifier: Apache-2.0
// Shape the four free rows of each coat chain in the pelvis frame.
// Keep the first link pinned to the sash. Both sides of the opening
// keep their own weights; the under-panel shares their offsets.
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export function seatCloth(coat, b, leg, profile, longFront, W, blend = false) {
  const hip = blend ? 0.159 * leg : b.hips.position[1];
  shapeLap(coat, leg, profile === 'slender', longFront, hip);
}
// In a settled seat the coat chains are pure translations. Record their
// absolute corrections once, without touching any animated joint.
export function lapOffsets(figure, id) {
  const b = figure.bones,
    leg = (-b.shinR.position[1] - b.footR.position[1]) / 0.84;
  const offsets = new Float32Array(3 * figure.skeleton.bones.length),
    coat = [];
  figure.skeleton.bones.forEach((bone, index) => {
    const match = /^coat\d+_(\d+)$/.exec(bone.name);
    if (match) coat.push({ i: +match[1], index });
  });
  shapeLap(coat, leg, id < 2, id === 0 || id === 2, 0.159 * leg, offsets);
  return offsets;
}
function shapeLap(coat, leg, slender, longFront, hip, offsets) {
  const short = !slender && !longFront;
  const length = slender ? (longFront ? 0.51 : 0.29) : longFront ? 0.47 : 0.07;
  const split = slender ? (longFront ? 0.008 : 0.053) : longFront ? 0.002 : 0.105;
  const fall = ((0.022 + 0.33 * leg) * length) / 0.515;
  const train = slender ? (longFront ? 0.222 : 0.187) : 0;
  let dx = 0,
    dy = 0,
    dz = 0;
  for (let k = 0; k < coat.length; k++) {
    const { n, i, bind } = coat[k];
    if (!offsets) n.setQuaternion(0, 0, 0, 1);
    if (!i) {
      dx = dy = dz = 0;
      if (!offsets) n.setPosition(bind[0], bind[1], bind[2]);
      continue;
    }
    const angle = ((k - i + 2.5) * 2 * Math.PI) / coat.length;
    const v = i / 4,
      c = Math.cos(angle),
      s = Math.sin(angle),
      back = smooth(-c * 1.28);
    const lap = smooth((c + 0.18) / 0.77);
    // Recover each seam height before posing. The fitted dress has a
    // curved hem and the short coat finishes above the boots.
    const rest =
      (0.08 - 0.64 * v) * leg +
      (0.5 * (1 + c) * split - fall) * v * v +
      (slender ? 0.044 * back * smooth((v - 0.31) / 0.68) * v : 0);
    // The knees carry the bias. Let the central fold fall between
    // them while the short officer's fronts open over the crossed boots.
    const crease = smooth((c - 0.71) / 0.22),
      knee = smooth((c - 0.25) / 0.37) * (1 - crease);
    const ridge = Math.sin(5 * angle + 0.65) * 0.008 + Math.cos(7 * angle) * 0.006;
    const floor = 0.008 + 0.005 * Math.cos(4 * angle);
    const height =
      i === 1
        ? 0.098 + 0.158 * lap - 0.033 * crease + 0.008 * knee
        : i === 2
          ? 0.038 + 0.195 * lap + 0.036 * knee - 0.006 * crease
          : i === 3
            ? 0.023 + lap * (short ? 0.103 : 0.079) + 0.046 * knee - 0.006 * crease
            : floor + (short ? 0.029 * crease : 0);
    const width = i === 1 ? 0.017 : i === 2 ? 0.245 : i === 3 ? 0.31 : 0.317;
    const forward = i === 1 ? 0.019 : i === 2 ? 0.245 : i === 3 ? 0.372 : 0.383;
    const skirt =
      (i === 1 ? 0.025 : i === 2 ? 0.071 : i === 3 ? 0.103 : 0.113) - train * 0.74 * smooth((v - 0.38) / 0.62);
    const x =
      s * width * leg * (0.38 + 0.62 * lap) * smooth((Math.abs(s) - 0.25) / 0.37) -
      (short ? 0.021 * Math.sign(s) * crease * v * v : 0);
    const z = c >= 0 ? c * forward * leg + 0.079 * lap * v - 0.037 * crease * v * v : c * skirt * leg + 0.063 * lap * v;
    const y = height * leg + (i < 4 ? ridge : 0) - hip - rest;
    if (offsets) {
      const j = coat[k].index * 3;
      offsets[j] = x;
      offsets[j + 1] = y;
      offsets[j + 2] = z;
      continue;
    }
    // Convert absolute station offsets to parent-relative translations.
    n.setPosition(bind[0] + x - dx, bind[1] + y - dy, bind[2] + z - dz);
    dx = x;
    dy = y;
    dz = z;
  }
}
