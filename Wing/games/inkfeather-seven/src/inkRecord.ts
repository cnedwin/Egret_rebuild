/** 战斗墨印的存档编码和还原。 */
import type { InkMark } from './state.ts';

/** Millimetres for coordinates and radii, milliradians for the nib. */
export type SavedMark = [number, number, number, number];
const units = (value: number) => Math.round(value * 1000) || 0;

export function inkMark(x: number,z: number,radius: number,angle: number,brush: number): InkMark {
  return {x:units(x)/1000,z:units(z)/1000,radius:units(radius)/1000,angle:units(angle)/1000,brush};
}
export function packMark(mark: InkMark): SavedMark {
  const x=units(mark.x), z=units(mark.z), angle=units(mark.angle), radius=units(mark.radius);
  return [x,z,angle,radius*8+mark.brush];
}
export function unpackMark(mark: SavedMark): InkMark {
  const [x,z,angle,brushRadius]=mark;
  return {x:x/1000,z:z/1000,angle:angle/1000,radius:Math.floor(brushRadius/8)/1000,brush:brushRadius%8};
}
