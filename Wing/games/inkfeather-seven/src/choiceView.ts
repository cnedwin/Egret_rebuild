import { passive } from './artStats.ts';
import { illustration } from './illustration.ts';
import { recipeBook } from './recipeBook.ts';
import { artUrl, type Game, type Wing } from './data.ts';
import type { Content } from './content.ts';
import { rank } from './growth.ts';
import { backdrop, coverInterface, figures, uiLayer, ink, jade, glow, paper } from './interface.ts';
import type { Run } from './state.ts';

type Layer = ReturnType<Game['sprite']>;
function rankLabel(value:number):string {
  if(value<=0 || value>3999) return String(value);
  const symbols: [number,string][]=[
    [1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],
    [40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']
  ];
  let text='';
  for(const [amount,symbol] of symbols) {
    text+=symbol.repeat(Math.floor(value/amount));
    value%=amount;
  }
  return text;
}

function makeCaption(g: Game, layer: Layer, text: string, x: number, y: number, size: number,
  color: number, bold = false, width = 0) {
  const node = g.text(text, { layer, x, y, size: Math.max(21,size), color, bold, align: 'center', baseline: 'middle' });
  if (width && node.width > width) node.scaleX = width / node.width;
  node.touchEnabled = false;
  return node;
}

function artChange(w: Wing, r: Run, c: Content, id: string) {
  const oldRank = rank(r,id);
  const weapon = c.weapons[id];
  if (weapon) {
    const base = weapon.damage * (1 + passive(r,c,'damage'));
    const power = (n: number) => Math.round(base * c.weaponRanks[n-1].multiplier);
    return w.text('cardDamage', { b: oldRank ? power(oldRank)+' → '+power(oldRank+1) : power(oldRank+1) });
  }
  const p = c.passives[id];
  const value = (rank: number) => {
    const v = Number((rank * p.amount * (p.unit === 'percent' ? 100 : 1)).toFixed(2));
    const n = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
    if (p.unit === 'meters') return w.text('meter',{n});
    if (p.unit === 'seconds') return w.text('secondsValue',{n});
    return p.unit === 'percent' ? n+'%' : n;
  };
  return value(oldRank) + '  →  ' + value(oldRank+1);
}

/** The rules hold the exact dealt hand. This overlay only focuses and confirms it. */
export function choiceView(g: Game, w: Wing, r: Run, c: Content, commit: (id: string) => void) {
  // Acquire once while the first hunters approach, so even the first deal can
  // unfold its painted faces immediately. Release on a language or scene change.
  const scope = w.scenes.scope;
  const catalogue=[...Object.values(c.weapons),...Object.values(c.passives),...Object.values(c.evolutions)];
  const firstHand=r.offers.map(id=>(c.evolutions[id]??c.weapons[id]??c.passives[id]).icon);
  for (const slot of new Set(['card-paper', ...firstHand, ...catalogue.map(v=>v.icon)])) {
    const url = artUrl(w,slot);
    void g.browser.loadTexture(url).then(texture=>{
      if (scope.signal.aborted) texture.release();
      else scope.use({dispose:()=>texture.release()});
    }).catch(()=>{});
  }
  let sheet: Layer | undefined, selected = 0, age = 0;
  let ready=false, visibleFrames=0;
  let pending:Promise<void>[]=[];
  function caption(...args:Parameters<typeof makeCaption>) {
    const node=makeCaption(...args);
    pending.push(node.ready);
    return node;
  }
  let covered: ReturnType<typeof coverInterface> | undefined;
  let outlines: Layer[] = [], signature = '';
  let book:ReturnType<typeof recipeBook>|undefined;
  function inspect(){
    if(ready && !book && sheet) book=recipeBook(g,w,c,r,()=>{book=undefined;},r.offers[selected]);
  }
  scope.use({dispose:w.pause.back(()=>{
    if(!book) return false;
    book.dismiss(); return true;
  })});
  const calm = () => w.settings.values.calm || g.reducedMotion;
  function select(i: number) {
    if (!sheet || i < 0 || i >= outlines.length) return;
    if (selected !== i) g.sfx.play('tap', { volume: .4 });
    selected = i;
    outlines.forEach((outline,j) => { outline.visible = i === j; });
  }
  function accept() {
    if (!sheet || !ready || visibleFrames < 2 || book || age < .2 || w.pause.paused) return;
    const id = r.offers[selected];
    if (!id) return;
    const x = 480 + (selected - (r.offers.length - 1) / 2) * 270;
    commit(id);
    const evo=c.evolutions[id];
    const slot = c.wingNodes[Object.keys(r.weapons).indexOf(evo?.main ?? id)];
    if (!slot || calm() || (w.autoplay && !evo && r.level > 3)) return;
    const seal = g.sprite(undefined, g.ui);
    seal.touchEnabled = false;
    seal.x = x;
    seal.y = 209;
    illustration(g,w,seal,(evo??c.weapons[id]).icon,0,0,80,80);
    g.tween(seal).to({ x:g.safe.x+14+slot.hudX, y:g.safe.y+133+slot.hudY,
      scaleX:.14, scaleY:.14, alpha:.75 },.29,'quadOut').call(() => {
      if (!seal.isDisposed) g.remove(seal);
    });
  }
  function close() {
    if (sheet) g.remove(sheet);
    covered?.restore();
    covered = undefined;
    sheet = undefined;
    outlines = [];
    signature = '';
  }
  function open() {
    close();
    signature = r.level + ':' + r.offers.join('/');
    age = 0; ready=false; visibleFrames=0; pending=[];
    covered = coverInterface(g);
    sheet = g.sprite(undefined,g.ui);
    // The battle stands still behind the hand: dark enough to read on, open enough to see where it will go on.
    const veil = backdrop(g,w,(p,s) => p.beginFill(0x081319,.90).drawRect(s.x,s.y,s.width,s.height).endFill(),sheet);
    veil.touchEnabled = sheet.touchEnabled = true;
    sheet.alpha=.001;
    caption(g,sheet,w.text('levelShort',{n:r.level}),480,31,19,glow,true);
    caption(g,sheet,w.text('chooseTitle'),480,72,43,paper,true);
    covered.raisePause();
    const count = r.offers.length, pitch = 270;
    r.offers.forEach((id,i) => {
      const evo=c.evolutions[id];
      const row = evo ?? c.weapons[id] ?? c.passives[id];
      const en = w.language === 'en', title = en ? row.en : row.zh;
      const x = 480 + (i-(count-1)/2)*pitch;
      const card = g.button(title,{layer:sheet,x,y:257,width:248,height:296,size:26,color:0xf0eee8},()=>{if(ready)select(i);});
      card.label.visible = false;
      pending.push(illustration(g,w,card,'card-paper',0,0,248,296));
      const kind = evo?'evoBook':c.weapons[id] ? 'cardWeapon' : 'cardPassive';
      caption(g,card,w.text(kind),-64,-127,17,jade,true);
      const current = rank(r,id);
      const stage=evo?rankLabel(rank(r,evo.main))+' → ✦':
        current?rankLabel(current)+' → '+rankLabel(current+1):rankLabel(1);
      pending.push(figures(g,card,stage,103,-127,{size:21,color:ink,accent:jade,align:'right',width:74,mark:/[IVXLCDM✦]+$/g}).ready);
      pending.push(illustration(g,w,card,row.icon,0,-48,130,130));
      caption(g,card,title,0,43,27,ink,true,224);
      const body = en ? row.descriptionEn : row.descriptionZh;
      const lines = [body];
      if ((en && body.length>24) || (!en && body.length>15)) {
        const split = en?body.indexOf(' ',Math.max(8,body.length/2-5)):Math.ceil(body.length/2);
        if (split>0) lines.splice(0,1,body.slice(0,split),body.slice(split+(en?1:0)));
      }
      lines.forEach((s,j)=>{
        pending.push(figures(g,card,s,0,70+j*21,{size:21,grow:1.08,color:0x364749,accent:jade,align:'center',width:224}).ready);
      });
      const primary=evo&&c.weapons[evo.main];
      if (evo) caption(g,card,w.text('evoMain')+' · '+(en?primary.en:primary.zh),0,122,20,jade,true,225);
      // The number to choose by: the new value is what a player compares, so it is the largest thing under the title.
      else pending.push(figures(g,card,artChange(w,r,c,id),0,122,
        {size:21,grow:1.6,color:0x51696a,accent:jade,align:'center',width:225}).ready);
      const border = g.sprite(p => {
        p.lineStyle(4,glow).drawRect(-124,-148,248,296);
        p.beginFill(jade).drawRect(-123,143,246,5).endFill();
      },card);
      border.touchEnabled = false;
      outlines.push(border);
      if (!calm()) {
        card.y += 16 + i*6;
        card.alpha = .90;
        g.tween(card).to({y:257,alpha:1},.16+i*.02,'quadOut');
      }
    });
    select(0);
    const nodes = Object.keys(r.weapons).length;
    caption(g,sheet,w.text('nodeTotal',{n:nodes,max:c.wingNodes.length}),179,465,22,paper,true);
    g.button(w.text('evoBook'),{layer:sheet,x:452,y:472,width:166,height:76,size:22,color:0x254449,textColor:paper},inspect);
    const confirm=w.ui.button(w.text('cardAccept'),{layer:uiLayer(sheet),x:754,y:473,width:276,role:'primary'},accept);
    const hand=sheet;
    pending.push((confirm.sprite as unknown as ReturnType<Game['button']>).label.ready);
    Promise.all(pending).then(()=>{
      if(sheet!==hand || scope.signal.aborted)return;
      ready=true; hand.alpha=1;
      g.sfx.play('cardOpen');
    }).catch(()=>{if(sheet===hand && !scope.signal.aborted)signature='';});

  }
  return {
    close,
    update(seconds: number, autoChoice?: string) {
      if(book){book.update();return true;}
      if (!r.offers.length) { if (sheet) close(); return false; }
      if (signature !== r.level + ':' + r.offers.join('/')) open();
      if(!ready) return true;
      visibleFrames++;
      // Start the reading clock after the first complete frame reaches the stage.
      if (visibleFrames > 1) age += seconds;
      if (autoChoice) {
        select(r.offers.indexOf(autoChoice));
        if (age >= 1.0) accept();
      } else {
        if(g.keys.pressed('q','pad:y')){inspect();return true;}
        for (let i=0;i<r.offers.length;i++) if (g.keys.pressed(String(i+1))) select(i);
        if (g.keys.pressed('left','pad:left')) select((selected+r.offers.length-1)%r.offers.length);
        if (g.keys.pressed('right','pad:right','tab')) select((selected+1)%r.offers.length);
        if (g.keys.pressed('enter','pad:a')) accept();
      }
      return true;
    }
  };
}
