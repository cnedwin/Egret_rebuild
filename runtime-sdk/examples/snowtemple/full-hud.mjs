// SPDX-License-Identifier: Apache-2.0
import { Bitmap, Sprite, createAssetRef, createAssetType, createImageData2D, createTexture, isTexture } from '@egret/engine';
import characters from './full-hud-metrics.mjs';
import { HERO } from './original/rules/tune.mjs';

const W=768, H=432, CELL=32, FONT=24;
const ink=0x101c26, slate=0x263d49, rim=0x698c91, gold=0xc9a666, red=0x8c3e30;
const inButton=(b,x,y)=>x>=b.x && x<b.x+b.width && y>=b.y && y<b.y+b.height;

export async function createFullHud(engine, scope, host) {
  const pages=[], glyphs=new Map(), contacts=new Map();
  async function register(name,width,height,pixels) {
    const source=createImageData2D({width,height,pixels});
    const type=createAssetType('snowtemple-full-'+name,isTexture);
    engine.assets.register(type,{load:()=>createTexture(source),dispose:t=>t.dispose()});
    const lease=scope.use(await engine.assets.acquire(createAssetRef(type,name)));
    pages.push({slot:pages.length+1,source,width,height,pixels:()=>pixels});
    return lease;
  }
  const letters=[...characters];
  for(let start=0; start<letters.length; start+=768) {
    const batch=letters.slice(start,start+768);
    const bitmap=host.text.rasterizeGlyphs(batch.join(''),CELL,FONT);
    const {width,height,columns,alpha,advances}=bitmap;
    if (!(alpha instanceof Uint8Array) || alpha.length!==width*height || columns<1 || width!==columns*CELL ||
        height!==Math.ceil(batch.length/columns)*CELL || !advances || advances.length!==batch.length)
      throw new RangeError('The native font atlas differs from the requested glyph grid');
    const rgba=new Uint8Array(width*height*4);
    for(let i=0;i<alpha.length;i++) {const offset=i*4;rgba[offset]=247;rgba[offset+1]=243;rgba[offset+2]=226;rgba[offset+3]=alpha[i];}
    const lease=await register('text'+start,width,height,rgba);
    batch.forEach((character,index)=>glyphs.set(character,{lease,advance:advances[index],rect:{x:(index%columns)*CELL,y:Math.floor(index/columns)*CELL,width:CELL,height:CELL}}));
  }
  const side=96, diskPixels=new Uint8Array(side*side*4);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++) {
    const r=Math.hypot(x+0.5-side/2,y+0.5-side/2);
    if(r>=47)continue;
    const border=r>44, inner=r<11;
    const color=border?[142,169,171,232]:inner?[130,151,149,222]:[24,44,53,192];
    diskPixels.set(color,4*(y*side+x));
  }
  const padLease=await register('stick',side,side,diskPixels);
  const root=engine.stage.addChild(scope.use(new Sprite())), panels=root.addChild(new Sprite());
  const padLayer=root.addChild(new Sprite()), lettering=root.addChild(new Sprite());
  const pads=[padLayer.addChild(new Bitmap(padLease)),padLayer.addChild(new Bitmap(padLease))];
  const blocks=[], words=[];let last='',blockCount=0,wordCount=0;
  function rect(x,y,w,h,color,alpha=1) {
    if(w<=0||h<=0)return;
    const i=blockCount++,s=blocks[i]??(blocks[i]=panels.addChild(new Sprite()));
    if(s.fill!==color){s.graphics.clear().beginFill(color).drawRect(0,0,1,1).endFill();s.fill=color;}
    s.x=x;s.y=y;s.scaleX=w;s.scaleY=h;s.alpha=alpha;s.visible=true;
  }
  function char(c) {return glyphs.get(c==='　'?' ':c)??glyphs.get('?');}
  function label(value,cx,y,pixelHeight,maxWidth) {
    const chars=[...String(value)], natural=chars.reduce((sum,c)=>sum+char(c).advance,0);
    if(!natural)return;
    const scale=Math.min(pixelHeight/FONT,maxWidth/natural);
    let x=cx-natural*scale/2;
    for(const c of chars) {
      const g=char(c);
      if(c!==' '&&c!=='　'){
        const i=wordCount++,b=words[i]??(words[i]=lettering.addChild(new Bitmap(g.lease)));
        if(b.textureLease!==g.lease)b.textureLease=g.lease;
        if(b.actualGlyph!==g){b.sourceRect=g.rect;b.actualGlyph=g;}
        b.scaleX=b.scaleY=scale;b.x=x-2*scale;b.y=y;b.visible=true;
      }
      x+=g.advance*scale;
    }
  }
  function meter(x,y,width,fraction,color) {
    rect(x,y,width,5,0x38474a);rect(x,y,Math.max(0,Math.min(1,fraction))*width,5,color);
  }
  function pad(i,p,text) {
    const b=pads[i];b.visible=Boolean(p);if(!p)return;
    b.x=p.x-p.radius;b.y=p.y-p.radius;b.scaleX=b.scaleY=p.radius*2/side;
    label(text,p.x,p.y+15,13,p.radius*1.45);
    const owner=[...contacts.values()].find(a=>a.id===(i?'aim':'move'));
    if(owner) {
      const dx=owner.x-p.x,dy=owner.y-p.y,dist=Math.hypot(dx,dy);
      const factor=dist?Math.min(1,0.68*p.radius/dist):0;
      rect(p.x+dx*factor-5,p.y+dy*factor-5,10,10,gold);
    }
  }
  function paint(m,g) {
    const h=g?.hero,boss=g?.stage==='boss'?g.boss:null;
    const staged=Boolean(g?.cine>0&&!m.overlay);
    const key=JSON.stringify([staged,m.title,m.lines,m.buttons,m.stick,m.aimStick,m.overlay,Math.ceil(h?.hp??0),Math.ceil(h?.stamina??0),Math.ceil(h?.will??0),h?.gourd,boss?.hp,...contacts.values()]);
    if(last===key)return;
    last=key;blockCount=0;wordCount=0;
    if(m.overlay) {
      rect(0,0,W,H,ink,0.36);
      const rows=Math.ceil(m.buttons.length/3),height=Math.max(238,161+rows*59);
      rect(77,39,614,height+8,ink,0.90);
      rect(77,39,614,2,gold);rect(77,47+height,614,1,rim,0.8);
      label(m.title,384,48,31,558);
      for(const [i,line] of m.lines.entries())label(line,384,102+i*20,15,552);
    } else if(staged) {
      rect(0,0,W,42,ink,0.96);rect(0,H-46,W,46,ink,0.96);
      label(m.title,384,9,17,430);
      m.lines.slice(0,2).forEach((line,i)=>label(line,384,H-45+i*18,14,670));
    } else {
      rect(9,7,237,47,ink,0.82);
      label('林冲 '+Math.ceil(h?.hp??0),61,9,13,92);
      label('气力 '+Math.ceil(h?.stamina??0),165,9,12,86);
      meter(18,33,93,(h?.hp??0)/HERO.hp,0xc65b49);
      meter(124,33,104,(h?.stamina??0)/HERO.stamina,0x65ad99);
      meter(18,43,210,(h?.will??0)/HERO.will,gold);
      if(boss){rect(520,7,239,46,ink,0.85);label('陆谦 '+Math.ceil(boss.hp),639,9,14,207);meter(531,35,216,boss.hp/boss.maxHp,0xbf5546);}
      rect(234,60,300,25,ink,0.72);label(m.title,384,60,18,286);
      if(m.lines.length){rect(105,88,558,Math.min(2,m.lines.length)*18+3,ink,0.76);
        m.lines.slice(0,2).forEach((line,i)=>label(line,384,87+i*18,13,548));}
    }
    pad(0,m.stick,'移步');pad(1,m.aimStick,'瞄准');
    for(const b of m.buttons) {
      const pressed=[...contacts.values()].some(t=>t.id===b.id);
      const important=b.id==='attack'||b.id==='chapter'||b.id==='continue';
      rect(b.x,b.y,b.width,b.height,pressed?gold:important?red:slate,pressed?0.98:0.92);
      rect(b.x,b.y,b.width,1.5,important||pressed?gold:rim);
      rect(b.x,b.y+b.height-1,b.width,1,0x344850);
      const font=m.overlay?19:b.id==='attack'?19:16;
      label(b.label,b.x+b.width/2,b.y+(b.height-(CELL*font/FONT))/2,font,b.width-10);
    }
    for(let i=wordCount;i<words.length;i++)words[i].visible=false;
    for(let i=blockCount;i<blocks.length;i++)blocks[i].visible=false;
  }
  function pointer(e,m) {
    if(e.type==='up'||e.type==='cancel'){contacts.delete(e.id);return;}
    if(e.type==='move'){
      const old=contacts.get(e.id);if(old&&(old.id==='move'||old.id==='aim'))contacts.set(e.id,{id:old.id,x:e.x,y:e.y});
      return;
    }
    if(e.type!=='down')return;
    const owner=m.buttons.find(b=>inButton(b,e.x,e.y))?.id ??
      ([['move',m.stick],['aim',m.aimStick]].find(([,p])=>p&&Math.hypot(e.x-p.x,e.y-p.y)<=p.radius)?.[0]);
    if(owner)contacts.set(e.id,{id:owner,x:e.x,y:e.y});
  }
  return {pages,paint,pointer,clearTouches(){contacts.clear();}};
}
