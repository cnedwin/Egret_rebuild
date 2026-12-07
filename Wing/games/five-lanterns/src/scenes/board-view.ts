import { Bitmap, Sprite } from '@egret/2d';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { elementRules } from '../data.ts';
import { lanternTheme } from './interface.ts';

export const ink = lanternTheme.palette.surface;
export const paper = lanternTheme.palette.onSurface;
export const brass = lanternTheme.palette.muted;

/** Each scene holds one loaded source per illustration; beads borrow its texture. */
export class Gallery {
  private sources = new Map<string, Promise<Bitmap | undefined>>();
  private loaded = new Map<string, Bitmap>();
  private requests: (() => Promise<void>)[] = [];
  private loading = 0;
  private shelf: Sprite;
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
    const node=this.picture(layer,row.slot,x,y,width,height);
    node.name=this.wing.language==='en' ? row.shapeEn : row.shapeZh;
    return node;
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

export interface BoardLayout { x: number; y: number; pitch: number }
export const battleLayout = { x: 5, y: 230, pitch: 55 };
export const titleLayout = battleLayout;
export const wellX = (element: number) => 23 + 37 * element;
export function energyWell(element: number, foe: boolean) {
  return foe ? {x: 150 + 35 * element, y: 130} : {x: wellX(element), y: 148};
}
export function cellPoint(i: number, {x: X, y: Y, pitch: P} = battleLayout) {
  return { x: X + (i % 8 + 0.5) * P, y: Y + (Math.floor(i / 8) + 0.5) * P };
}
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

export class BoardView {
  private cells: Sprite[] = [];
  private elements: number[] = [];
  private layer: Sprite;
  private selection: Sprite;
  private target: Sprite;
  private guide: Sprite;
  private waterMarks: Sprite;
  private pool: Sprite[][] = [[], [], [], [], []];
  private motions = new WeakMap<Sprite,{stop():void}>();
  constructor(private game: PlayGame, private art: Gallery, board: number[], private layout = battleLayout) {
    const {x: X, y: Y, pitch: P} = layout;
    const tray = game.sprite();
    art.picture(tray, 'board-tray', 225, Y + P * 4, Math.min(450,P * 8 + 12), P * 8 + 10);
    game.sprite(g => {
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        g.beginFill((row + col) % 2 ? 0x211d1e : 0x141719, 0.85)
          .drawRect(X + col * P, Y + row * P, P, P).endFill();
      }
      g.lineStyle(0.75, 0xc29563, 0.38);
      for (let i = 0; i <= 8; i++) {
        g.moveTo(X + i * P, Y).lineTo(X + i * P, Y + 8 * P);
        g.moveTo(X, Y + i * P).lineTo(X + 8 * P, Y + i * P);
      }
      g.lineStyle(1.4, brass, 0.9).drawRect(X - 3, Y - 3, P * 8 + 6, P * 8 + 6);
    }, tray);
    this.layer = game.sprite();
    this.layer.clipRect = { x: X - 1, y: Y - 1, width: 8 * P + 2, height: 8 * P + 2 };
    this.selection = bracket(game, game.world, 0xffd18b);
    this.target = bracket(game, game.world, 0xfff1c7);
    this.waterMarks = game.sprite();
    this.selection.visible = this.target.visible = false;
    this.guide = game.sprite(g => {
      g.lineStyle(1.2,0xffd18b,.7).drawRoundRect(-P/2+4,-1.5*P+4,P-8,P-8,6)
        .lineStyle(2.8,0xffdb95).drawRoundRect(-P/2+2,-P/2+2,P-4,P-4,6)
        .beginFill(0x17191c,.97).drawCircle(0,-P/2,10).endFill()
        .lineStyle(2.4,0xffe7ad).moveTo(-5,-P/2).lineTo(0,-P/2-5).lineTo(5,-P/2)
        .moveTo(0,-P/2-5).lineTo(0,-P/2+6);
    });
    this.guide.visible=false;
    this.sync(board);
  }
  private take(elem: number, i: number) {
    const node = this.pool[elem].pop() ?? this.art.bead(this.layer,elem, 0, 0, 40, 40);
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
  /** Small rings mark selectable beads without replacing their element silhouettes. */
  waterChoices(choices: number[], picked: number[]) {
    const pen = this.waterMarks.graphics;
    pen.clear();
    for (const index of new Set([...choices, ...picked])) {
      const at = cellPoint(index, this.layout);
      const chosen = picked.includes(index);
      pen.lineStyle(chosen ? 2.4 : 1.1, chosen ? 0xffdf94 : 0x8ecfe2, chosen ? 1 : .75)
        .drawRoundRect(at.x - 19, at.y - 19, 38, 38, 8);
    }
  }
  convert(indices: number[], changed: number[]) {
    this.sync(changed);
    for (const i of indices) {
      const bead = this.cells[i];
      bead.scaleX = .5;
      bead.scaleY = .78;
      this.move(bead).to({scaleX: 1.15, scaleY: 1.15}, .09, 'quadOut')
        .to({scaleX: 1, scaleY: 1}, .12, 'quadOut');
      const at = cellPoint(i, this.layout);
      this.game.burst(at.x, at.y, {color: elementRules[3].color, count: 11, size: 2.5, speed: 68, life: .26});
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
    const an = this.cells[a], bn = this.cells[b];
    const ac = cellPoint(a, this.layout), bc = cellPoint(b, this.layout);
    if (valid) {
      this.move(an).to(bc, 0.12, 'quadOut');
      this.move(bn).to(ac, 0.12, 'quadOut');
      [this.cells[a], this.cells[b]] = [bn, an];
      [this.elements[a], this.elements[b]] = [this.elements[b], this.elements[a]];
    } else {
      this.move(an).to(bc, 0.12, 'quadOut').to(ac, 0.15, 'quadOut');
      this.move(bn).to(ac, 0.12, 'quadOut').to(bc, 0.15, 'quadOut');
    }
  }
  clear(indices: number[], flyToFoe: boolean) {
    const flight = new Set<number>();
    for (const i of indices) {
      const pos = cellPoint(i, this.layout), elem = this.elements[i];
      this.move(this.cells[i]).to({ scaleX: 1.15, scaleY: 1.15 }, 0.06, 'quadOut')
        .to({ scaleX: 0.25, scaleY: 0.25, alpha: 0 }, 0.09, 'quadOut');
      this.game.burst(pos.x, pos.y, { color: elementRules[elem].color, count: this.game.reducedMotion ? 2 : 6, speed: 64, life: 0.26, size: 2.2 });
      if (!flight.has(elem)) {
        flight.add(elem);
        const shard = this.art.bead(this.game.ui,elem,pos.x,pos.y,17,17);
        this.game.tween(shard).to({ ...energyWell(elem,flyToFoe), scaleX:.7, scaleY:.7, alpha:.55 }, 0.32, 'quadOut');
        this.game.after(0.34, () => { if (!shard.isDisposed) this.game.remove(shard); });
      }
    }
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
        if (s !== dest) this.move(node).to(cellPoint(dest, this.layout), 0.21, 'quadOut');
      }
      const top = row + 1;
      for (; row >= 0; row--) {
        const dest = row * 8 + c, node = this.take(after[dest], dest);
        node.y -= top * this.layout.pitch;
        next[dest] = node;
        this.move(node).to(cellPoint(dest, this.layout), 0.24, 'quadOut');
      }
    }
    this.cells = next;
    this.elements = after.slice();
  }
}
