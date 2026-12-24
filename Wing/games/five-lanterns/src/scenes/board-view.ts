import { followsPreview } from '../battle-preview.ts';
import { Bitmap, Sprite } from '@egret/2d';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { adjacent, inspectSwap } from '../board.ts';
import { elementRules } from '../data.ts';
import { lanternTheme } from './interface.ts';
import { originalPrint } from './original-print.ts';
import { enamel } from './lantern-ink.ts';
import { battleLayout, cellPoint, kindle } from './relay.ts';
import type { Box } from './stand.ts';
export { battleLayout, cellPoint, energyWell, wellX, type BoardLayout } from './relay.ts';

export const ink = lanternTheme.palette.surface;
export const paper = lanternTheme.palette.onSurface;
export const brass = lanternTheme.palette.muted;

/** A picture whose frame follows the window. */
export interface Backdrop {
  readonly node:Sprite;
  /**
   * Covers the frame with the picture, cropped about the given part of it: 0 left or top, 1 right or bottom. With
   * `window`, only that part of the frame is drawn, as if seen through it.
   */
  place(frame:Box, focusX?:number, focusY?:number, window?:Box):void;
  /** Where a point of the picture, in shares of its size, is now, and how much larger than life it is drawn. */
  at(shareX:number, shareY:number):{x:number;y:number;scale:number};
}

/** Each scene holds one loaded source per illustration; beads borrow its texture. */
export class Gallery {
  private sources = new Map<string, Promise<Bitmap | undefined>>();
  private loaded = new Map<string, Bitmap>();
  private requests: (() => Promise<void>)[] = [];
  private loading = 0;
  private shelf: Sprite;
  private firePrint?: Promise<boolean>;
  constructor(private game: PlayGame, private wing: WingContext) {
    this.shelf = game.sprite();
    this.shelf.visible = false;
  }
  private findBitmap(node: Sprite): Bitmap | undefined {
    for (let i = 0; i < node.numChildren; i++) {
      const child = node.getChildAt(i);
      if (child instanceof Bitmap) return child;
      if (child instanceof Sprite) {
        const nested = this.findBitmap(child);
        if (nested) return nested;
      }
    }
  }
  private pump() {
    while (this.loading < 2 && this.requests.length) {
      const load = this.requests.shift()!;
      this.loading++;
      void load().finally(() => { this.loading--; this.pump(); });
    }
  }
  private load(id: string) {
    const url = this.wing.asset(id) || new URL('../../assets/' + id + '.png', import.meta.url).href;
    const promise = new Promise<Bitmap | undefined>(done => {
      this.requests.push(async () => {
        if (this.shelf.isDisposed) { done(undefined); return; }
        try {
          const bitmap=this.findBitmap(await this.game.image(url, { layer: this.shelf }));
          if(bitmap) this.loaded.set(id,bitmap);
          done(bitmap);
        }
        catch { done(undefined); }
      });
    });
    if(id==='tile-fire') {
      this.firePrint=Promise.all([promise,originalPrint(id,url,this.game.scope?.signal)])
        .then(([bitmap,original])=>original && !!bitmap?.textureLease);
    }
    this.sources.set(id, promise);
    this.pump();
  }
  preload(ids: string[]) {
    for (const id of ids) if (!this.sources.has(id)) this.load(id);
  }
  source(id: string) {
    this.preload([id]);
    return this.sources.get(id)!;
  }
  async ready() {
    await Promise.all(this.sources.values());
  }
  bead(layer:Sprite, elem:number, x:number, y:number, width:number, height:number) {
    const row=elementRules[elem];
    // Keep the enamel above the print even when its texture arrives asynchronously.
    const decorated=row.slot==='tile-fire' && width>=44;
    const node=decorated?this.game.sprite(undefined,layer):this.picture(layer,row.slot,x,y,width,height);
    if(decorated){
      node.x=x; node.y=y;
      this.picture(node,row.slot,0,0,width,height);
      // Share one check with every pooled bead borrowing this scene's bitmap.
      void this.firePrint?.then(original=>{
        if(!original || node.isDisposed || this.shelf.isDisposed)return;
        const rim=this.game.sprite(enamel,node);
        rim.touchEnabled=false;
        rim.scaleX=width/45; rim.scaleY=height/45;
      });
    }
    node.name=this.wing.language==='en' ? row.shapeEn : row.shapeZh;
    return node;
  }
  /** A cover picture that `place` crops anew for every frame, so one texture fills a phone and a wide window. */
  backdrop(layer: Sprite, id: string, natural={width:900,height:1600}): Backdrop {
    const node=this.game.sprite(undefined,layer);
    let frame:Box={x:0,y:0,width:1,height:1}, seen=frame, focus:[number,number]=[.5,.5];
    let item:Bitmap | undefined, size=natural;
    const crop=()=>{
      const scale=Math.max(frame.width/size.width,frame.height/size.height);
      const width=Math.min(size.width,Math.round(frame.width/scale)), height=Math.min(size.height,Math.round(frame.height/scale));
      return {scale,width,height,x:Math.round((size.width-width)*focus[0]),y:Math.round((size.height-height)*focus[1])};
    };
    const fit=()=>{
      if(!item || item.isDisposed) return;
      const {scale,x,y}=crop();
      const left=Math.min(size.width-1,Math.round(x+(seen.x-frame.x)/scale)), top=Math.min(size.height-1,Math.round(y+(seen.y-frame.y)/scale));
      item.sourceRect={x:left,y:top,width:Math.max(1,Math.min(size.width-left,Math.round(seen.width/scale))),
        height:Math.max(1,Math.min(size.height-top,Math.round(seen.height/scale)))};
      Object.assign(item,{x:seen.x,y:seen.y,width:seen.width,height:seen.height});
    };
    void this.source(id).then(source=>{
      if(node.isDisposed || this.shelf.isDisposed || !source?.textureLease) return;
      size={width:source.naturalWidth,height:source.naturalHeight};
      item=new Bitmap(source.textureLease);
      item.sharedMaterial=source.sharedMaterial;
      node.addChild(item);
      fit();
    });
    return {node,
      place(next,focusX=.5,focusY=.5,window=next) {frame=next; seen=window; focus=[focusX,focusY]; fit();},
      at(shareX,shareY) {
        const part=crop();
        return {x:frame.x+(shareX*size.width-part.x)*part.scale,y:frame.y+(shareY*size.height-part.y)*part.scale,scale:part.scale};
      }};
  }
  picture(layer: Sprite, id: string, x: number, y: number, width: number, height: number, fit: 'stretch' | 'cover' = 'stretch') {
    const mount = this.game.sprite(undefined, layer);
    mount.x = x;
    mount.y = y;
    const attach=(source:Bitmap|undefined) => {
      if (mount.isDisposed || this.shelf.isDisposed || !source?.textureLease) return;
      const item = new Bitmap(source.textureLease);
      item.sharedMaterial = source.sharedMaterial;
      mount.addChild(item);
      if (fit === 'cover' && source.naturalWidth && source.naturalHeight) {
        const scale = Math.max(width / source.naturalWidth,height / source.naturalHeight);
        const cropW = Math.round(width / scale), cropH = Math.round(height / scale);
        item.sourceRect = { x: Math.floor((source.naturalWidth-cropW)/2), y: Math.floor((source.naturalHeight-cropH)/2),
          width: cropW, height: cropH };
      }
      item.width = width;
      item.height = height;
      item.x = -width / 2;
      item.y = -height / 2;
    };
    const loaded=this.loaded.get(id);
    if(loaded) attach(loaded);
    else void this.source(id).then(attach);
    return mount;
  }
}

export const titleLayout = battleLayout;
export function cellAt(x: number, y: number, {x: X, y: Y, pitch: P} = battleLayout) {
  const c = Math.floor((x - X) / P), r = Math.floor((y - Y) / P);
  return c < 0 || c > 7 || r < 0 || r > 7 ? -1 : r * 8 + c;
}
export function neighbor(i: number, dx: number, dy: number) {
  const c = i % 8 + dx, r = Math.floor(i / 8) + dy;
  return c < 0 || c > 7 || r < 0 || r > 7 ? -1 : r * 8 + c;
}

function bracket(game: PlayGame, layer: Sprite, color: number) {
  return game.sprite(g => {
    g.lineStyle(2, color, 1);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      g.moveTo(x * 11, y * 21).lineTo(x * 21, y * 21).lineTo(x * 21, y * 11);
    }
  }, layer);
}

/** The dark under a bead in its cell. Twelve corners are round enough for it, and a frame sends 64 of them. */
const recess=Array.from({length:12},(_,i)=>[26+20*Math.cos(i*Math.PI/6),43+7*Math.sin(i*Math.PI/6)]);

export class BoardView {
  private cells: Sprite[] = [];
  private elements: number[] = [];
  private layer: Sprite;
  private selection: Sprite;
  private target: Sprite;
  private guide: Sprite;
  private waterMarks: Sprite;
  private path: Sprite;
  private previewKey='';
  private pool: Sprite[][] = [[], [], [], [], []];
  private motions = new WeakMap<Sprite,{stop():void}>();
  /** Everything of the board stands in `field`, so a taller phone moves one node. */
  constructor(private game: PlayGame, private art: Gallery, board: number[], private field: Sprite, private layout = battleLayout) {
    const {x: X, y: Y, pitch: P} = layout;
    const tray = game.sprite(undefined, field);
    art.picture(tray, 'board-tray', 225, Y + P * 4, Math.min(450,P * 8 + 12), P * 8 + 10);
    game.sprite(g => {
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        g.beginFill((row + col) % 2 ? 0x174353 : 0x021524, 0.38)
          .drawRect(X + col * P, Y + row * P, P, P).endFill();
        // One stationary recess per cell. The lacquer lifts clear of it during a swap.
        g.beginFill(0x010f19,.55);
        recess.forEach(([x,y],i)=>i?g.lineTo(X+col*P+x,Y+row*P+y):g.moveTo(X+col*P+x,Y+row*P+y));
        g.endFill();
      }
      g.lineStyle(0.75, 0x74bbbc, 0.15);
      for (let i = 0; i <= 8; i++) {
        g.moveTo(X + i * P, Y).lineTo(X + i * P, Y + 8 * P);
        g.moveTo(X, Y + i * P).lineTo(X + 8 * P, Y + i * P);
      }
      g.lineStyle(1.4, brass, 0.9).drawRect(X - 3, Y - 3, P * 8 + 6, P * 8 + 6);
    }, tray);
    this.layer = game.sprite(undefined, field);
    this.layer.clipRect = { x: X - 1, y: Y - 1, width: 8 * P + 2, height: 8 * P + 2 };
    this.selection = bracket(game, field, 0xffd18b);
    this.target = bracket(game, field, 0xfff1c7);
    this.waterMarks = game.sprite(undefined, field);
    this.path = game.sprite(undefined, field);
    this.selection.visible = this.target.visible = false;
    this.guide = game.sprite(g => {
      g.lineStyle(1.2,0xffd18b,.7).drawRoundRect(-P/2+4,-1.5*P+4,P-8,P-8,6)
        .lineStyle(2.8,0xffdb95).drawRoundRect(-P/2+2,-P/2+2,P-4,P-4,6)
        .beginFill(0x17191c,.97).drawCircle(0,-P/2,10).endFill()
        .lineStyle(2.4,0xffe7ad).moveTo(-5,-P/2).lineTo(0,-P/2-5).lineTo(5,-P/2)
        .moveTo(0,-P/2-5).lineTo(0,-P/2+6);
    }, field);
    this.guide.visible=false;
    this.sync(board);
  }
  private take(elem: number, i: number) {
    const node = this.pool[elem].pop() ?? this.art.bead(this.layer,elem, 0, 0, 45, 45);
    Object.assign(node, cellPoint(i, this.layout), { visible: true, alpha: 1, scaleX: 1, scaleY: 1 });
    return node;
  }
  private retire(node: Sprite, elem: number) {
    this.motions.get(node)?.stop();
    node.visible = false;
    this.pool[elem].push(node);
  }
  private move(node: Sprite) {
    this.motions.get(node)?.stop();
    const motion=this.game.tween(node);
    this.motions.set(node,motion);
    return motion;
  }
  sync(board: number[]) {
    for (let i = 0; i < board.length; i++) {
      if (this.cells[i] && this.elements[i] === board[i]) continue;
      if (this.cells[i]) this.retire(this.cells[i], this.elements[i]);
      this.cells[i] = this.take(board[i], i);
    }
    this.elements = board.slice();
  }
  /** Highlight profitable water targets and distinguish them by shape as well as colour. */
  waterChoices(choices:number[], picked:number[], scoring=new Set<number>()) {
    const pen=this.waterMarks.graphics;
    pen.clear();
    if(!choices.length) return;
    const allowed=new Set(choices);
    for(let i=0;i<64;i++) {
      const {x,y}=cellPoint(i,this.layout);
      if(!allowed.has(i)) {
        pen.lineStyle(0).beginFill(0x02141e,.63).drawRoundRect(x-25,y-25,50,50,7).endFill();
      } else if(picked.includes(i)) {
        pen.lineStyle(3,paper).drawRoundRect(x-23,y-23,46,46,9);
      } else if(scoring.has(i)) {
        pen.lineStyle(2,0x8affef).drawRoundRect(x-23,y-23,46,46,9)
          .beginFill(0x053c50).drawCircle(x+15,y-15,8).endFill()
          .lineStyle(2,paper).moveTo(x+11,y-15).lineTo(x+19,y-15)
          .moveTo(x+15,y-19).lineTo(x+15,y-11);
      }
    }
  }
  /** One static overlay per changed aim. Empty neighbours show directions only while a bead is held. */
  preview(from:number, to:number, clear?:{board:number[];cells:number[]}) {
    const key=from+'/'+to+'/'+(clear?.cells.join(',')??'');
    if(key===this.previewKey) return;
    this.previewKey=key;
    const pen=this.path.graphics;
    pen.clear();
    if(clear) {
      for(const i of clear.cells) {
        const {x,y}=cellPoint(i,this.layout);
        const color=elementRules[clear.board[i]].color;
        if(clear.board[i]===0 && from>=0){
          pen.lineStyle(3,0x451414,.92).drawCircle(x,y,24)
            .lineStyle(1.9,0xffdc78).drawCircle(x,y,24)
            .lineStyle(0).beginFill(paper).moveTo(x-5,y+22).lineTo(x,y+18)
            .lineTo(x+5,y+22).lineTo(x,y+26).lineTo(x-5,y+22).endFill();
          continue;
        }
        pen.lineStyle(2.2,color).beginFill(color,.16).drawRoundRect(x-24,y-24,48,48,10).endFill();
        pen.lineStyle(2,paper).moveTo(x-6,y+20).lineTo(x,y+23).lineTo(x+6,y+20);
      }
      if(from>=0 && !clear.cells.length) {
        const {x,y}=cellPoint(to,this.layout);
        pen.lineStyle(3,0xff8869).moveTo(x-10,y-10).lineTo(x+10,y+10)
          .moveTo(x+10,y-10).lineTo(x-10,y+10);
      }
    } else if(from>=0) {
      const at=cellPoint(from,this.layout);
      for(const dest of [from-8,from+8,from-1,from+1]) {
        if(!adjacent(from,dest) || !inspectSwap(this.elements,from,dest).length) continue;
        const pos=cellPoint(dest,this.layout);
        const x=(at.x+pos.x)/2,y=(at.y+pos.y)/2,dx=Math.sign(pos.x-at.x),dy=Math.sign(pos.y-at.y);
        pen.lineStyle(1.4,brass).beginFill(ink).drawCircle(x,y,9).endFill()
          .lineStyle(2.4,paper).moveTo(x-2*dx-4*dy,y-2*dy+4*dx).lineTo(x+3*dx,y+3*dy)
          .lineTo(x-2*dx+4*dy,y-2*dy-4*dx);
      }
    }
  }
  convert(indices: number[], changed: number[]) {
    this.sync(changed);
    if(this.game.reducedMotion) return;
    for (const i of indices) {
      const bead = this.cells[i];
      bead.scaleX = .5;
      bead.scaleY = .78;
      this.move(bead).to({scaleX: 1.15, scaleY: 1.15}, .09, 'quadOut')
        .to({scaleX: 1, scaleY: 1}, .12, 'quadOut');
      const at = cellPoint(i, this.layout);
      this.game.burst(at.x, at.y+this.field.y, {color: elementRules[3].color, count: 11, size: 2.5, speed: 68, life: .26});
    }
  }
  mark(selected: number, target: number, move: {a:number;b:number}|null, t: number) {
    this.selection.visible = selected >= 0;
    if (selected >= 0) Object.assign(this.selection, cellPoint(selected, this.layout));
    this.target.visible = target >= 0 && target !== selected;
    if (this.target.visible) Object.assign(this.target, cellPoint(target, this.layout));
    this.guide.visible = !!move;
    if (move) {
      const from=cellPoint(move.a,this.layout), to=cellPoint(move.b,this.layout);
      Object.assign(this.guide,from);
      this.guide.rotation=Math.atan2(to.x-from.x,from.y-to.y)*180/Math.PI;
      this.guide.alpha = this.game.reducedMotion ? 1 : .82 + Math.sin(t * 4) * .16;
    }
  }
  exchange(a: number, b: number, valid: boolean) {
    if (this.held >= 0 && !followsPreview(this.held, this.partner, a, b)) this.release();
    const an = this.cells[a], bn = this.cells[b];
    const ac = cellPoint(a, this.layout), bc = cellPoint(b, this.layout);
    const tracked=this.held===a && this.partner===b;
    this.held=this.partner=-1;
    an.scaleX=an.scaleY=bn.scaleX=bn.scaleY=1;
    if (valid) {
      if(!tracked && !this.game.reducedMotion){
        // A tap, a key and the four-bead cover get the same lifted crossing as a drag.
        const dx=(bc.y-ac.y)*.24,dy=(ac.x-bc.x)*.24;
        const x=(ac.x+bc.x)/2,y=(ac.y+bc.y)/2;
        this.move(an).to({x:x-dx,y:y+dy,scaleX:1.12,scaleY:1.06},.044,'quadOut')
          .to({...bc,scaleX:1,scaleY:1},.05,'quadIn');
        this.move(bn).to({x:x+dx,y:y-dy,scaleX:.86,scaleY:.92},.044,'quadOut')
          .to({...ac,scaleX:1,scaleY:1},.05,'quadIn');
      } else {
        this.move(an).to(bc,.094,'quadOut');
        this.move(bn).to(ac,.094,'quadOut');
      }
      [this.cells[a], this.cells[b]] = [bn, an];
      [this.elements[a], this.elements[b]] = [this.elements[b], this.elements[a]];
    } else {
      this.move(an).to(bc, 0.094, 'quadOut').to(ac, 0.15, 'quadOut');
      this.move(bn).to(ac, 0.094, 'quadOut').to(bc, 0.15, 'quadOut');
    }
  }
  private held=-1;
  private partner=-1;
  track(cell:number,dx:number,dy:number,dest:number) {
    this.release();
    if(this.game.reducedMotion) return;
    const node=this.cells[cell], at=cellPoint(cell,this.layout);
    this.held=cell;
    const horiz=Math.abs(dx)>=Math.abs(dy);
    const amount=Math.min(1,Math.max(Math.abs(dx),Math.abs(dy))/this.layout.pitch);
    node.scaleX=node.scaleY=1.1;
    if(dest<0) {
      node.x+=horiz?dx*.43:0;
      node.y+=horiz?0:dy*.43;
      return;
    }
    this.partner=dest;
    const other=this.cells[dest], end=cellPoint(dest,this.layout);
    const bend=Math.sin(Math.PI*amount)*14;
    const x=(end.x-at.x)*amount+(horiz?0:bend), y=(end.y-at.y)*amount-(horiz?bend:0);
    node.x=at.x+x; node.y=at.y+y;
    other.x=end.x-x; other.y=end.y-y;
    other.scaleX=other.scaleY=.91;
  }
  release() {
    for(const i of [this.held,this.partner]) {
      if(i>=0) Object.assign(this.cells[i],cellPoint(i,this.layout),{scaleX:1,scaleY:1});
    }
    this.held=this.partner=-1;
  }
  clear(indices:number[], wave:number) {
    for (const [j,i] of indices.entries()) {
      const node=this.cells[i];
      if(this.game.reducedMotion){
        this.move(node).to({alpha:0},.09,'quadOut');
        continue;
      }
      const size=1.24+Math.min(wave,3)*.05;
      this.move(node).to({scaleX:1.14,scaleY:.81},.025+kindle(j),'quadIn')
        .to({scaleX:size*.82,scaleY:size},.031,'quadOut')
        .to({scaleX:.13,scaleY:.36,alpha:0},.047,'quadIn');
    }
  }
  private settle(node:Sprite,cell:number){
    const at=cellPoint(cell,this.layout);
    if(this.game.reducedMotion){
      Object.assign(node,at);
      return;
    }
    const seconds=.098+Math.min(.048,Math.abs(node.y-at.y)*.00031);
    this.move(node).to({y:at.y+3,scaleX:1.09,scaleY:.91},seconds,'quadIn')
      .to({y:at.y,scaleX:1,scaleY:1},.064,'quadOut');
  }
  fall(cleared: number[], after: number[]) {
    const removed = new Set(cleared);
    const next: Sprite[] = [];
    for (const i of cleared) this.retire(this.cells[i], this.elements[i]);
    for (let c = 0; c < 8; c++) {
      let row = 7;
      for (let source = 7; source >= 0; source--) {
        const s = source * 8 + c;
        if (removed.has(s)) continue;
        const dest = row-- * 8 + c;
        const node = this.cells[s];
        next[dest] = node;
        if (s !== dest) this.settle(node,dest);
      }
      const top = row + 1;
      for (; row >= 0; row--) {
        const dest = row * 8 + c, node = this.take(after[dest], dest);
        node.y -= top * this.layout.pitch;
        next[dest] = node;
        this.settle(node,dest);
      }
    }
    this.cells = next;
    this.elements = after.slice();
  }
}
