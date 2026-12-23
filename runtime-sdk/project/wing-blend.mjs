// SPDX-License-Identifier: Apache-2.0
// A page mixes colours by their sRGB codes unless a game asks for linear light. A player mixes linear light. The two
// agree where something covers all of what is under it, or nothing. In between they do not: under a black veil of a
// half, a page keeps half of a colour's code, and a player nearly three quarters. So a fill of one colour gets the
// opacity here with which it looks in a player as it does in a page: nearly so over any background for a dark fill,
// and for others about as near as one opacity comes over all of them.
const toLight = code => code <= .04045 ? code / 12.92 : ((code + .055) / 1.055) ** 2.4;
const toCode = light => light <= .0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - .055;

/** The opacity in linear light of a colour whose three codes have this mean. A bright one has mostly dark under it. */
export function opacityInLight(mean, opacity) {
  const under = .6 - .3 * mean, from = toLight(under), to = toLight(mean);
  return Math.abs(to - from) < .001 ? opacity : (toLight(mean * opacity + under * (1 - opacity)) - from) / (to - from);
}

const meshes = new WeakMap();
/** A mesh of plain colours for linear light, with the opacity and the colour of the corner that covers most. */
function lit(mesh) {
  let found = meshes.get(mesh);
  if (found === undefined) {
    const {lightColors:colors, vertexCount} = mesh;
    let copy, most = 0, main = 0, mean = 0, red, green, blue;
    for (let i = 0; i < 4 * vertexCount; i += 4) {
      const opacity = colors[i + 3];
      if (opacity === 0 || (opacity === 1 && most === 1)) continue;
      if (colors[i] !== red || colors[i + 1] !== green || colors[i + 2] !== blue) {
        [red, green, blue] = [colors[i], colors[i + 1], colors[i + 2]];
        mean = (toCode(red) + toCode(green) + toCode(blue)) / 3;
      }
      if (opacity > most) [most, main] = [opacity, mean];
      if (opacity < 1) (copy ??= colors.slice())[i + 3] = opacityInLight(mean, opacity);
    }
    meshes.set(mesh, found = {mesh:copy === undefined ? mesh : {...mesh, lightColors:copy}, most, main});
  }
  return found;
}

/** Makes the fills of a frame look in a player as they do in a page that mixes colours by their codes. */
export function wingBlend() {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap();
  let last, result;
  function again(command, mesh, opacityOf) {
    let kept = made.get(command);
    if (kept === undefined || kept.mesh !== mesh) made.set(command, kept = {mesh, next:{...command, ...opacityOf()}});
    return kept.next;
  }
  return frame => {
    if (frame === last) return result;
    last = frame;
    let {commands, geometries} = frame;
    frame.commands.forEach((command, i) => {
      const {kind, opacity, geometryIndex} = command;
      if ((kind !== 'rect' && kind !== 'mesh') || opacity === 0 || frame.materials[command.materialIndex].blend !== 'normal') return;
      let next = command;
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command;
        if (opacity * fillAlpha === 0 || opacity * fillAlpha === 1) return;
        const mean = ((fillColor >>> 16) + (fillColor >>> 8 & 255) + (fillColor & 255)) / 765;
        next = again(command, undefined, () => ({opacity:opacityInLight(mean, opacity * fillAlpha), fillAlpha:1}));
      } else if (frame.pages[frame.regions[command.regionIndex].pageIndex].builtin === 'solid-white') {
        const source = frame.geometries[geometryIndex], {mesh, most, main} = lit(source);
        if (mesh !== source) {
          if (geometries === frame.geometries) geometries = [...geometries];
          geometries[geometryIndex] = mesh;
        }
        if (opacity < 1 && most > 0)
          next = again(command, source, () => ({opacity:opacityInLight(main, opacity * most) / opacityInLight(main, most)}));
      }
      if (next === command) return;
      if (commands === frame.commands) commands = [...commands];
      commands[i] = next;
    });
    return result = commands === frame.commands && geometries === frame.geometries ? frame : {...frame, commands, geometries};
  };
}
