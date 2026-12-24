import type { PlayGame, Sprite } from '@egret/2d';
import { Gallery } from './board-view.ts';
import { glowDisc, lightOf } from './lights.ts';
import { lampFringe } from './portrait-ink.ts';
import { fine } from './pen.ts';

/** Lamp centres and their waterlines in the 470 × 300 arrival print. */
export function arrivalLights(game:PlayGame, frame:Sprite) {
  const lights=game.sprite(undefined,frame);
  const reflections=game.sprite(undefined,lights);
  for(const [x,y,r,water] of [[81,63,21,206],[223,65,20,206],[363,63,21,206]]) {
    game.sprite(fine(g=>g.beginRadialGradientFill(x,y,r*2,[
      {offset:0,color:0xffedac,alpha:.95},{offset:.32,color:0xffb449,alpha:.65},
      {offset:1,color:0xff9235,alpha:0}]).drawCircle(x,y,r*2).endFill()),lights);
    for(let j=0;j<9;j++) {
      const width=(2+j*.52)*r*.22*(1+.32*Math.cos(j*3.7));
      const left=x+Math.sin(j*2.4)*width*.46-width/2;
      reflections.graphics.beginFill(j%3?0xffb653:0xffe7a2,.76-j*.056)
        .drawEllipse(left,water+j*(r*.28+.8),width,1+j*.12).endFill();
    }
  }
  return (level:number,t:number)=>{
    lights.alpha=level;
    reflections.x=Math.sin(t*4)*1.25;
    reflections.alpha=.9+.1*Math.cos(t*5);
  };
}

const printHeight=286;
/** Moving layers of the same woodcut as the battle, above the words of a result. */
export function bridgeLight(game: PlayGame, art: Gallery, lit: boolean, backdrop: string, layer?: Sprite) {
  const frame = game.sprite(undefined,layer);
  const landscape = art.picture(frame, backdrop, 225, 140, 470, 300,'cover');
  const ferry = backdrop === 'bg-ferry';
  const strips = Array.from({length: ferry ? 15 : 8}, (_, i) => {
    const y = ferry ? 70 + i * 8 : 185 + i * 9;
    const row = game.sprite(undefined, frame);
    // Leave the carved gunwale and canopy intact; shear only the exposed river.
    row.clipRect = {x: 0, y, width: ferry ? (i < 2 ? 225 : 175) : 450, height: ferry ? 8 : 9};
    return art.picture(row, backdrop, 225, 140, 470, 300,'cover');
  });
  // Buildings stand behind the other two gates: the air over them trembles, where the river runs.
  const sway = ferry ? 1 : .3;
  const hearth = backdrop === 'bg-furnace';
  const arrival = backdrop === 'bg-arrival';
  const fire = game.sprite(fine(g=>glowDisc(g,0,0,78,0xff7a2c,.62)), frame);
  fire.blendMode = 'add';
  fire.visible = hearth;
  const embers = Array.from({length: arrival ? 0 : 9}, (_, i) =>
    game.sprite(fine(g => g.beginFill(i % 3 ? 0xe6974f : 0xffce79)
      .drawEllipse(-1,-1.4,1.2 + i % 2,2.6).endFill()), frame));

  const rod = game.sprite(fine(g => {
    g.lineStyle(2,0x452b20).moveTo(0,0).lineTo(0,35)
      .lineStyle(.8,0xdba662).moveTo(1,0).lineTo(1,35);
  }),frame);
  rod.y = -4;
  rod.visible = !arrival;
  const lantern = game.sprite(undefined,rod);
  lantern.y = 34;
  const halo = lightOf(game,lantern,0xffab3a,86);
  halo.y = 45;
  art.picture(lantern,'icon-lamp',0,47,65,96);
  const fringe = game.sprite(fine(lampFringe),lantern);
  fringe.y = 91; fringe.scaleX = 1.25; fringe.scaleY = 1.4;
  const shade = game.rect(225,143,450,286,0x1a2531,frame);
  shade.alpha = lit ? 0 : .25;
  const glows=game.sprite(undefined,frame);
  const lamps=arrival ? arrivalLights(game,glows) : undefined;
  let time = 0;
  return {
    /** Fills the print's column between two heights: a taller window shows it larger, cut at both sides. */
    place(top:number, bottom:number) {
      const scale=Math.max(1,(bottom-top)/printHeight), width=450/scale, left=(450-width)/2;
      frame.scaleX=frame.scaleY=scale;
      frame.x=-left*scale; frame.y=top;
      frame.clipRect={x:left,y:0,width,height:(bottom-top)/scale};
      // The hanging lamp stays inside what is left of the print.
      rod.x=left+70;
    },
    step(dt: number) {
      time += dt * (game.reducedMotion ? .35 : 1);
      const t = time;
      const ember = lit ? 1 : Math.max(0,1-t/.85);
      const travel = game.reducedMotion ? 0 : 1;
      landscape.x = 225 + Math.sin(t * 1.05) * (ferry ? 7 : 4) * travel;
      landscape.y = 140 + Math.sin(t * 1.38) * (ferry ? 3 : 1.8) * travel;
      glows.x=landscape.x-225;
      glows.y=landscape.y-140;
      lamps?.(1,t*travel);
      strips.forEach((line, i) => {
        line.x = landscape.x + Math.sin(t * (2.4 + .04*i) + i * .62) * (2 + .50*i)*travel*sway;
        line.y = landscape.y + Math.cos(t * 1.8 + i * .8) * (.4 + i*.10)*travel*sway;
      });
      const flicker = (Math.sin(t*4.8) + .4*Math.sin(t*8.6))*travel;
      fire.alpha = (.66 + flicker*.2)*ember;
      fire.scaleY = .62 + flicker*.05;
      fire.x = landscape.x + 27;
      fire.y = landscape.y + 62;
      rod.rotation = Math.sin(t * 1.74) * (game.reducedMotion ? 1 : 8.6);
      lantern.rotation = Math.sin(t * 1.74 - .8) * (game.reducedMotion ? 1 : 4.4);
      lantern.alpha = .52 + (.42 + Math.sin(t * 3.25)*.06)*ember;
      halo.alpha = (.5 + flicker*.1)*ember;
      fringe.rotation = Math.sin(t * 2.9 - .8) * 17 - rod.rotation;
      embers.forEach((spark, i) => {
        const phase = (t*(.29 + (i % 4)*.04) + i*.381) % 1;
        spark.x = (hearth ? fire.x : rod.x - 5) + (i%5-2)*2.8 + Math.sin(t*1.3+i*2.7)*phase*13;
        spark.y = (hearth ? fire.y : 95) - phase * (21 + (i%4)*7);
        spark.alpha = Math.sin(phase*Math.PI)*.85*ember;
      });
    }
  };
}
