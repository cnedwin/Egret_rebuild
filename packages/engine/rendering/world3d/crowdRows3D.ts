// SPDX-License-Identifier: Apache-2.0
// A private mask shared by draw compaction and ray picking. Keeping this apart from
// playback lets picking see an immediate handoff without depending on animation.
import type { InstancedMesh3D } from './Mesh3D.js';

const rows = new WeakMap<InstancedMesh3D, Set<number>>();

export function liveCrowdRows3D(mesh: InstancedMesh3D): ReadonlySet<number> | undefined {
  return rows.get(mesh);
}

export function setCrowdLive3D(mesh: InstancedMesh3D, index: number, live: boolean): void {
  let active = rows.get(mesh);
  if (live) {
    if (!active) rows.set(mesh, (active = new Set()));
    active.add(index);
  } else if (active?.delete(index) && active.size === 0) rows.delete(mesh);
}
