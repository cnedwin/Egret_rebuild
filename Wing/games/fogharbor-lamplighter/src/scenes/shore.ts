import { artSlot } from '../artSlot.ts';
import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { waterfront } from './waterfront.ts';
import { H,W } from '../stage.ts';
import type { Run } from '../state.ts';

export function makeShore(game:PlayGame,wing:WingContext,layer:Sprite) {
  const map=data.map, width=map.width, height=map.height;
  const maxW=width+(map.rings-1)*map.expandWidth, maxH=height+(map.rings-1)*map.expandHeight;
  const sea=game.sprite(undefined,layer);
  const tiles=game.sprite(undefined,layer);
  const wash=game.sprite(g=>g.beginFill(map.washColor,map.washAlpha)
    .drawRect(-maxW/2,-maxH/2,maxW,maxH).endFill(),layer);
  const wharf=waterfront(game,layer,map.id==='dock');
  const objects=game.sprite(undefined,layer);
  const tide=game.sprite(undefined,layer);
  const scope=game.scope;
  const blocks:{node:Sprite;x:number;y:number}[]=[];
  const anchorNodes:{node:Sprite;ring:number;x:number;y:number;departure:boolean}[]=[];
  const jobs:Promise<unknown>[]=[wharf.ready];
  const sky=artSlot(wing,map.sky);
  if(sky) jobs.push(game.image(sky,{layer:sea,x:0,y:0,width:maxW+256,height:maxH+256}));
  const url=artSlot(wing,map.floor);
  if(url) jobs.push(game.browser.loadTexture(url).then(lease=>{
    if(scope.state!=='open'){lease.release();return;}
    scope.use(lease);
    for(let y=-1;y<=1;y++) for(let x=-1;x<=1;x++) {
      const node=game.sprite(undefined,tiles);
      node.x=x*width;node.y=y*height;
      const image=node.addChild(scope.use(new Bitmap(lease)));
      image.scaleX=width/image.naturalWidth*(x?-1:1);
      image.scaleY=height/image.naturalHeight*(y?-1:1);
      image.x=x?width/2:-width/2;image.y=y?height/2:-height/2;
      blocks.push({node,x:node.x,y:node.y});
    }
  }));

  for(const mark of data.landmarks) {
    const node=game.sprite(undefined,objects);node.x=mark.x;node.y=mark.y;
    wing.tag(node,{id:mark.slot,label:mark[wing.language],role:'landmark'});
    const size=mark.artWidth,dy=mark.artOffsetY;
    const url=artSlot(wing,mark.slot);
    if(url) jobs.push(game.image(url,{layer:node,x:0,y:dy,width:size}));
    node.alpha=.85;
    anchorNodes.push({node,ring:mark.ring,x:mark.x,y:mark.y,departure:mark.slot==='mark-station'||mark.slot==='mark-track'});
  }
  let previousRing=0, elapsed=2;
  function update(r:Run,dt:number) {
    if(previousRing!==r.ring){elapsed=previousRing?0:2;previousRing=r.ring;}
    elapsed=Math.min(2,elapsed+dt);
    const x=game.view.x,y=game.view.y;
    const p=game.reducedMotion?1:1-(1-Math.min(1,elapsed/1.3))**3;
    const hw=r.halfWidth-(1-p)*map.expandWidth/2,hh=r.halfHeight-(1-p)*map.expandHeight/2;
    // A receding edge uncovers the next strip without rescaling the stonework or its landmarks.
    wharf.update(hh,r.time);
    const edge=19+(game.reducedMotion?0:6*Math.sin(r.time*.55));
    sea.x=(x+W/2)*0.18;sea.y=(y+H/2)*0.18;
    const bounds={x:-hw+edge,y:-hh+edge,width:(hw-edge)*2,height:(hh-edge)*2};
    const atEdge=x<bounds.x+5 || x+W>bounds.x+bounds.width-5 || y<bounds.y+5 || y+H>bounds.y+bounds.height-5;
    sea.visible=atEdge;
    const prev=tiles.clipRect;
    if(!atEdge){if(prev){tiles.clipRect=undefined;wash.clipRect=undefined;}}
    else if(!prev || Math.abs(prev.x-bounds.x)>1 || Math.abs(prev.y-bounds.y)>1) {
      tiles.clipRect=bounds;wash.clipRect=bounds;
    }
    for(const b of blocks) b.node.visible= b.x+width/2>=x && b.x-width/2<=x+W
      && b.y+height/2>=y && b.y-height/2<=y+H;
    for(const m of anchorNodes){
      m.node.visible=m.ring<=r.ring && Math.abs(m.x)<=hw && Math.abs(m.y)<=hh
        && m.x>x-80 && m.x<x+W+80 && m.y>y-90 && m.y<y+H+90;
      if(m.departure && m.node.visible){
        const distance=Math.hypot(r.x-m.x,r.y-m.y);
        m.node.alpha=.28+.55*Math.max(0,Math.min(1,(distance-20)/88));
      }
    }
    const g=tide.graphics.clear();
    if(x<-hw+40 || x+W>hw-40 || y<-hh+40 || y+H>hh-40 || elapsed<1.3) {
      g.lineStyle(1.5,0xb9e2cd,0.65).drawRect(bounds.x,bounds.y,bounds.width,bounds.height).endFill()
        .lineStyle(1,0x92bfb5,0.45).drawRect(bounds.x-5,bounds.y-5,bounds.width+10,bounds.height+10).endFill();
    }
  }
  return {ready:Promise.all(jobs),update};
}
