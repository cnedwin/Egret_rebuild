// SPDX-License-Identifier: Apache-2.0
import * as egret from '@egret/engine';
import { createBonesPlayer, createBonesPoseCache, createBonesRig, type BonesEvent } from '@egret/bones';
import { prepareBones, type BonesIdleBounds, type MountedBones, type PreparedBones } from '@egret/bones/egret';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const rig = createBonesRig(skeleton, atlasText);
rig.pose({ layers: [{ animation: 'rise', speed: 2 }] });
const actor = createBonesPlayer(rig);
const cache = createBonesPoseCache(rig, pose => {
  const draw = pose.draws[0]!;
  return egret.createSharedGeometry2D({
    positions: new Float32Array(draw.positions),
    uvs: new Float32Array(draw.uvs),
    lightColors: new Float32Array(draw.vertexCount * 4).fill(1),
    darkColors: new Float32Array(draw.vertexCount * 3),
    indices: new Uint16Array(draw.triangles)
  });
});
const vertices: number = cache.sample(actor).vertexCount;
const hits: number = cache.stats().hits;
cache.clear();
const pose = rig.renderPose({ animation: 'rise' }, { regionBindings: true });
const weights: Float32Array | undefined = pose.draws[0]?.binding?.buffers().influences;
// @ts-expect-error region bindings require a boolean
rig.renderPose({}, { regionBindings: 1 });
// @ts-expect-error a mutable pose has no shared geometry byte count
createBonesPoseCache(rig, sample => sample);
actor.setLayers([{ animation: 'rise', mask: ['tip'] }]);
actor.setConstraints([{ type: 'spring', bone: 'tip' }]);
// @ts-expect-error a layer mask contains bone names
actor.setLayers([{ animation: 'rise', mask: [1] }]);
const events: BonesEvent[] = actor.update(0.5);
actor.dispose();

const prepared = prepareBones(skeleton, atlasText) satisfies PreparedBones;
const bounds = prepared.idleBounds();
// @ts-expect-error a rig can have no idle pose
const required: BonesIdleBounds = bounds;
if (bounds) {
  const center: [number, number] = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
  // @ts-expect-error the cached rectangle is read-only
  bounds.width = 0;
}
export function mount(engine: egret.Engine): Promise<MountedBones> {
  return prepared({
    egret,
    engine,
    parent: engine.stage,
    pageUrl: name => '/actors/' + name,
    initialize: player => player.play('rise')
  });
}
