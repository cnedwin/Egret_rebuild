# Author a first clip

[简体中文](animate.zh-CN.md) · [Mount in a game](playback.md)

Make the included kite sway over half a second. Clone the source, add horizontal motion on the existing tip bone and reuse the declared crest marker. Check timing before preparing textures.

```js
import { createBonesPlayer, createBonesRig } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const doc = structuredClone(skeleton);
doc.animations.sway = {
  bones: { tip: { translatex: [{ time: 0, value: 0 }, { time: 0.25, value: 8 }, { time: 0.5, value: 0 }] } },
  events: [{ name: 'crest', time: 0.25 }]
};
const player = createBonesPlayer(createBonesRig(doc, atlasText));
try {
  player.play('sway', { loop: false });
  console.log(player.update(0.25)[0].name, player.pose().bones[1].worldX);
  player.update(0.25);
  console.log(player.complete, player.pose().bones[1].worldX);
} finally {
  player.dispose();
}
```

At 0.25 seconds expect crest and X = 8. At 0.5 seconds the clip is complete and X returns to 0. Edit the middle value for amplitude. To change timing move the keys and marker together in seconds. Two characters may share a compiled rig. Give each a separate player driven once per game tick.
