import { data, evolutionFor } from '../data.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { Run } from '../state.ts';
import type { GearArt } from './gearArt.ts';
import { H, W } from '../stage.ts';

// Zones use their collision radius; flying objects are placed at their swept physics positions.
export function makeWeaponEffects(game:PlayGame, layer:Sprite, art:GearArt,groundLayer=layer) {
  const weapons=new Map(data.weapons.map(row=>[row.id,row]));
  const marker=data.weapons.find(row=>row.kind==='mark');
  const ink=game.sprite(undefined,layer);
  const netFloor=game.sprite(undefined,groundLayer);
  const pool=new Map<string,Sprite[]>();
  const used=new Map<string,number>();
  const nets:Sprite[]=[];
  function makeNet(){
    const r=40;
    return game.sprite(g=>{
      // A headrope marks the true reach. Keep the denser weave close to its real anchor
      // so neighbouring nets leave the keeper, enemies and their warnings legible.
      g.lineStyle(.54,0x9bc6b7,.43).drawCircle(0,0,r).endFill();
      for(let i=0;i<4;i++){
        const a=i*Math.PI/2+.24;
        g.lineStyle(.85,0xb1c4a7,.78).moveTo(r*Math.cos(a),r*Math.sin(a)).drawArc(0,0,r,a,a+.34).endFill();
        g.lineStyle(.55,0x82a9a0,.55).moveTo(r*Math.cos(a),r*Math.sin(a))
          .lineTo(30*Math.cos(a+.05),30*Math.sin(a+.05)).endFill();
      }
      const weave=13;
      g.lineStyle(.65,0xa7cabb,.6);
      for(const a of [.65,2.20]){
        const dx=Math.cos(a),dy=Math.sin(a);
        for(let i=-1;i<=1;i++){
          const offset=i*weave*.57,span=Math.sqrt(weave*weave-offset*offset),cx=-dy*offset,cy=dx*offset;
          g.moveTo(cx-dx*span,cy-dy*span).lineTo(cx+dx*span,cy+dy*span);
        }
      }
      g.endFill().lineStyle(.8,0xdeb77e,.95).drawCircle(0,0,2).endFill();
    },netFloor);
  }
  function token(slot:string,x:number,y:number,size:number,rotation=0,parent=layer) {
    let items=pool.get(slot);
    if (!items) { items=[];pool.set(slot,items); }
    const index=used.get(slot)??0;
    let body=items[index];
    if (!body) {
      body=game.sprite(undefined,parent);
      art.place(slot,body,0,0,size);
      items.push(body);
    }
    body.visible=true;body.x=x;body.y=y;body.rotation=rotation;
    used.set(slot,index+1);
  }
  return function paint(r:Run) {
    const g=ink.graphics.clear();
    used.clear();let netCount=0;
    for (const o of r.ordnance) {
      const {x,y,radius}=o;
      const weapon=weapons.get(o.weapon)!;
      const evolved=!!r.evolved[o.weapon];
      const slot=evolved?evolutionFor(o.weapon)!.slot:weapon.slot;
      const m=radius+48;
      if (x<game.view.x-m || x>game.view.x+W+m || y<game.view.y-m || y>game.view.y+H+m) continue;
      const dx=Math.cos(o.angle),dy=Math.sin(o.angle);
      if (o.kind==='orbit') {
        if (!o.index) g.lineStyle(1,0xe5c178,0.36).drawCircle(r.x,r.y,o.remaining).endFill();
        const tail=o.angle-0.65;
        g.lineStyle(3,0xffc35f,0.8).moveTo(r.x+o.remaining*Math.cos(tail),r.y+o.remaining*Math.sin(tail))
          .drawArc(r.x,r.y,o.remaining,tail,o.angle).endFill();
        g.lineStyle().beginFill(0xffc356,0.27).drawCircle(x,y,13).endFill();
        token(slot,x,y,evolved?30:24);
      } else if (o.kind==='mark') {
        const p=Math.min(1,o.age/o.duration);
        g.lineStyle(1.8,0xffab6e,0.96).beginFill(0x893521,0.2)
          .drawCircle(x,y,radius).endFill();
        g.lineStyle(1.2,0xffde96,0.82).drawCircle(x,y,Math.max(2,radius*(1-p))).endFill();
        for(let i=0;i<4;i++){
          const a=i*Math.PI/2, tx=Math.cos(a),ty=Math.sin(a);
          g.moveTo(x+tx*(radius-6),y+ty*(radius-6)).lineTo(x+tx*(radius+4),y+ty*(radius+4));
        }
        g.endFill();
        const mark=weapon.kind==='mark'?weapon:marker;
        if(mark)token(r.evolved[mark.id]?evolutionFor(mark.id)!.slot:mark.slot,x,y-8-56*(1-p*p),r.evolved[mark.id]?30:23);
      } else if(o.kind==='net') {
        const net=nets[netCount]??(nets[netCount]=makeNet());
        netCount++;
        net.visible=true;net.x=x;net.y=y;net.scaleX=net.scaleY=radius/40;
        net.rotation=(o.id*31)%90;
        if(evolved)token(slot,x,y,17,0,netFloor);
        net.alpha=Math.max(0,Math.min(1,(o.duration-o.age)*4,.4+o.age*8));
      } else if(o.kind==='returning') {
        const color=o.leg==='back'?0x91f5dc:evolved?0xfce9ad:0xffc875;
        g.lineStyle(4,color,0.38).moveTo(x-dx*32,y-dy*32).lineTo(x,y).endFill();
        g.lineStyle(1.4,color,0.95).moveTo(x-dx*22-dy*3,y-dy*22+dx*3).lineTo(x,y).endFill();
        token(slot,x,y,evolved?36:29,(o.angle+o.age*13)*180/Math.PI);
      } else if(o.kind==='bolt') {
        g.lineStyle(3.5,0x172831,0.95).moveTo(x-dx*30,y-dy*30).lineTo(x,y).endFill()
          .lineStyle(2.1,0xffce7f,0.95).moveTo(x-dx*22,y-dy*22).lineTo(x+dx*4,y+dy*4).endFill()
          .lineStyle(2,0xffffe3,1).moveTo(x-dx*2,y-dy*2).lineTo(x+dx*5,y+dy*5).endFill();
      } else {
        g.lineStyle(1,0xdbffec,0.9).beginFill(0x83decd,0.92)
          .moveTo(x+dx*10,y+dy*10).lineTo(x-dx*3-dy*3,y-dy*3+dx*3)
          .lineTo(x-dx*10,y-dy*10).lineTo(x-dx*3+dy*3,y-dy*3-dx*3)
          .lineTo(x+dx*10,y+dy*10).endFill();
      }
    }
    for(let i=netCount;i<nets.length;i++)nets[i].visible=false;
    for(const [slot,items] of pool)
      for(let i=used.get(slot)??0;i<items.length;i++) items[i].visible=false;
  };
}
