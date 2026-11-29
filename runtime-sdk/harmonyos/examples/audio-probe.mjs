// SPDX-License-Identifier: Apache-2.0
// Four green panels mean actual output callbacks, dynamic levels, one-shot completion,
// and rejection/cancellation. This does not assert speaker audibility.
import { createEngine, Sprite } from '@egret/engine';

export async function openGame(host) {
  const width = 320, height = 192;
  const engine = await createEngine({ host });
  const scope = engine.createScope();
  const blocks = Array.from({ length: 4 }, (_, index) => {
    const sprite = scope.use(new Sprite());
    sprite.x = index * 80 + 10;
    sprite.y = 64;
    engine.stage.addChild(sprite);
    return sprite;
  });
  const color = (index, value) => blocks[index].graphics.clear().beginFill(value).drawRect(0,0,60,64).endFill();
  for (let i = 0; i < 4; i++) color(i, 0x554987);
  const green = 0x38bb72;
  const red = 0xd54a4a;
  const audio = host.audio;
  let id = 0, phase = 0, started = 0, lastAudible = 0, heardRight = false;
  const play = (args) => audio.play('cues.wav', args);
  return {
    width, height, pages: [],
    capture(tick) {
      if (!audio || !globalThis.EgretHarmonyAudio) {
        for (let i=0;i<4;i++) color(i,red);
      } else if (phase < 5) {
        const s = globalThis.EgretHarmonyAudio.stats();
        if (!phase) {
          id = play({first: 4800,count: 19200,loop:true,gain:0.5,pan:-1});
          started = tick; phase = 1;
        } else if (phase === 1 && s.audible > 0 && s.leftPeak === 4000 && s.rightPeak === 0) {
          color(0,green); audio.gain(id,1); audio.master(0.25);
          started=tick; phase=2;
        } else if (phase === 2 && s.leftPeak === 2000 && s.rightPeak === 0) {
          color(1,green); audio.stop(id); audio.master(1);
          id=play({first:4800,count:19200,pan:1}); started=tick; phase=3;
        } else if (phase === 3) {
          heardRight ||= s.rightPeak === 8000 && s.leftPeak === 0;
          if (heardRight && !audio.alive(id)) {
            color(2,green);
            const canceled=play({loop:true});
            id=play({first:200000});
            if (!canceled || !audio.stop(canceled) || audio.alive(canceled) || audio.play('../cues.wav') !== 0) {
              color(3,red); phase=5;
            } else { lastAudible=s.audible; started=tick; phase=4; }
          }
        } else if (phase === 4 && tick-started > 20 && !audio.alive(id)) {
          color(3,s.audible === lastAudible ? green : red); phase=5;
        }
        if (phase > 0 && phase < 5 && tick-started > 600) {
          color(phase-1,red); phase=5;
        }
      }
      return engine.captureSharedFrame({ width, height, clearColor: 0x28384b, clearAlpha: 1, outputAlpha: 'opaque' });
    },
    async close() { if (id && audio) audio.stop(id); try { scope.dispose(); } finally { await engine.dispose(); } }
  };
}
