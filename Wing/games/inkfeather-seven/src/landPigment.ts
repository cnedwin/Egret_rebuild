/** Low-frequency pigment is fixed to world metres, so the paper never swims
 * under a moving camera. These are diffuse reflectances in linear RGB. */
export function groundWash(x: number, z: number, snow: boolean) {
  const curl = Math.sin(x * .23 - z * .08) + .54 * Math.sin(x * .49 + z * .26);
  const sweep = z * (snow ? .59 : .38) + x * (snow ? -.19 : .23) + curl;
  const basin = .5 + .5 * Math.sin(sweep + .48 * Math.sin(z * .67));
  const broken = .5 + .5 * Math.cos(.29 * x + .42 * z + curl);
  const pool = basin * basin * (.42 + .58 * broken);
  const dryingEdge = Math.exp(-((basin - .78) ** 2) / .0045) * broken;
  return (snow ? .65 : .52) - (snow ? .27 : .31) * pool - .074 * dryingEdge;
}

// Separate relief planes give each ridge its own parallax and pigment dilution.
export const mountainWashes = [
  { distance: 71, depth: 9, shift: 16, height: 10.4, grey: 166, foothill: 208 },
  { distance: 48, depth: 7, shift: -9, height: 6.8, grey: 133, foothill: 190 },
  { distance: 28, depth: 5, shift: 29, height: 3.9, grey: 102, foothill: 177 }
] as const;

/** Terrain UVs span the whole height field. Preserve brush size as map size
 * and chunk count change, including the terrain outside the playable border. */
export function paperRepeat(width:number,depth:number,uvScale:number,snow:boolean):[number,number] {
  const span=snow?21:18;
  return [width/(span*uvScale),depth/(span*uvScale)];
}
