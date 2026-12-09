// SPDX-License-Identifier: Apache-2.0
// Cross-sections of a continuous forearm, found on its own alpha silhouette, to check it keeps its width when it bends.
const STATIONS = [0.45, 0.55, 0.65, 0.75, 0.85];
const ALPHA_CUTOFF = 128;
const RAY_STEP = 0.5;

function fail(message) {
  throw new Error('Forearm width: ' + message);
}
function opaque(image, x, y) {
  const px = Math.floor(x),
    py = Math.floor(y);
  return (
    px >= 0 &&
    px < image.width &&
    py >= 0 &&
    py < image.height &&
    image.data[(py * image.width + px) * 4 + 3] >= ALPHA_CUTOFF
  );
}
/** The distance along a ray to the last opaque point of the run that starts at the centre. */
function edge(image, [x, y], [dx, dy]) {
  let distance = RAY_STEP;
  // A ray never runs further than the image is wide and tall together.
  const limit = image.width + image.height;
  while (distance < limit && opaque(image, x + distance * dx, y + distance * dy)) distance += RAY_STEP;
  return distance - RAY_STEP;
}
function local(point, left, top, name) {
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite))
    fail(name + ' needs finite elbow and wrist pivots');
  return [point[0] - left, point[1] - top];
}

function probes(part, image, tolerance) {
  const { name } = part;
  if (image.width !== part.width || image.height !== part.height) fail('image size differs from the crop of ' + name);
  const elbow = local(part.pivot, part.left, part.top, name);
  const wrist = local(part.mesh_joint?.pivot, part.left, part.top, name);
  const dx = wrist[0] - elbow[0],
    dy = wrist[1] - elbow[1],
    length = Math.hypot(dx, dy);
  if (!(length > 0) || ![elbow, wrist].every(([x, y]) => x >= 0 && x < image.width && y >= 0 && y < image.height))
    fail(name + ' needs distinct elbow and wrist inside its image');
  const tx = dx / length,
    ty = dy / length,
    nx = -ty,
    ny = tx;
  const reach = Math.min(length * 0.05, 16);
  const uv = ([x, y]) => [Math.round((x / image.width) * 1e7) / 1e7, Math.round((y / image.height) * 1e7) / 1e7];
  const result = [];
  STATIONS.forEach((fraction, i) => {
    const x = elbow[0] + dx * fraction,
      y = elbow[1] + dy * fraction;
    if (!opaque(image, x, y)) return;
    const minus = edge(image, [x, y], [-nx, -ny]),
      plus = edge(image, [x, y], [nx, ny]);
    const span = minus + plus;
    if (Math.min(minus, plus) < 1 || !(span >= 3 && span <= length * 0.8)) return;
    const mid = (plus - minus) / 2,
      cx = x + mid * nx,
      cy = y + mid * ny;
    const axis = [
      [cx - reach * tx, cy - reach * ty],
      [cx + reach * tx, cy + reach * ty]
    ];
    if (!axis.every(([ax, ay]) => opaque(image, ax, ay))) return;
    result.push({
      id: name + '_width_' + (i + 1),
      slot: name,
      points: [uv([x - minus * nx, y - minus * ny]), uv([x + plus * nx, y + plus * ny])],
      axis: axis.map(uv),
      maxRelativeChange: tolerance
    });
  });
  if (result.length < 3)
    fail('cannot find three reliable widths of ' + name + '; check its alpha and elbow/wrist pivots');
  return result;
}

/** Width probes for the configured parts: `[{part, maxRelativeChange}]`. */
export function widthProbes(parts, readImage, settings) {
  if (!Array.isArray(settings)) fail('settings list parts and their allowed change');
  const byName = new Map(parts.map(part => [part.name, part]));
  const seen = new Set();
  return settings.flatMap(setting => {
    const part = byName.get(setting?.part);
    if (!part || seen.has(setting.part)) fail('unknown or repeated part ' + setting?.part);
    if (!Number.isFinite(setting.maxRelativeChange) || setting.maxRelativeChange < 0)
      fail(setting.part + ' needs a finite, non-negative allowed change');
    seen.add(setting.part);
    return probes(part, readImage(part.file), setting.maxRelativeChange);
  });
}
