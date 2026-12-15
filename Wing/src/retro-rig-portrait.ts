// SPDX-License-Identifier: Apache-2.0
import type { Artwork } from './retro-rig-import';

export const jointNames = {
  head: '颈部',
  body: '腰腹',
  arm: '右肩',
  back_arm: '左肩',
  leg: '右髋',
  back_leg: '左髋',
  elbow: '右肘',
  back_elbow: '左肘',
  knee: '右膝',
  back_knee: '左膝'
};
export type JointName = keyof typeof jointNames;
export type Position = [number, number];
export type Joints = Partial<Record<JointName, Position>>;
export type Size = { width: number; height: number };
export type Guides = { left: Position[]; right: Position[]; hem: number };
export type Prepared = { data: string; joints: Joints; guides?: Guides; reviewed?: boolean };
export type Marker = JointName | 'hem' | `${'left' | 'right'}${number}`;

export function readGuides(input: unknown, size: Size): Guides | undefined {
  if (input === undefined) return;
  const guides = input as Guides;
  const { width, height } = size;
  const validPixel = (v: number, extent: number) => Number.isInteger(v) && v >= 0 && v < extent;
  if (
    !guides ||
    Object.keys(guides).length !== 3 ||
    !validPixel(guides.hem, height) ||
    ![guides.left, guides.right].every(
      line =>
        Array.isArray(line) &&
        line.length >= 3 &&
        line.length <= 9 &&
        line.every(
          (p, i) =>
            Array.isArray(p) &&
            p.length === 2 &&
            validPixel(p[0], width) &&
            validPixel(p[1], height) &&
            (i === 0 || line[i - 1][1] < p[1])
        )
    )
  )
    throw Error('原画分界线无效，请重新估算。');
  return guides;
}
export function seamMarkers({ left, right, hem }: Guides, center: number): Partial<Record<Marker, Position>> {
  const points: Partial<Record<Marker, Position>> = { hem: [center, hem] };
  left.forEach((p, i) => {
    points[`left${i}`] = p;
  });
  right.forEach((p, i) => {
    points[`right${i}`] = p;
  });
  return points;
}
export function markerLabel(name: Marker) {
  if (name === 'hem') return '衣摆下缘';
  if (name in jointNames) return jointNames[name as JointName];
  return (name.startsWith('left') ? '左臂' : '右臂') + '内缘 ' + (Number(name.slice(-1)) + 1);
}
export function editMarker(prepared: Prepared, name: Marker, [x, y]: Position): Prepared {
  if (name in jointNames) return { ...prepared, joints: { ...prepared.joints, [name]: [x, y] } };
  const guides = prepared.guides!;
  if (name === 'hem') return { ...prepared, reviewed: false, guides: { ...guides, hem: y } };
  const side = name.startsWith('left') ? 'left' : 'right';
  const i = Number(name.slice(-1));
  const line = guides[side].slice();
  const floor = line[i - 1]?.[1] ?? -1;
  const ceil = line[i + 1]?.[1] ?? Infinity;
  line[i] = [x, Math.max(floor + 1, Math.min(ceil - 1, y))];
  return { ...prepared, reviewed: false, guides: { ...guides, [side]: line } };
}
export function changeBend(
  prepared: Prepared,
  name: Marker,
  delta: 1 | -1
): { prepared: Prepared; current: Marker } | undefined {
  const guides = prepared.guides;
  if (!guides || !/^(left|right)[0-8]$/.test(name)) return;
  const side = name.startsWith('left') ? 'left' : 'right';
  const line = guides[side].slice();
  const index = Number(name.slice(-1));
  if (!line[index]) return;
  let select = index;
  if (delta === 1) {
    if (line.length >= 9) return;
    select = Math.min(index + 1, line.length - 1);
    const [x0, y0] = line[select - 1],
      [x1, y1] = line[select];
    if (y1 - y0 < 2) return;
    const y = Math.floor((y0 + y1) / 2);
    line.splice(select, 0, [Math.round(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)), y]);
  } else {
    if (line.length <= 3 || !index || index === line.length - 1) return;
    line.splice(index, 1);
  }
  return {
    prepared: { ...prepared, reviewed: false, guides: { ...guides, [side]: line } },
    current: `${side}${select}`
  };
}

export function portraitReady(prepared: Prepared | null) {
  return !!prepared && (!prepared.guides || prepared.reviewed === true);
}

// Check the header before the browser allocates an image or encodes a large upload.
// The local decoder still validates the pixels and silhouette authoritatively.
export async function portraitHeader(files: File[]): Promise<Size> {
  const file = files[0];
  if (files.length !== 1 || !file || !/\.png$/i.test(file.name)) throw Error('请选择一张透明背景的 PNG 原画。');
  if (file.size > 12 * 1024 * 1024) throw Error('原画文件不能超过 12 MiB。');
  const v = new DataView(await file.slice(0, 33).arrayBuffer());
  if (
    v.byteLength !== 33 ||
    v.getUint32(0) !== 0x89504e47 ||
    v.getUint32(4) !== 0x0d0a1a0a ||
    v.getUint32(8) !== 13 ||
    v.getUint32(12) !== 0x49484452
  )
    throw Error('文件不是有效的 PNG 图片。');
  const width = v.getUint32(16),
    height = v.getUint32(20);
  if (width < 24 || height < 64) throw Error('人物轮廓至少需宽 24、高 64 像素。');
  if (Math.max(width, height) > 4096 || width * height > 2048 * 2048)
    throw Error('原画总像素不能超过 2048 × 2048，最长边不能超过 4096。');
  return { width, height };
}

const required: JointName[] = ['head', 'body', 'arm', 'back_arm', 'leg', 'back_leg'];
export function readEstimate(value: unknown, size: Size): Joints {
  const result = value as (Partial<Size> & { joints?: Joints }) | null;
  const { width, height } = size;
  if (
    result?.width !== width ||
    result?.height !== height ||
    !result.joints ||
    required.some(name => !Object.hasOwn(result.joints!, name))
  )
    throw Error('没有得到与原画相符的完整关节，请重新估算。');
  for (const [name, point] of Object.entries(result.joints)) {
    if (
      !Object.hasOwn(jointNames, name) ||
      !Array.isArray(point) ||
      point.length !== 2 ||
      !point.every(Number.isFinite) ||
      point[0] < 0 ||
      point[0] > width - 1 ||
      point[1] < 0 ||
      point[1] > height - 1
    )
      throw Error('关节坐标无效，请重新估算。');
  }
  return result.joints;
}

// Use the size of the displayed artwork, excluding the stage's letterboxing.
// Deltas keep the point under the same part of the handle during a drag.
export function moveJoint([x, y]: Position, dx: number, dy: number, size: Size, view: Size): Position {
  const pixel = (start: number, delta: number, extent: number, display: number) =>
    Math.max(0, Math.min(extent - 1, start + Math.round((delta * extent) / Math.max(1, display))));
  return [pixel(x, dx, size.width, view.width), pixel(y, dy, size.height, view.height)];
}

export function nudgeJoint(point: Position, key: string, shift: boolean, size: Size) {
  const step = shift ? 10 : 1;
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  return dx || dy ? moveJoint(point, dx, dy, size, size) : null;
}

export function portraitArtwork(data: string, joints?: Joints, guides?: Guides): Artwork {
  const artwork = [{ path: 'source/character.png', data }];
  // The checked schema contains only ASCII keys and finite numbers.
  if (joints) artwork.push({ path: 'joints.json', data: btoa(JSON.stringify({ joints, guides })) });
  return artwork;
}
