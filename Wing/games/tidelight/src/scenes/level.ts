import { printGate } from './original-print.ts';
import { mountArt } from './art-slots.ts';
import { startsReturn } from '../reveal.ts';
import type { Spectrum } from '../content.ts';
import { rowsOf, optic, setting } from '../content.ts';
import type { Graphics, PlayGame, RenderEffect2D, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { stoneDestinations } from '../rules.ts';
import { currentLevel, state } from '../state.ts';
import { boardPlate, gilt } from './chrome.ts';
import { createLightField, lightColor, stroke, useSpectrumColors } from './beam.ts';
import { createLamp } from './light.ts';
import { broad, edge } from './pen.ts';
import { room } from './room.ts';
import { createFilterView, filterReading } from './filter.ts';
import { createPortalPair } from './portal.ts';
import { spectrumBadge } from './spectrum-badge.ts';
import { goldExposure } from '../demo-timing.ts';
import { indexExposure, sampleOptic, type Incident } from './exposure.ts';
import { lampGlass, mirrorGlass, saltGlass, silverBath, waterContact } from './tide-glass.ts';
import type { createTurnHold, TurnPreview } from '../turn-preview.ts';

const rim = 4;

function boardGeometry(size: number) {
  const width = Math.max(392, size * 62 + rim * 2);
  return { width, top: 98 + (442 - width) / 2, left: (450 - width) / 2, face: width - 2 * rim };
}

export function boardCellAt(x: number, y: number, size: number): number {
  const { top, left, face } = boardGeometry(size);
  const column = Math.floor((x - left - rim) * size / face);
  const row = Math.floor((y - top - rim) * size / face);
  return column < 0 || row < 0 || column >= size || row >= size ? -1 : row * size + column;
}

export function boardCellCenter(cell: number, size: number) {
  const { width, top, left, face } = boardGeometry(size);
  const pitch = face / size;
  return { x: left + rim + (cell % size + .5) * pitch, y: top + rim + (Math.floor(cell / size) + .5) * pitch };
}

interface BoardInput {
  turns: ReturnType<typeof createTurnHold>;
  cell(cell: number): void;
  drop(from: number, to: number): void;
}

export function opticalWords(w: WingContext) {
  const rows = rowsOf<Record<string,string>>(w,'optics');
  const lookup = (id:string, field?:string) => {
    const row = rows.find(item => item.id === id);
    return row?.[field ? field + (w.language === 'en' ? 'En' : 'Zh') : w.language] ?? row?.[w.language] ?? '';
  };
  return { stone:lookup('stone'), rail:lookup('stone','rail'), push:lookup('stone','push'),
    mirror:lookup('mirror'), fixed:lookup('mirror','fixed'), reef:lookup('reef'), source:lookup('source'), crystal:lookup('crystal'),
    filter:lookup('filter'),pass:lookup('filter','pass'),input:lookup('filter','input'),output:lookup('filter','output'),
    dark:lookup('filter','dark'),unlit:lookup('crystal','dark'),missing:lookup('crystal','missing'),excess:lookup('crystal','excess'),
    portal:lookup('portal'),pair:lookup('portal','pair'),otherEnd:lookup('portal','exit'),portalDark:lookup('portal','dark'),
    prism:lookup('prism'), fixedPrism:lookup('prism','fixed'), prismSocket:lookup('prism','socket'), prismSlash:lookup('prism','rising'), prismBack:lookup('prism','falling') };
}

function clamp(x: number) { return Math.max(0, Math.min(1, x)); }

// A slot normally breathes like a character. The engraved grid and its
// photographic plate share the optical coordinate system and must stay rigid.
function keepRegistered(sheet: Sprite) {
  for (let i = 0; i < sheet.numChildren; i++) {
    const child = sheet.getChildAt(i);
    if (child.visible) { child.scaleX = 1; child.scaleY = 1; }
  }
}

function diamond(g: Graphics, x: number, y: number, size: number, color: number, alpha: number) {
  g.lineStyle(0).beginFill(color, alpha).moveTo(x, y - size).lineTo(x + size * .57, y)
    .lineTo(x, y + size).lineTo(x - size * .57, y).lineTo(x, y - size).endFill();
}

function brackets(g: Graphics, x: number, y: number, radius: number, color: number, opacity: number) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const corner = { x: x + sx * radius, y: y + sy * radius };
    stroke(g, { x: corner.x - sx * 9, y: corner.y }, corner, 1.5, color, opacity);
    stroke(g, corner, { x: corner.x, y: corner.y - sy * 9 }, 1.5, color, opacity);
  }
}

export function createBoard(game: PlayGame, wing: WingContext, callbacks: BoardInput, openWater = false) {
  const level = currentLevel();
  const size = level.size;
  const { width, top, left, face } = boardGeometry(size);
  const pitch = face / size;
  const center = (cell: number) => boardCellCenter(cell, size);
  const display=game.sprite();
  const root = game.sprite(undefined,display);
  const words = opticalWords(wing);
  const spectra = rowsOf<Spectrum>(wing,'spectra');
  useSpectrumColors(spectra);
  const spectraByMask = new Map(spectra.map(s=>[s.mask,s]));
  const colorName=(mask:number)=>spectraByMask.get(mask)?.[wing.language] || words.dark;
  const deskOptions = { x:left + width/2, y:top + width/2, width, height:width, layer:root, role:'board' };
  const desk = size === 5 ? wing.slot2d('glass-desk',deskOptions) : wing.slot2d('glass-blank',deskOptions);
  wing.tag(desk, { id: 'light-table', label: level[wing.language === 'en' ? 'en' : 'zh'], tunableKeys: ['glowWidth', 'pulsePeriod'] });
  // The replaceable glass has its own opaque backing. Let the paper shore
  // show through both sheets, with a little more shade over the dawn sky.
  const night = level.chapter === 'harbor';
  desk.visible = !openWater;
  desk.alpha = night ? .22 : .29;
  // Movable optics sit on individual ground-glass panes; fixed fittings are
  // bolted straight into the engraved desk. Keep the etched borders in register.
  const adjustable=new Set([...level.sockets,...(level.prismSockets ?? []),...level.mirrors.filter(p=>!p.fixed && p.cell>=0).map(p=>p.cell)]);
  const tiles=[...adjustable].map(cell=>{
    const tile=wing.slot2d('floor-tile',{...center(cell),width:pitch-2,height:pitch-2,layer:root,role:'optical-floor'});
    tile.alpha=openWater ? .2 : .40;
    return tile;
  });
  // One registered engraving for this board. A shadow and a small ivory pin
  // at each crossing read against either pale sails or dark water.
  if (!openWater) game.sprite(g => {
    const x = left + rim, y = top + rim;
    // Only the bright rim and the pins have soft edges: a straight line needs none, and the rest lies under the rim.
    broad(g).beginLinearGradientFill(0,top,0,top+width,[
      {offset:0, color:0x071c40, alpha:night ? .09 : .22},
      {offset:.56, color:0x092247, alpha:night ? .04 : .10},
      {offset:1, color:0x0c324c, alpha:.07}
    ]).drawRoundRect(left+2,top+2,width-4,width-4,13).endFill();
    g.lineStyle(2.4,0x092347,.57).drawRoundRect(left+2,top+3,width-4,width-4,13).endFill();
    for (let i=1;i<size;i++) {
      const offset = i*pitch;
      stroke(g,{x:x+offset,y},{x:x+offset,y:y+face},1,0xc3eeff,.42);
      stroke(g,{x,y:y+offset},{x:x+face,y:y+offset},1,0xc3eeff,.42);
    }
    const pins=(draw:(px:number,py:number)=>void)=>{
      for (let i=1;i<size;i++) for (let j=1;j<size;j++) draw(x+i*pitch,y+j*pitch);
    };
    pins((px,py) => diamond(g,px,py+.5,4,0x102d50,.68));
    g.smoothing = edge();
    pins((px,py) => diamond(g,px,py,2.6,0xfff1cb,.93));
    g.lineStyle(1.35,0xd0f3fb,.85).drawRoundRect(left+2,top+2,width-4,width-4,13).endFill();
  }, root);
  const socketLayer = game.sprite(undefined, root);
  for (const [from,to] of level.rails ?? []) {
    const a = center(from), b = center(to);
    const rail = wing.slot2d('stone-rail',{ x:(a.x+b.x)/2, y:(a.y+b.y)/2,
      width:pitch*1.04, height:pitch*.34, layer:socketLayer, role:'rail' });
    rail.rotation = a.x === b.x ? 90 : 0;
  }
  for (const cell of level.walls) {
    mountArt(game,wing,optic(wing,'reef').slot, { ...center(cell), width:pitch*.89,height:pitch*.83,layer:socketLayer,role:'reef' });
  }
  for (const cell of level.sockets) {
    wing.slot2d('socket-mirror', { ...center(cell), width: pitch * .78, height: pitch * .78, layer: socketLayer, role: 'socket' });
  }
  for (const cell of level.prismSockets ?? []) {
    mountArt(game,wing,optic(wing,'prism').socketSlot!,{...center(cell),width:pitch*.8,height:pitch*.8,layer:socketLayer,role:'socket'});
  }
  // Contact shadows are under the path, never over a silver preview or a bypass.
  const ground=game.sprite(undefined,root);
  ground.touchEnabled=ground.touchChildren=false;
  const fieldLayer = game.sprite(undefined, root);
  const field = createLightField(game, wing, fieldLayer, center, pitch);
  const actors = game.sprite(undefined, root);
  function spectrumMarks(cell:number,required:number,received=required) {
    const p=center(cell);
    return spectrumBadge(game,wing,actors,p.x,p.y+pitch*.49,pitch,required,received);
  }
  const filters=(level.filters ?? []).map(({cell,color})=>{
    const pane=createFilterView(game,wing,actors,socketLayer,cell,color,center(cell),pitch);
    spectrumMarks(cell,color);
    return pane;
  });
  const portals=(level.portals ?? []).map((pair,i)=>createPortalPair(game,wing,actors,pair,i,size,pitch,center,words,colorName));
  // Only fitted glass follows the print signature. Keep native slots, beams,
  // input, rivets and the turn preview independent of this comparison.
  const fittings = new Map<string, {
    check: ReturnType<typeof printGate>;
    parts: {slot:Sprite; layer:Sprite; visual?:unknown}[];
  }>();
  function fittedLayer(parent:Sprite, slot:Sprite, id:string) {
    let group=fittings.get(id);
    if(!group) {
      group={check:printGate(id,game.scope?.signal),parts:[]};
      fittings.set(id,group);
    }
    const layer=game.sprite(undefined,parent);
    layer.visible=layer.touchChildren=layer.touchEnabled=false;
    group.parts.push({slot,layer});
    return layer;
  }
  function syncFittings() {
    for(const [id,group] of fittings) {
      let replaced=false;
      for(const part of group.parts) {
        const visual=part.slot.numChildren>1 ? part.slot.getChildAt(1) : undefined;
        if(part.visual && part.visual!==visual)replaced=true;
        part.visual=visual;
      }
      const verified=group.check(wing.asset?.(id) ?? wing.slots[id] ?? '',replaced);
      for(const part of group.parts)part.layer.visible=verified;
    }
  }
  const lamps=level.sources.map(source=>{
    const p = center(source.cell);
    const shine = createLamp(game, actors), aura = shine.node;
    shine.draw(light => light.glow(p.x, p.y, pitch * .82, lightColor(source.color), .43));
    const id=optic(wing,'source').slot;
    const lamp = mountArt(game,wing,id, { ...p, width: pitch * .93, height: pitch * .465, layer: actors, role: 'source' });
    lamp.rotation = (source.dir - 1) * 90;
    const housing=id==='light-source' ? fittedLayer(actors,lamp,id) : undefined;
    const lens=housing ? lampGlass(game,housing,p,pitch,source.dir,lightColor(source.color)) : undefined;
    if (housing && level.chapter!==state.levels[0].chapter) {
      const aperture=game.sprite(g=>{
        const x=pitch*.41;
        g.beginFill(lightColor(source.color),.92).drawEllipse(x-3,-pitch*.10,6,pitch*.2).endFill();
        stroke(g,{x,y:0},{x:pitch*.50,y:0},2.1,lightColor(source.color),.96);
      },housing);
      aperture.x=p.x; aperture.y=p.y; aperture.rotation=(source.dir-1)*90;
    }
    spectrumMarks(source.cell,source.color);
    return {source,lens,aura,feed:undefined as Incident|undefined};
  });
  const crystals = level.targets.map(target => {
    const p = center(target.cell);
    const shine = createLamp(game, actors), aura = shine.node;
    shine.draw(light => light.glow(0, 0, pitch, lightColor(target.color), .66));
    aura.x = p.x; aura.y = p.y;
    const rays = createLamp(game, actors), flare = rays.node;
    rays.draw(light => light.star(0, 0, pitch * .95, lightColor(target.color), 1));
    flare.x = p.x; flare.y = p.y; flare.visible = false;
    const crystal = mountArt(game,wing,optic(wing,'crystal').slot, { ...p, width: pitch * .47, height: pitch * .82, layer: actors, role: 'target' });
    let dyed: RenderEffect2D | undefined;
    if(target.color!==3) {
      const rgb=lightColor(target.color);
      const tint=[(rgb>>16)/255,(rgb>>8&255)/255,(rgb&255)/255];
      // Re-light the illustrated facets from their luminance, including the
      // amber baked into the original illustration, without tinting the frame.
      const matrix=tint.flatMap(channel=>[.43*channel,.68*channel,.12*channel,0,6*channel]);
      dyed={colorMatrix:[...matrix,0,0,0,1,0]};
      crystal.renderEffect=dyed;
    }
    const cut=optic(wing,'crystal').slot==='crystal' ?
      saltGlass(game,fittedLayer(actors,crystal,'crystal'),p,pitch,lightColor(target.color)) : undefined;
    const reflection=waterContact(game,ground,p,pitch,lightColor(target.color),openWater);
    const marks=spectrumMarks(target.cell,target.color,state.trace.received[target.cell] ?? 0);
    const glint=wing.slot2d('glint',{x:p.x+pitch*.065,y:p.y-pitch*.15,width:pitch*.29,height:pitch*.29,layer:actors,role:'crystal-facet'});
    return {target,p,crystal,aura,flare,dyed,marks,glint,cut,reflection,litAt:-Infinity,glowing:false};
  });
  const pieceActors = state.board.map((piece, i) => {
    const p = center(Math.max(0, piece.cell));
    // Move the bearing, keeping its optical face in local space so travelling
    // left across the desk never reverses the engraved mirror orientation.
    const node = game.sprite(undefined, actors);
    node.x = p.x; node.y = p.y;
    let silver:ReturnType<typeof mirrorGlass>|undefined;
    if (piece.kind === 'stone') {
      mountArt(game,wing,optic(wing,'stone').slot, { width:pitch*.96, height:pitch*.72, layer:node, role:'stone', id:'salt-stone-'+i });
    } else {
      if(piece.kind==='prism') mountArt(game,wing,optic(wing,'prism').slot,{width:pitch*.80,height:pitch*.80,layer:node,role:'prism',id:'optic-'+i});
      else {
        const id=optic(wing,'mirror').slot;
        const mirror=mountArt(game,wing,id,{width:pitch*.91,height:pitch*.91,layer:node,role:'mirror',id:'optic-'+i});
        if(id==='mirror')silver=mirrorGlass(game,fittedLayer(node,mirror,id),pitch,!!piece.fixed);
      }
      if (piece.fixed) wing.slot2d('rivet', { width:pitch*.22, height:pitch*.22, layer:node,role:'rivet' });
      node.rotation = piece.slash ? 0 : 90;
    }
    node.visible = piece.cell >= 0;
    const reflection=openWater && silver ? waterContact(game,ground,p,pitch,0xc3f4ff,true) : undefined;
    return {node,cell:piece.cell,slash:piece.slash,silver,reflection,turnedAt:-Infinity};

  });
  const hearts = createLamp(game, root, false);
  const filigree = game.sprite(undefined, root);
  const guide = game.sprite(undefined,root);
  const turnMark = wing.slot2d('ui-turn',{width:pitch*.39,height:pitch*.39,layer:root,role:'hint-turn',fallbackDraw(){}});
  turnMark.visible=false;
  const lift=game.sprite(g=>{
    g.smoothing=8;
    g.beginFill(0x030a20,.5).drawRoundRect(left-4,top+3,width+8,width+8,14).endFill();
  },display);
  lift.alpha=0;
  const painting=boardPlate(game,wing,level,left+width/2,top+width/2,width-8,display);
  painting.alpha = 0;
  const finishing = game.sprite(undefined, display);
  finishing.addChild(field.foil);
  const bath=silverBath(game,finishing,left+rim,top+rim,face);
  // The finished plate is set in gilt.
  const mount = game.sprite(g => gilt(g, left+8, top+8, width-16, width-16), finishing);
  mount.alpha = 0;
  const seam = game.sprite(undefined, finishing), seamTip = createLamp(game, finishing);
  const inputs = game.sprite(undefined, display);
  let hitTargets: Sprite[] = [];
  let elapsed = 0;
  let wonAt = -1;
  let exposure: ReturnType<typeof goldExposure>;
  let returnSoundPlayed = false;
  let developed = false;
  let dragTo = -1;
  let dragFrom = -1;
  // Only a committed transition may replace the input targets or start a return.
  let previousTrace: typeof state.trace | null = null;
  let shownTrace: typeof state.trace | null = null;
  let incoming=new Map<number,Incident>();
  let trialPiece = -1;
  let lastGlow = 0;
  let filed=false;
  let shineAge=0;
  let readoutTrace:typeof state.trace|null=null;
  let lastFocus=-2,lastSelected:number|null=null,lastChosen=-1,lastFrom=-1,lastTo=-1,readoutAge=1;

  function rebuildInput() {
    for (const target of hitTargets) game.remove(target);
    hitTargets = [];
    const cells = new Map<number, string>();
    for (const rail of level.rails ?? []) for (const cell of rail) cells.set(cell, words.rail);
    for (const cell of level.walls) cells.set(cell, words.reef);
    for (const cell of level.sockets) cells.set(cell, wing.text('socketName'));
    for (const cell of level.prismSockets ?? []) cells.set(cell, words.prismSocket);
    for (const pane of filters) cells.set(pane.cell,words.filter+' · '+filterReading(pane.mask,pane.cell,state.trace,words,colorName));
    for(const portal of portals) for(const cell of portal.pair) cells.set(cell,words.portal+' · '+portal.reading(cell));
    for (const source of level.sources) cells.set(source.cell, words.source);
    for (const target of level.targets) cells.set(target.cell, words.crystal);
    for (const piece of state.board) if (piece.cell >= 0) {
      const diagonal = piece.kind==='prism' ? piece.slash ? words.prismSlash : words.prismBack : wing.text(piece.slash ? 'mirrorSlash' : 'mirrorBack');
      const fixedName=piece.kind==='prism' ? words.fixedPrism : words.fixed;
      cells.set(piece.cell, piece.kind === 'stone' ? words.stone : piece.fixed ? fixedName+' · '+diagonal : (piece.kind==='prism'?words.prism:words.mirror)+' · '+diagonal);
    }
    for (const [cell, name] of cells) {
      const target = level.targets.find(piece => piece.cell === cell);
      if(state.won && !target) continue;
      const p = center(cell);
      const hit = game.rect(p.x, p.y, pitch, pitch, 0xffffff, inputs);
      hit.alpha = .001;
      hitTargets.push(hit);
      const source = level.sources.find(piece => piece.cell === cell);
      const spectrum = spectraByMask.get(target?.color ?? source?.color);
      let item = name;
      if (target && spectrum) item += ' · '+wing.text('required',{color:spectrum[wing.language]})+' · '+
        (state.trace.received[cell] ? wing.text('received',{color:colorName(state.trace.received[cell])}) : words.unlit);
      if (source && spectrum) item += ' · '+spectrum[wing.language]+' '+['↑','→','↓','←'][source.dir];
      const label = wing.text('cell', { row: Math.floor(cell / size) + 1, col: cell % size + 1, item });
      game.onTap(hit, () => { if (!state.won || target) callbacks.cell(cell); }, { name: label });
      const optic = state.board.find(p => p.cell===cell && !p.fixed && p.kind!=='stone');
      // A finger is told in the window's place, and the board may have moved down in it.
      if (optic) callbacks.turns.bind(hit, () => cell, (x,y) => boardCellAt(x,y-room.drop,size) === cell, optic.portable);
      game.gestures(hit, { drag: event => {
        if (state.won) return;
        const dest = boardCellAt(event.x, event.y-room.drop, size);
        if (event.phase === 'cancel') { dragFrom = -1; dragTo = -1; return; }
        if (event.phase === 'end') {
          dragFrom = -1; dragTo = -1;
          const piece = state.board.find(item=>item.cell===cell);
          if (piece?.kind==='stone') {
            if (Math.hypot(event.totalX,event.totalY) < Math.min(18,pitch*.3)) return;
            const horizontal=Math.abs(event.totalX)>Math.abs(event.totalY);
            const tip=center(cell);
            const adjacent=boardCellAt(tip.x+(horizontal?Math.sign(event.totalX)*pitch:0),
              tip.y+(horizontal?0:Math.sign(event.totalY)*pitch),size);
            callbacks.drop(cell, adjacent);
          } else if (dest >= 0 && dest !== cell) callbacks.drop(cell, dest);
          else if (event.y-room.drop >= 602 && event.y-room.drop <= 664 && piece?.portable) callbacks.drop(cell, -1);
          return;
        }
        dragFrom = cell;
        dragTo = dest;
      } });
    }
  }

  function rebuild(preview?: TurnPreview) {
    const trace = state.trace;
    const shown = preview?.trace ?? trace;
    const glow = Math.max(3, Number(setting(wing,'glowWidth')));
    if (shownTrace === shown && glow === lastGlow) return;
    const changed = previousTrace !== trace;
    const occupied=new Set([...state.board.map(p=>p.cell),...level.sources.map(p=>p.cell),...level.targets.map(p=>p.cell),
      ...filters.map(p=>p.cell),...portals.flatMap(p=>p.pair),...level.walls]);
    const trial = preview?.board[preview.piece];
    field.rebuild(shown.segments,glow,occupied,trial ? {cell:trial.cell, original:trace.segments} : undefined);
    if (shownTrace !== shown) {
      incoming=indexExposure(shown);
      for(const item of crystals){
        const cell=item.target.cell;
        if(shownTrace && shown.lit.includes(cell)){
          const opening=preview ? !trace.lit.includes(cell) : changed && !previousTrace?.lit.includes(cell);
          item.litAt=opening ? elapsed : -Infinity;
        }
      }
      for(const lamp of lamps){
        const edge=shown.segments.find(e=>e.kind!=='portal' && e.from===lamp.source.cell && e.dir===lamp.source.dir);
        lamp.feed=edge ? {dir:edge.dir,mask:edge.color,depth:edge.sourceDepth,
          back:edge.returnDepth===undefined ? undefined : edge.returnDepth+1} : undefined;
      }
      for(const pane of filters) pane.setTrace(shown);
      for(const portal of portals) portal.setTrace(shown);
      if (trialPiece >= 0) pieceActors[trialPiece].node.rotation = state.board[trialPiece].slash ? 0 : 90;
      trialPiece = preview?.piece ?? -1;
      if (trial) pieceActors[trialPiece].node.rotation = trial.slash ? 0 : 90;
    }
    shownTrace = shown;
    if (changed) {
      for (const [i, piece] of state.board.entries()) {
        const art = pieceActors[i];
        if (!art) continue;
        const p = center(Math.max(0, piece.cell));
        art.node.visible = piece.cell >= 0;
        if (piece.cell >= 0 && art.cell !== piece.cell) {
          if (game.reducedMotion) {art.node.x=p.x;art.node.y=p.y;art.node.alpha=1;}
          else if (art.cell >= 0) game.tween(art.node).to(p, setting(wing,piece.kind === 'stone' ? 'pushDuration' : 'moveDuration'), 'quadOut');
          else {
            art.node.x = p.x; art.node.y = p.y; art.node.alpha = .15;
            game.tween(art.node).to({ alpha: 1 }, setting(wing,'seatDuration'), 'quadOut');
          }
        }
        if (piece.kind !== 'stone' && art.slash !== piece.slash) {
          art.turnedAt=elapsed;
          if(game.reducedMotion) art.node.rotation=piece.slash ? 0 : 90;
          else {
            const duration=setting(wing,'turnDuration');
            game.tween(art.node).to({rotation:piece.slash?-5:95},duration*.78,'quadOut')
              .to({rotation:piece.slash?0:90},duration*.22,'quadOut');
            const ripple=game.sprite(gr=>gr.lineStyle(2.3,0xb0f8ff).drawCircle(0,0,pitch*.37),actors);
            ripple.x=p.x;ripple.y=p.y;
            game.tween(ripple).to({scaleX:1.64,scaleY:1.64,alpha:0},.31,'quadOut');
            game.after(.34,()=>{if(!ripple.isDisposed)game.remove(ripple);});
          }
        }
        if (!game.reducedMotion && previousTrace && piece.cell >= 0 && (piece.cell !== art.cell || art.slash !== piece.slash)) {
          const stone = piece.kind === 'stone';
          game.burst(p.x, p.y+(stone ? pitch*.24 : 0), { color: stone ? 0xbbcab5 : 0xffdea1, count:7,
            speed: stone ? 27 : 43, gravity: stone ? 42 : 10, life: .29, size: 1.8 });
        }
        art.cell = piece.cell; art.slash = piece.slash;
      }
      if(previousTrace) {
        const prior=previousTrace;
        const newJump=trace.segments.find(s=>s.kind==='portal' && !prior.segments.some(old=>old.kind==='portal' &&
          old.from===s.from && old.dir===s.dir && old.color===s.color));
        if(newJump) sound(game,'ferry',(spectraByMask.get(newJump.color)?.hz ?? 784)/784);
        const absorbed=filters.some(p=>trace.segments.some(s=>s.to===p.cell && (s.color & ~p.mask) &&
          !prior.segments.some(old=>old.to===p.cell && old.dir===s.dir && old.color===s.color)));
        if(absorbed) sound(game,'sieve');
        const joins=trace.segments.some(s=>(s.components?.filter(Boolean).length ?? 0)>1 &&
          s.components?.some(mask=>mask && mask!==s.color) &&
          !previousTrace!.segments.some(old=>old.from===s.from && old.dir===s.dir && old.color===s.color));
        if(trace.forkCells.some(cell=>!previousTrace!.forkCells.includes(cell))) sound(game,'split');
        if(joins || trace.mixedCells.some(cell=>!previousTrace!.mixedCells.includes(cell))) sound(game,'blend');
      }
      if (previousTrace) for (const { target, p, crystal } of crystals) {
        const wasLit = previousTrace.lit.includes(target.cell);
        const lit = trace.lit.includes(target.cell);
        if (lit && !wasLit) {
          if(!game.reducedMotion) wing.act(crystal, 'cheer');
          sound(game,'kindle',(spectraByMask.get(target.color)?.hz ?? 784)/784);
          if(!game.reducedMotion) game.burst(p.x, p.y, { color: lightColor(target.color), count:16, speed: 62, life: .56, size: 2.1, gravity: 0 });
        } else if (wasLit && !lit) sound(game, 'dim');
      }
      if (wonAt < 0 && startsReturn(previousTrace,trace)) {
        wonAt = 0;
        exposure = goldExposure(level.demo,state.board,trace.winningSegments,setting(wing,'pulsePeriod'),setting(wing,'mixLead'),setting(wing,'mixRest'));
        if (exposure) field.launchAt(exposure.phase);
        returnSoundPlayed = false;
      } else if (!previousTrace && state.won) {
        // A restored victory opens already developed, with no reward or sound replay.
        wonAt=Infinity; developed=true; returnSoundPlayed=true;
      } else if (!state.won) { wonAt = -1; developed = false; exposure = undefined; }
      rebuildInput();
    }
    previousTrace = trace;
    lastGlow = glow;
  }

  /** Light breaks out behind a crystal as it takes its colour, and breathes with the crests that reach it. */
  function shineCrystal(item:typeof crystals[number],lit:boolean,held:boolean,pulse:number,time:number,calm:boolean) {
    const {flare,aura,crystal,dyed,target}=item, age=elapsed-item.litAt;
    flare.visible=lit;
    aura.scaleX=aura.scaleY=lit ? 1+.1*pulse : .6;
    if(lit) {
      const t=calm ? 0 : Math.min(0,age/.38-1);
      flare.scaleX=flare.scaleY=(held ? .72 : 1)*Math.max(.05,1+2.7*t**3+1.7*t*t)*(1+.08*pulse);
      flare.rotation=5*Math.sin(time*.8+target.cell);
      flare.alpha=.72+.28*pulse;
    }
    // For a moment the crystal itself glows: a filter, and so only on those that have just been lit.
    const glow=!calm && lit && !held && age<.6 ? 1-Math.max(0,age)/.6 : 0;
    if(glow>0 || item.glowing) {
      crystal.renderEffect=glow>0 ? {...dyed,glow:{color:lightColor(target.color),blur:14,strength:2.4,alpha:glow}} : dyed;
      item.glowing=glow>0;
    }
  }

  function drawReadouts(focus: number, selected: number | null, chosenPiece:number, reveal: number, preview?: TurnPreview) {
    const trace = preview?.trace ?? state.trace;
    const g = filigree.graphics.clear();
    const breath = game.reducedMotion ? .58 : .5 + .5 * Math.sin(elapsed * 3);
    for (const { target, p, aura, crystal, marks,glint } of crystals) {
      const lit = trace.lit.includes(target.cell);
      const color = lightColor(target.color);
      const received=trace.received[target.cell] ?? 0;
      marks(received);
      glint.visible=lit;glint.alpha=.62+.33*breath;
      aura.alpha = lit ? .72 + breath * .25 : .15 + breath * .04;
      crystal.alpha = lit ? 1 : openWater ? .83 : .61;
      const r = pitch * .38;
      if (preview && lit && !state.trace.lit.includes(target.cell)) {
        brackets(g,p.x,p.y,pitch*.42,0xffefb9,.97);
      } else if (preview?.extinguished.includes(target.cell)) {
        // Two retreating rays leave a break in the old crystal's colour.
        // Keep the centre free for the colours that will still reach it.
        for (const side of [-1,1]) {
          const tip = {x:p.x + side*r*.93, y:p.y - r*.97};
          const end = {x:p.x + side*r*.54, y:p.y - r*.58};
          stroke(g,end,tip,5,0x10203b,.98);
          stroke(g,end,tip,2.5,color,.98);
          const h = pitch*.048;
          stroke(g,{x:end.x-side*h,y:end.y-h},{x:end.x+side*h,y:end.y+h},3,0xffad85,1);
        }
      }
      if (received) {
        const h = pitch * (.073 + breath * .023);
        diamond(g,p.x,p.y,h*1.85,lightColor(received),.91);
        diamond(g, p.x, p.y, h, game.mix(lightColor(received),0xffffeb,.66), .96);
        if(received & ~target.color) for(let i=0;i<4;i++) {
          const a=i*Math.PI/2+.78;
          stroke(g,{x:p.x+Math.cos(a)*r*.69,y:p.y+Math.sin(a)*r*.69},
            {x:p.x+Math.cos(a)*r*.95,y:p.y+Math.sin(a)*r*.95},1.5,lightColor(received & ~target.color),.94);
        }
      }
    }
    const board = preview?.board ?? state.board;
    hearts.draw(light => {
      for (const { target, p } of crystals) {
        const lit = trace.lit.includes(target.cell), color = lightColor(target.color), r = pitch * .38;
        // The interrupted ring on the housing completes when the color matches.
        light.ring(p.x, p.y, r, color, lit ? .90 : .59, lit ? 'ring' : 'marks');
        if (lit && !game.reducedMotion && wonAt >= 0 && wonAt < .24) {
          const phase = wonAt / .24;
          light.ring(p.x, p.y, r * (.78 + .44 * phase), color, .85 * (1 - phase), 'wave');
        }
      }
      // The light gathers in a mirror, and leaves a prism from its heart in every colour that goes on.
      for (const piece of board) {
        const incoming=piece.cell<0 || piece.kind==='stone' ? undefined : trace.segments.find(edge=>edge.to===piece.cell);
        if(!incoming) continue;
        const p=center(piece.cell);
        light.glow(p.x,p.y,13,lightColor(incoming.color),.42+breath*.16);
        if(piece.kind==='prism') for(const edge of trace.segments.filter(edge=>edge.from===piece.cell)) {
          const dx=[0,1,0,-1][edge.dir],dy=[-1,0,1,0][edge.dir],color=lightColor(edge.color);
          const mouth={x:p.x+dx*pitch*.4,y:p.y+dy*pitch*.4};
          light.thread(p,mouth,2.6,color,.95,true);
          light.thread({x:p.x+dx*pitch*.08-dy*3.3,y:p.y+dy*pitch*.08+dx*3.3},mouth,1.1,game.mix(color,0xe5fbff,.6),.9,true);
        }
      }
    });
    for (const [index, piece] of board.entries()) {
      if (piece.cell < 0 || piece.kind === 'stone') continue;
      const p = center(piece.cell);
      const incoming=trace.segments.find(edge=>edge.to===piece.cell);
      if (incoming) {
        const sign = piece.slash ? -1 : 1;
        const l = pitch * .11;
        stroke(g, { x: p.x - l, y: p.y - sign * l + 2 }, { x: p.x + l, y: p.y + sign * l + 2 }, 1.25, 0x9ee9eb, .65);
        diamond(g, p.x, p.y, 3.4 + breath * 1.7, 0xfff1c4, .9);
      }
      if (preview?.piece === index) {
        brackets(g,p.x,p.y,pitch*.46,0xffecaa,1);
        g.lineStyle(1.5,0xd2f9ff,.87).drawCircle(p.x,p.y,pitch*.42).endFill();
      } else if (!preview && state.current === 0 && state.moves === 0 && index === 0 && selected == null) {
        const radius = pitch * (.395 + .009 * breath);
        const angle = -.77 + (game.reducedMotion?0:Math.sin(elapsed * 2.5) * .09);
        g.lineStyle(1.45, 0xffd891, .70 + .23 * breath)
          .moveTo(p.x + radius * Math.cos(angle - 1.1), p.y + radius * Math.sin(angle - 1.1))
          .drawArc(p.x, p.y, radius, angle - 1.1, angle).endFill();
        const x = p.x + radius * Math.cos(angle), y = p.y + radius * Math.sin(angle);
        g.lineStyle(0).beginFill(0xffd891).moveTo(x + 2, y + 3).lineTo(x - 4.3, y + .5).lineTo(x + 1.1, y - 4.6).lineTo(x + 2, y + 3).endFill();
      }
    }
    if (!state.won && !preview) {
      const mark = (cell: number, color: number, alpha: number) => {
        if (cell < 0) return;
        const p = center(cell);
        brackets(g, p.x, p.y, pitch * .40, color, alpha);
      };
      if (focus >= 0) mark(focus, 0xa2dace, .8);
      const legalDrops = (pieceCell:number,preferred=-1) => {
        const index = preferred>=0 && state.board[preferred]?.cell===pieceCell ? preferred : state.board.findIndex(piece=>piece.cell===pieceCell);
        if (index < 0) return [];
        if (state.board[index].kind === 'stone') return stoneDestinations(level,state.board,index);
        if (!state.board[index].portable) return [];
        const sockets=state.board[index].kind==='prism' ? level.prismSockets ?? [] : level.sockets;
        return sockets.filter(cell=>!state.board.some(p=>p.cell===cell));
      };
      if (selected !== null) {
        mark(selected, 0xffd17c, .94);
        for (const cell of legalDrops(selected,chosenPiece)) mark(cell, 0x8ce7c8, .55 + breath * .4);
      }
      if (dragFrom >= 0 && dragTo >= 0 && dragTo !== dragFrom) {
        const valid = legalDrops(dragFrom).includes(dragTo);
        mark(dragTo, valid ? 0x98f0d1 : 0xf99979, .98);
      }
    }
    filigree.alpha = 1 - reveal;
  }

  function drawHint() {
    const g=guide.graphics.clear(),a=state.hintAction;
    turnMark.visible=false;
    if(!a || state.won) return;
    const piece=state.board[a.piece];
    if(!piece) return;
    const wave=game.reducedMotion ? .55 : .5+.5*Math.sin(elapsed*4.5);
    const r=pitch*.38;
    const pin=(cell:number,color:number) => {
      const p=center(cell);
      g.lineStyle(2,color,.92).drawCircle(p.x,p.y,r).endFill();
      g.lineStyle(1,color,.38+.36*wave).drawCircle(p.x,p.y,r+2.5+wave*3).endFill();
    };
    if(piece.cell>=0) pin(piece.cell,0xffda8a);
    if(a.kind==='rotate') {
      const p=center(piece.cell);
      turnMark.x=p.x+r*.64;turnMark.y=p.y-r*.72;
      turnMark.scaleX=piece.slash ? 1 : -1;turnMark.visible=true;
      return;
    }
    if(a.to===undefined || a.to<0) return;
    pin(a.to,0x83f1d2);
    if(piece.cell<0) return;
    const start=center(piece.cell),end=center(a.to);
    const len=Math.hypot(end.x-start.x,end.y-start.y);
    if(len===0) return;
    const ux=(end.x-start.x)/len,uy=(end.y-start.y)/len;
    const base={x:start.x+ux*r,y:start.y+uy*r};
    const tip={x:end.x-ux*r,y:end.y-uy*r};
    stroke(g,base,tip,1.55,0xffe4a2,.85);
    for(const side of [-1,1]) stroke(g,{x:tip.x-ux*7-uy*4*side,y:tip.y-uy*7+ux*4*side},tip,2,0xffe4a2,.92);
  }

  function update(dt: number, focus: number, selected: number | null, chosenPiece=-1) {
    if(filed && state.won) {
      wonAt+=dt;keepRegistered(painting);
      // One light runs over the glass of the finished plate.
      if(Number.isFinite(wonAt)) {shineAge+=dt;bath(Math.max(0,Math.min(1,(shineAge-.12)/.7)));}
      return;
    }
    if(filed) {filed=false;shineAge=0;root.visible=true;inputs.visible=true;}
    syncFittings();
    const preview = callbacks.turns.preview();
    rebuild(preview);
    elapsed += dt;
    if (wonAt >= 0) wonAt += dt;
    const duration = Math.max(.25, Number(setting(wing,'returnDuration')));
    const lead = exposure?.lead ?? setting(wing,'returnLead');
    const reverse = wonAt < 0 ? -1 : (wonAt - lead) / duration;
    if (reverse >= 0 && !returnSoundPlayed) {
      sound(game,'return-wave');
      returnSoundPlayed = true;
    }
    const reveal = clamp((wonAt - lead - duration) / setting(wing,'developDuration'));
    const eased = reveal * reveal * (3 - 2 * reveal);
    keepRegistered(desk);
    for(const tile of tiles) keepRegistered(tile);
    keepRegistered(painting);
    const period=preview ? Math.min(.23,Number(setting(wing,'pulsePeriod'))) : exposure?.period ?? Number(setting(wing,'pulsePeriod'));
    const clock=field.update(dt, period, reverse, eased);
    bath(eased);
    if(reveal===0) {
      const {forward,back}=clock, calm=game.reducedMotion;
      const trace=shownTrace!, time=calm ? 0 : elapsed;
      const turnLength=Math.max(.01,setting(wing,'turnDuration'));
      for(const lamp of lamps){
        const pulse=sampleOptic(lamp.feed,forward,back,calm);
        lamp.lens?.(pulse);
        lamp.aura.alpha=.7+.3*pulse;
      }
      for(const item of crystals){
        const cell=item.target.cell, received=trace.received[cell] ?? 0;
        const lit=trace.lit.includes(cell), held=!!preview && !state.trace.lit.includes(cell);
        const pulse=item.cut?.(incoming.get(cell),received,lightColor(received),lit,held,
          elapsed-item.litAt,forward,back,calm) ?? 0;
        item.reflection?.(time,lit ? held ? .58 : 1 : .24*pulse);
        item.glint.scaleX=item.glint.scaleY=.9+pulse*.6;
        shineCrystal(item,lit,held,pulse,time,calm);
      }
      for(let i=0;i<pieceActors.length;i++){
        const optic=pieceActors[i];
        if(!optic.silver || optic.cell<0)continue;
        const hit=incoming.get(optic.cell), pulse=sampleOptic(hit,forward,back,calm);
        optic.silver(pulse,!!hit,trialPiece===i,(elapsed-optic.turnedAt)/turnLength,calm);
        optic.reflection?.(time,.27+.58*pulse);
      }
      for(const portal of portals) portal.update(dt,clock.forward,clock.back,0);
      for(const pane of filters) pane.update(dt,period,reverse>=0);
    }
    // Engraved readouts change with the board or focus. Cache their vector
    // geometry while the optical pulses travel over it.
    readoutAge+=dt;
    const animatedGuide=state.current===0 && !state.won && !preview && !game.reducedMotion && readoutAge>=1/15;
    if(animatedGuide || readoutTrace!==shownTrace || lastFocus!==focus || lastSelected!==selected ||
        lastChosen!==chosenPiece || lastFrom!==dragFrom || lastTo!==dragTo) {
      drawReadouts(focus,selected,chosenPiece,eased,preview);
      readoutTrace=shownTrace;lastFocus=focus;lastSelected=selected;lastChosen=chosenPiece;
      lastFrom=dragFrom;lastTo=dragTo;readoutAge=0;
    }
    filigree.alpha=hearts.node.alpha=1-eased;
    if(preview) {
      guide.visible=turnMark.visible=false;
    } else if(state.hintAction || turnMark.visible || guide.visible) {
      guide.visible=Boolean(state.hintAction) && !state.won;
      drawHint();
    }
    painting.alpha = lift.alpha = mount.alpha = eased;
    actors.alpha = socketLayer.alpha = 1 - eased;
    const g = seam.graphics.clear();
    let tip: { x: number; y: number } | undefined;
    if (reveal > 0) {
      if (!developed) { developed = true; sound(game, 'develop'); }
      if(reveal>=1) {filed=true;root.visible=false;inputs.visible=false;}
      if(game.reducedMotion) {
        g.lineStyle(1.1,0xe7c994,.61*reveal).drawRect(left+3,top+3,width-6,width-6).endFill();
        return;
      }
      // Trace all four brass seams clockwise, leaving a thin silver edge around the finished image.
      const corners = [{ x: left + 3, y: top + 3 }, { x: left + width - 3, y: top + 3 },
        { x: left + width - 3, y: top + width - 3 }, { x: left + 3, y: top + width - 3 }];
      for (let i = 0; i < corners.length; i++) {
        const t = clamp(reveal * 4 - i);
        if (!t) continue;
        const a = corners[i], b = corners[(i + 1) % 4];
        const end = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        stroke(g, a, end, 4, 0xffc16c, .27);
        stroke(g, a, end, 1.3, 0xffedb0, .92);
        if (t < 1) tip = end;
      }
    }
    seamTip.draw(light => { if (tip) light.glow(tip.x, tip.y, 12, 0xffd37c, .8); });
  }

  update(0, -1, null);
  return { update, winTime: () => wonAt, returnStartsAt: () => exposure?.lead ?? setting(wing,'returnLead'), inspectPortal(cell:number) {
    const portal=portals.find(p=>p.pair.includes(cell));
    if(!portal) return '';
    for(const other of portals) other.highlight(other===portal);
    return portal.reading(cell);
  },inputEnabled(enabled:boolean) {
    inputs.visible=enabled;
    if(!enabled) {dragFrom=-1;dragTo=-1;}
  } };
}
