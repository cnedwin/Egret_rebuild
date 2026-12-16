// SPDX-License-Identifier: Apache-2.0
import * as egret from '@egret/engine';
import { createBonesPlayer, createBonesRig, type BonesEvent } from '@egret/bones';
import { prepareBones, type MountedBones } from '@egret/bones/egret';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const rig = createBonesRig(skeleton, atlasText);
rig.pose({ layers: [{ animation: 'rise', speed: 2 }] });
const actor = createBonesPlayer(rig);
actor.setLayers([{ animation: 'rise', mask: ['tip'] }]);
actor.setConstraints([{ type: 'spring', bone: 'tip' }]);
// @ts-expect-error a layer mask contains bone names
actor.setLayers([{ animation: 'rise', mask: [1] }]);
const events: BonesEvent[] = actor.update(0.5);
actor.dispose();
export function mount(engine: egret.Engine): Promise<MountedBones> {
  return prepareBones(
    skeleton,
    atlasText
  )({
    egret,
    engine,
    parent: engine.stage,
    pageUrl: name => '/actors/' + name,
    initialize: player => player.play('rise')
  });
}
