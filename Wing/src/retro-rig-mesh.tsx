// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import type { Frame, Mesh } from './retro-rig-view';

export type MeshSelection = { slot: string; attachment: string; vertex?: number };

// Two paths handle a whole mesh. This avoids mounting a component (and two
// pointer listeners) for every vertex in a detailed character.
export function MeshOverlay({
  mesh,
  frame,
  selected,
  start
}: {
  mesh: Mesh;
  frame: Frame;
  selected?: number;
  start: (event: React.PointerEvent<SVGElement>, vertex: number) => void;
}) {
  const { positions, triangles } = mesh;
  const { origin, scale } = frame;
  const point = (i: number) => ({ x: origin.x + positions[i * 2] * scale, y: origin.y - positions[i * 2 + 1] * scale });
  const points = Array.from({ length: positions.length / 2 }, (_, i) => {
    const { x, y } = point(i);
    return x.toFixed(2) + ' ' + y.toFixed(2);
  });
  let edges = '';
  for (let i = 0; i < triangles.length; i += 3) {
    edges += 'M' + points[triangles[i]] + 'L' + points[triangles[i + 1]] + 'L' + points[triangles[i + 2]] + 'Z';
  }
  const current = selected !== undefined && points[selected] ? point(selected) : undefined;
  const vertices = points.map(p => 'M' + p + 'h.01').join('');
  function pick(e: React.PointerEvent<SVGPathElement>) {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = e.clientX - box.left,
      py = e.clientY - box.top;
    let best = Infinity,
      vertex = -1;
    for (let i = 0; i < positions.length / 2; i++) {
      const p = point(i);
      const distance = (p.x - px) ** 2 + (p.y - py) ** 2;
      if (distance < best) {
        best = distance;
        vertex = i;
      }
    }
    if (vertex >= 0) start(e, vertex);
  }
  return (
    <g className="rr-mesh" fill="none">
      <path d={edges} stroke="#062739" strokeWidth="2" opacity=".45" pointerEvents="none" />
      <path d={edges} stroke="#75eef2" strokeWidth="1" opacity=".8" pointerEvents="none" />
      <path d={vertices} stroke="#062739" strokeWidth="7" strokeLinecap="round" pointerEvents="none" />
      <path d={vertices} stroke="#84fbf5" strokeWidth="4" strokeLinecap="round" pointerEvents="none" />
      {current && <circle cx={current.x} cy={current.y} r={5} stroke="#062739" fill="#ffd252" pointerEvents="none" />}
      <path
        data-testid="retro-rig-vertices"
        d={vertices}
        stroke="transparent"
        strokeWidth="16"
        strokeLinecap="round"
        onPointerDown={pick}
        cursor="move"
      />
    </g>
  );
}
