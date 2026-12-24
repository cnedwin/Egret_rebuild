import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { head } from './screen-fit.ts';

const rice = 0xffebaf, red = 0x8e1916;

/** The bird and a single seven are cut out of the hanging lantern to the left of the sign. */
export function gateMark(game: PlayGame, wing: WingContext) {
  const box=game.sprite(g=>{
    // The cord goes on past the edge of the stage, to that of a longer screen.
    g.lineStyle(2,0xd69740).moveTo(0,-120).lineTo(0,10);
    g.beginLinearGradientFill(0,7,0,77,[
      {offset:0,color:red},{offset:.4,color:0xc33618},{offset:1,color:0x731014}
    ]).moveTo(-23,10).lineTo(23,10).lineTo(38,25).lineTo(38,59)
      .lineTo(22,75).lineTo(-22,75).lineTo(-38,59).lineTo(-38,25).lineTo(-23,10).endFill();
    g.lineStyle(1,0xffd778,.8).moveTo(-21,14).lineTo(21,14).lineTo(34,27)
      .lineTo(34,57).lineTo(20,71).lineTo(-20,71).lineTo(-34,57).lineTo(-34,27)
      .lineTo(-21,14);
    for(const side of [-1,1]){
      g.moveTo(side*31,34).lineTo(side*28,38).lineTo(side*31,42);
      g.moveTo(side*23,10).lineTo(side*23,16);
    }
    g.lineStyle().beginFill(0xf7b953).drawRect(-11,6,22,5).drawRect(-11,74,22,4).endFill();
    g.lineStyle(2,rice).moveTo(-16,25).curveTo(-3,17,-4,24)
      .curveTo(-15,36,0,32).curveTo(9,31,10,38)
      .moveTo(-10,32).curveTo(-8,42,1,40).lineTo(-5,48).moveTo(-11,48).lineTo(2,48)
      .moveTo(0,33).curveTo(15,23,18,43);
    for(let i=0;i<3;i++)g.moveTo(0,34).curveTo(7,29+i*3,14,39+i*2);
    g.lineStyle().beginFill(rice).drawCircle(18,44,2.5).endFill();
  },head(game));
  box.x=46;box.touchEnabled=false;
  const ink=game.text(wing.language==='zh'?'白鹭 7':'Egret 7',
    {x:0,y:58,size:17,bold:true,align:'center',baseline:'middle',color:rice,layer:box,
    stroke:1.5,strokeColor:0x4d0c0a});
  ink.scaleX=Math.min(1,57/Math.max(1,ink.width));
}
