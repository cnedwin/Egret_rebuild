import { returnFront } from '../reveal.ts';
import { crestSpacing } from './exposure.ts';
import { setting, type Spectrum } from '../content.ts';
import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Segment } from '../rules.ts';

type Point = { x: number; y: number };
const palette = new Map<number,number>();
export function useSpectrumColors(rows:Spectrum[]) {
  palette.clear();
  for(const row of rows) palette.set(row.mask,parseInt(row.hex.slice(1),16));
}
const dx = [0, 1, 0, -1];
const dy = [-1, 0, 1, 0];

export function lightColor(spectrum: number) {
  return palette.get(spectrum) ?? 0;
}

function dye(sprite:Sprite,rgb:number) {
  sprite.renderEffect={colorMatrix:[
    (rgb>>16)/255,0,0,0,0, 0,(rgb>>8&255)/255,0,0,0, 0,0,(rgb&255)/255,0,0, 0,0,0,1,0
  ]};
}

export function stroke(g: Graphics, a: Point, b: Point, width: number, color: number, alpha: number) {
  g.lineStyle(width, color, alpha).moveTo(a.x, a.y).lineTo(b.x, b.y).endFill();
}

export function halo(g: Graphics, x: number, y: number, radius: number, color: number, opacity: number) {
  // Tiny transparent facets overlap like the facets in the glass illustration.
  // Fixed octagons keep refracting and returning lights within the mobile mesh
  // budget even when four fronts meet at an illuminated receiver.
  for (const [scale,alpha] of [[1,.045],[.73,.09],[.46,.20],[.23,.42]]) {
    const r=radius*scale, d=r*.7071;
    g.lineStyle(0).beginFill(color,alpha*opacity)
      .moveTo(x+r,y).lineTo(x+d,y+d).lineTo(x,y+r).lineTo(x-d,y+d)
      .lineTo(x-r,y).lineTo(x-d,y-d).lineTo(x,y-r).lineTo(x+d,y-d)
      .lineTo(x+r,y).endFill();
  }
}

interface BeamEdge {
  a: Point;
  b: Point;
  start: Point;
  end: Point;
  skipStart: number;
  skipEnd: number;
  color: number;
  returnColor: number;
  blend: number[];
  direction: number;
  length: number;
  phase: number;
  back: number | undefined;
}

export function createLightField(game: PlayGame, wing:WingContext, layer: Sprite, center: (cell: number) => Point, pitch: number) {
  const steady = game.sprite(undefined, layer);
  const flow = game.sprite(undefined, layer);
  const wake=game.sprite(undefined,layer);
  const echo = game.sprite(undefined, layer);
  const foil = game.sprite(undefined, layer);
  const ribbonLayer=game.sprite(undefined,layer);
  const ribbons:Sprite[]=[];
  const tip=wing.slot2d('beam-tip',{width:19,height:8,layer,role:'optical-wave'});
  tip.visible=false;
  let lastTipColor=-1;
  let edges: BeamEdge[] = [];
  let returnStops:number[]=[0,1];
  let elapsed = 0;
  let blendAge = 0;
  let wakeDepth=0;
  for (const sprite of [steady, flow, wake, echo, foil]) {
    sprite.blendMode = 'add';
    sprite.graphics.smoothing = 0;
  }
  steady.blendMode = 'normal';

  function rebuild(segments: Segment[], width: number, occupied: Set<number>,
      trial?: {cell:number; original:Segment[]}) {
    const physical=segments.filter(edge=>edge.kind!=='portal');
    const incoming=new Map<number,Segment[]>(), outgoing=new Map<number,Set<number>>();
    for(const edge of physical) {
      if(edge.to>=0) {
        if(!incoming.has(edge.to)) incoming.set(edge.to,[]);
        incoming.get(edge.to)!.push(edge);
      }
      if(!outgoing.has(edge.from)) outgoing.set(edge.from,new Set());
      outgoing.get(edge.from)!.add(edge.dir);
    }
    // Only uninterrupted, perpendicular paths in unoccupied glass cross over
    // each other. A prism or a turn takes its full geometry to the bearing.
    const crossings=new Set<number>();
    for(const [cell,arrivals] of incoming) {
      if(occupied.has(cell)) continue;
      const straight=arrivals.filter(edge=>outgoing.get(cell)?.has(edge.dir));
      if(straight.some(s=>s.dir%2===0) && straight.some(s=>s.dir%2===1)) crossings.add(cell);
    }
    blendAge=0;
    wakeDepth=0;wake.graphics.clear();
    edges = physical.map(s => {
      const a = center(s.from);
      const b = s.to < 0
        ? { x: a.x + dx[s.dir] * pitch / 2, y: a.y + dy[s.dir] * pitch / 2 }
        : center(s.to);
      // When opposite rays carry different spectra, preserve both optical
      // readings on the shared track instead of painting over the first one.
      if(s.to>=0 && incoming.get(s.from)?.some(o=>o.from===s.to && o.dir===(s.dir+2)%4 && o.color!==s.color)) {
        a.x-=dy[s.dir]*2.4; b.x-=dy[s.dir]*2.4;
        a.y+=dx[s.dir]*2.4; b.y+=dx[s.dir]*2.4;
      }
      const gap=Math.min(pitch*.11,7);
      const skipStart=s.dir%2===1 && crossings.has(s.from) ? gap : 0;
      const skipEnd=s.dir%2===1 && crossings.has(s.to) ? gap : 0;
      const components=[...new Set((s.components ?? []).filter(mask=>mask>0))];
      const newlyMixed=components.length>1 && !incoming.get(s.from)?.some(edge=>edge.color===s.color &&
        (edge.components?.filter(Boolean).length ?? 0)>1);
      return { a, b, start:{x:a.x+dx[s.dir]*skipStart,y:a.y+dy[s.dir]*skipStart},
        end:{x:b.x-dx[s.dir]*skipEnd,y:b.y-dy[s.dir]*skipEnd}, skipStart, skipEnd,
        color: lightColor(s.color), returnColor:lightColor(s.returnColor ?? s.color), blend:newlyMixed?components:[],
        direction: s.dir, length: Math.hypot(b.x - a.x, b.y - a.y) / pitch,
        phase: s.sourceDepth, back: s.returnDepth };
    });
    // Give the handoff between distant shells time for two distinct responses.
    // All branches still share one clock at each depth, including crossings.
    const lastDepth=Math.max(0,...segments.map(s=>s.returnDepth ?? -1));
    const jumpDepths=new Set(segments.filter(s=>s.kind==='portal').map(s=>s.returnDepth));
    returnStops=[0];
    for(let depth=0;depth<=lastDepth;depth++) returnStops.push(returnStops[depth]+(jumpDepths.has(depth)?3.5:1));
    const g = steady.graphics.clear();
    const f = foil.graphics.clear();
    // Etch only the abandoned paths. Shared or reversed spans keep the
    // proposed spectrum, and a ferry jump never draws a line over the sea.
    if (trial) {
      const span = (s:Segment) => s.to < 0 ? s.from + ':' + s.dir + ':out'
        : Math.min(s.from,s.to) + ':' + Math.max(s.from,s.to);
      const inUse = new Set(physical.map(span));
      for (const s of trial.original) {
        if (s.kind === 'portal' || inUse.has(span(s))) continue;
        inUse.add(span(s));
        const a = center(s.from), distance = s.to < 0 ? pitch/2 : pitch;
        const at = (t:number) => ({x:a.x+dx[s.dir]*t, y:a.y+dy[s.dir]*t});
        stroke(g,a,at(distance),3.6,0x102844,.48);
        stroke(g,a,at(distance),1.2,0xc1e8fa,.77);
        const mid = at(distance*.5);
        g.lineStyle(0).beginFill(0xecfcff,.94).drawCircle(mid.x,mid.y,2).endFill();
      }
      // Launch the next crest from the turning face instead of waiting for
      // a lamp pulse to reach it. Only the live commit can run in reverse.
      elapsed = physical.find(s=>s.from===trial.cell)?.sourceDepth ?? 0;
    }
    // A narrow ink keyline holds the spectral core against the pale sails.
    for (const e of edges) stroke(g,e.start,e.end,Math.max(5,width*.57),0x082342,.55);
    // Soft shoulders, a saturated center, and a pale filament remain distinct on glass.
    for (const [breadth, opacity] of [[2.4, .042], [1.65, .095], [1.1, .15], [.62, .42], [.34, .98], [.095, .99]]) {
      for (const e of edges) {
        stroke(g, e.start, e.end, Math.max(.85, width * breadth),
          breadth < .2 ? game.mix(e.color, 0xfffced, .64) : e.color, opacity);
      }
    }
    for (const e of edges) {
      if (e.back !== undefined) {
        stroke(f, e.start, e.end, 3.1, e.returnColor, .58);
        stroke(f, e.start, e.end, .95, game.mix(e.returnColor,0xffefc4,.5), .95);
      }
    }
    // One textured ribbon at each lamp outlet. Past the next optic the
    // individually colored geometry takes over, including mixed branches.
    const feeds=edges.filter(e=>e.phase===0);
    feeds.forEach((e,i)=>{
      const ribbon=ribbons[i] ?? wing.slot2d('beam-ribbon',{width:pitch,height:Math.min(width*.95,16),layer:ribbonLayer,role:'lamp-emission'});
      ribbons[i]=ribbon;
      const x=(e.start.x+e.end.x)/2,y=(e.start.y+e.end.y)/2;
      ribbon.x=x;ribbon.y=y;ribbon.rotation=(e.direction-1)*90;
      ribbon.scaleX=Math.hypot(e.end.x-e.start.x,e.end.y-e.start.y)/pitch;
      dye(ribbon,e.color);ribbon.alpha=.60;ribbon.visible=true;
    });
    for(let i=feeds.length;i<ribbons.length;i++) ribbons[i].visible=false;
    foil.alpha = 0;
  }

  function update(dt: number, period: number, reverse: number, reveal: number) {
    elapsed += dt / Math.max(.12, period);
    blendAge += dt;
    // Let the returning primary remain legible even as it runs back over an
    // originally white feed. Dim the old exposure over the first few frames.
    const hush=reverse<0 ? 0 : Math.min(1,reverse*6);
    steady.alpha = (1 - reveal * .9)*(1-hush*.71);
    ribbonLayer.alpha = (1-reveal)*(1-hush);
    flow.alpha = (1 - reveal) * (1-hush) * (game.reducedMotion ? .6 : 1);
    foil.alpha = reveal * .72;
    flow.visible=hush<1;
    echo.visible=wake.visible=reverse>=0 && reveal===0;
    if(reveal>0) {
      tip.visible=false;
      return {forward:elapsed,back:returnStops.length-1};
    }
    const g = flow.graphics.clear();
    const r = echo.graphics.clear();
    let back=reverse;
    if(reverse>=0) {
      const total=returnStops[returnStops.length-1];
      const offset=Math.min(1,reverse)*total;
      const next=returnStops.findIndex(stop=>stop>offset);
      back=next<0 ? returnStops.length-1 : next-1+(offset-returnStops[next-1])/(returnStops[next]-returnStops[next-1]);
    }
    tip.visible=false;
    function crest(x:number,y:number,direction:number,rgb:number) {
      if(tip.visible || game.reducedMotion || reveal>0) return;
      tip.x=x;tip.y=y;tip.rotation=(direction-1)*90;
      if(rgb!==lastTipColor) {dye(tip,rgb);lastTipColor=rgb;}
      tip.visible=true;
    }
    const completedDepth=Math.max(0,Math.floor(back));
    if(completedDepth>wakeDepth) {
      // Completed edges remain lit, so bake them once as each wavefront passes.
      // Only the current front has to be rebuilt on successive frames.
      for(const e of edges) if(e.back!==undefined && e.back>=wakeDepth && e.back<completedDepth) {
        stroke(wake.graphics,e.end,e.start,game.reducedMotion?3.4:6.1,e.returnColor,game.reducedMotion ? .59 : .8);
        stroke(wake.graphics,e.end,e.start,1.8,game.mix(e.returnColor,0xffffef,.47),game.reducedMotion ? .65 : .97);
      }
      wakeDepth=completedDepth;
    }
    for (const e of edges) {
      const phase = ((elapsed - e.phase) % crestSpacing + crestSpacing) % crestSpacing;
      if (flow.visible && !game.reducedMotion && phase*pitch>=e.skipStart && phase*pitch<=e.length*pitch-e.skipEnd) {
        const px = e.a.x + dx[e.direction] * phase * pitch;
        const py = e.a.y + dy[e.direction] * phase * pitch;
        if(reverse<0) crest(px,py,e.direction,e.color);
        const tail = Math.min(phase * pitch-e.skipStart, 14);
        stroke(g, { x: px - dx[e.direction] * tail, y: py - dy[e.direction] * tail }, { x: px, y: py }, 2.4, game.mix(e.color,0xffffff,.53), .9);
        g.lineStyle(0).beginFill(e.color,.23).drawCircle(px,py,4.4).endFill()
          .beginFill(0xffffee,.95).drawCircle(px, py, 1.9).endFill();
      }
      if(flow.visible && e.blend.length) {
        const span=(game.reducedMotion ? .55 : Math.min(.84,.43+.38*Math.max(0,1-blendAge/setting(wing,'mixDuration'))))*pitch;
        e.blend.forEach((mask,i)=>{
          const side=(i-(e.blend.length-1)/2)*4;
          const a={x:e.a.x+dx[e.direction]*pitch*.12-dy[e.direction]*side,y:e.a.y+dy[e.direction]*pitch*.12+dx[e.direction]*side};
          const b={x:e.a.x+dx[e.direction]*span,y:e.a.y+dy[e.direction]*span};
          stroke(g,a,b,1.4,lightColor(mask),.74);
        });
      }
      if (e.back === undefined || reverse < 0 || reverse > 1) continue;
      const t = back - e.back;
      if (t < 0 || e.back<completedDepth) continue;
      // In reduced motion each optical step lights in place. No moving head,
      // shake, or full-board flash is needed to read the sequence.
      const front=returnFront(e.back,back,game.reducedMotion);
      const end=front.length;
      const head = { x: e.end.x + (e.start.x - e.end.x) * end, y: e.end.y + (e.start.y - e.end.y) * end };
      stroke(r, e.end, head, game.reducedMotion ? 3.4 : 6.1, e.returnColor, game.reducedMotion ? .59 : .8);
      stroke(r, e.end, head, 1.8, game.mix(e.returnColor,0xffffef,.47), game.reducedMotion ? .65 : .97);
      if (front.crest) {
        crest(head.x,head.y,(e.direction+2)%4,e.returnColor);
        halo(r, head.x, head.y, 21, e.returnColor, .85);
        r.lineStyle(0).beginFill(game.mix(e.returnColor,0xffffed,.48)).drawCircle(head.x, head.y, 3).endFill();
      }
    }
    return {forward:elapsed,back};
  }
  return { rebuild, update, foil, launchAt(phase:number) { elapsed=phase; } };
}
