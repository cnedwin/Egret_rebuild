// SPDX-License-Identifier: Apache-2.0
// A moving paper kite. No network, art download or editor is needed for pose sampling.
import { createBonesPlayer, createBonesRig } from '../egret-bones.mjs';

export const atlasText = 'paper.png\nsize: 16, 16\nkite\nbounds: 0,0,16,16\n';
export const skeleton = {
  format: 'egret.bones/1',
  skeleton: { width: 16, height: 16 },
  bones: [{ name: 'root' }, { name: 'tip', parent: 'root' }],
  slots: [{ name: 'paper', bone: 'tip', attachment: 'kite' }],
  skins: [{ name: 'default', attachments: { paper: { kite: { width: 16, height: 16 } } } }],
  events: { crest: {} },
  animations: {
    rise: {
      bones: { tip: { translatey: [{}, { time: 0.5, value: 12 }, { time: 1 }] } },
      events: [{ name: 'crest', time: 0.5 }]
    }
  }
};

export function sampleKite() {
  const rig = createBonesRig(skeleton, atlasText);
  const actor = createBonesPlayer(rig);
  try {
    actor.play('rise');
    const events = actor.update(0.5);
    return { y: actor.pose().bones[1].worldY, events: events.map(event => event.name) };
  } finally {
    actor.dispose();
  }
}
