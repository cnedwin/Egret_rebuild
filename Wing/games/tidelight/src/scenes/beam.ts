import { returnFront } from '../reveal.ts';
import { crestSpacing } from './exposure.ts';
import { setting, type Spectrum } from '../content.ts';
import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Segment } from '../rules.ts';
import { createLamp, dye, type Brush } from './light.ts';
import { edge as softEdge } from './pen.ts';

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

export function stroke(g: Graphics, a: Point, b: Point, width: number, color: number, alpha: number) {
  g.lineStyle(width, color, alpha).moveTo(a.x, a.y).lineTo(b.x, b.y).endFill();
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
  // The light at rest: a dark bed that holds it against pale sails, the shine on the glass around it, and the beams.
  const still = game.sprite(undefined, layer);
  const bed = createLamp(game, still, false), bloom = createLamp(game, still), steady = createLamp(game, still, false);
  const past = game.sprite(undefined, layer);
  const flow = createLamp(game, layer);
  const echo = createLamp(game, layer, false), fronts = createLamp(game, layer);
  const foil = createLamp(game, layer);
  const ribbonLayer=game.sprite(undefined,layer);
  const ribbons:Sprite[]=[];
  const tip=wing.slot2d('beam-tip',{width:19,height:8,layer,role:'optical-wave'});
  tip.visible=false;
  let lastTipColor=-1;
  let edges: BeamEdge[] = [];
  let returnStops:number[]=[0,1];
  let elapsed = 0;
  let blendAge = 0;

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
    const old = past.graphics.clear();
    old.smoothing = softEdge();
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
        stroke(old,a,at(distance),3.6,0x102844,.48);
        stroke(old,a,at(distance),1.2,0xc1e8fa,.77);
        const mid = at(distance*.5);
        old.lineStyle(0).beginFill(0xecfcff,.94).drawCircle(mid.x,mid.y,2).endFill();
      }
      // Launch the next crest from the turning face instead of waiting for
      // a lamp pulse to reach it. Only the live commit can run in reverse.
      elapsed = physical.find(s=>s.from===trial.cell)?.sourceDepth ?? 0;
    }
    // Steps of one beam that follow each other are one band. A beam that leaves the table goes out on its way.
    const bandsOf=(from:'a'|'start',to:'b'|'end')=>{
      const runs:{start:Point;end:Point;color:number;ends:boolean;direction:number}[]=[];
      for (const [i,e] of edges.entries()) {
        const start=e[from], end=e[to], ends=physical[i].to<0;
        const before=ends ? undefined : runs.find(run=>!run.ends && run.color===e.color && run.direction===e.direction &&
          Math.hypot(run.end.x-start.x,run.end.y-start.y)<.01);
        if (before) before.end=end;
        else runs.push({start,end,color:e.color,ends,direction:e.direction});
      }
      return runs;
    };
    // Where two beams cross, only the thread of the lower one is open. Its light on the glass goes on under the other.
    const around=bandsOf('a','b');
    bed.draw(light=>{
      for (const {start,end,ends} of around) light.band(start,end,Math.max(8,width*.9),0x04143a,.72,ends);
    });
    bloom.draw(light=>{
      for (const {start,end,color,ends} of around) light.band(start,end,width*1.85,color,.38,ends);
      // Where a mirror or a prism takes the light over, the glass around it shines.
      for (const [cell,arrivals] of incoming) if (occupied.has(cell)) {
        const at=center(cell);
        for (const color of new Set(arrivals.map(edge=>edge.color))) light.glow(at.x,at.y,pitch*.56,lightColor(color),.42);
      }
    });
    steady.draw(light=>{
      for (const {start,end,color,ends} of bandsOf('start','end')) beam(light,start,end,Math.max(3.4,width*.36),color,ends);
    });
    foil.draw(light=>{
      for (const e of edges) if (e.back!==undefined) {
        light.band(e.start,e.end,7,e.returnColor,.6);
        light.band(e.start,e.end,1.6,game.mix(e.returnColor,0xffefc4,.6),1);
      }
    });
    // One textured ribbon at each lamp outlet. Past the next optic the
    // individually colored geometry takes over, including mixed branches.
    const feeds=edges.filter(e=>e.phase===0);
    feeds.forEach((e,i)=>{
      const ribbon=ribbons[i] ?? wing.slot2d('beam-ribbon',{width:pitch,height:Math.min(width*.95,16),layer:ribbonLayer,role:'lamp-emission'});
      ribbons[i]=ribbon;
      const x=(e.start.x+e.end.x)/2,y=(e.start.y+e.end.y)/2;
      ribbon.x=x;ribbon.y=y;ribbon.rotation=(e.direction-1)*90;
      ribbon.scaleX=Math.hypot(e.end.x-e.start.x,e.end.y-e.start.y)/pitch;
      dye(ribbon,e.color);ribbon.alpha=.5;ribbon.visible=true;
    });
    for(let i=feeds.length;i<ribbons.length;i++) ribbons[i].visible=false;
    foil.node.alpha = 0;
  }

  /** The beam itself: a pale thread in a saturated colour, whose sides melt into the glass. */
  function beam(light:Brush,a:Point,b:Point,half:number,color:number,ends?:boolean) {
    light.thread(a,b,half,color,1,ends);
    light.thread(a,b,half*.36,game.mix(color,0xfffdf2,.9),1,ends);
  }

  function update(dt: number, period: number, reverse: number, reveal: number) {
    elapsed += dt / Math.max(.12, period);
    blendAge += dt;
    // Let the returning primary remain legible even as it runs back over an
    // originally white feed. Dim the old exposure over the first few frames.
    const hush=reverse<0 ? 0 : Math.min(1,reverse*6);
    still.alpha = (1 - reveal * .9)*(1-hush*.71);
    past.alpha = 1-reveal;
    ribbonLayer.alpha = (1-reveal)*(1-hush);
    flow.node.alpha = (1 - reveal) * (1-hush) * (game.reducedMotion ? .6 : 1);
    // The paths burn into the plate, and cool down in the finished picture.
    foil.node.alpha = Math.sin(Math.PI*Math.min(1,reveal))*.9;
    flow.node.visible=hush<1;
    echo.node.visible=fronts.node.visible=reverse>=0 && reveal===0;
    if(reveal>0) {
      tip.visible=false;
      return {forward:elapsed,back:returnStops.length-1};
    }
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
    if (flow.node.visible) flow.draw(light => {
      if (!game.reducedMotion) for (const e of edges) {
        const phase = ((elapsed - e.phase) % crestSpacing + crestSpacing) % crestSpacing;
        if (phase*pitch<e.skipStart || phase*pitch>e.length*pitch-e.skipEnd) continue;
        const at=(way:number)=>({x:e.a.x+dx[e.direction]*way,y:e.a.y+dy[e.direction]*way});
        const head=at(phase*pitch);
        if(reverse<0) crest(head.x,head.y,e.direction,e.color);
        // A crest has a tail that gathers, which does not reach back over the optic it comes from, and a bright head.
        light.thread(head,at(Math.max(e.skipStart,phase*pitch-22)),2.3,game.mix(e.color,0xffffff,.6),.9,true);
        light.glow(head.x,head.y,10,e.color,.68);
        light.glow(head.x,head.y,4,0xffffee,.95);
      }
      const mixTime=setting(wing,'mixDuration');
      if (!game.reducedMotion && blendAge>mixTime) return;
      const span=(game.reducedMotion ? .55 : Math.min(.84,.43+.38*Math.max(0,1-blendAge/mixTime)))*pitch;
      for (const e of edges) e.blend.forEach((mask,i)=>{
        const side=(i-(e.blend.length-1)/2)*4;
        const a={x:e.a.x+dx[e.direction]*pitch*.12-dy[e.direction]*side,y:e.a.y+dy[e.direction]*pitch*.12+dx[e.direction]*side};
        light.band(a,{x:e.a.x+dx[e.direction]*span,y:e.a.y+dy[e.direction]*span},2.8,lightColor(mask),.95);
      });
    });
    if (reverse>=0) {
      const on=edges.filter(e=>e.back!==undefined).map(e=>({e,front:returnFront(e.back!,back,game.reducedMotion)}))
        .filter(({front})=>front.length>0)
        .map(({e,front})=>({e,front,head:{x:e.end.x+(e.start.x-e.end.x)*front.length,y:e.end.y+(e.start.y-e.end.y)*front.length}}));
      // In reduced motion each optical step lights in place. No moving head,
      // shake, or full-board flash is needed to read the sequence.
      echo.node.alpha=game.reducedMotion ? .72 : 1;
      echo.draw(light=>{
        for (const {e,head} of on) light.band(e.end,head,12,e.returnColor,.62);
        for (const {e,head} of on) beam(light,e.end,head,5.4,e.returnColor);
      });
      fronts.draw(light=>{
        for (const {e,front,head} of on) {
          if (!front.crest || front.length>=1) continue;
          crest(head.x,head.y,(e.direction+2)%4,e.returnColor);
          light.glow(head.x,head.y,25,e.returnColor,.7);
          light.glow(head.x,head.y,7,game.mix(e.returnColor,0xffffed,.6),.95);
        }
      });
    }
    return {forward:elapsed,back};
  }
  return { rebuild, update, foil:foil.node, launchAt(phase:number) { elapsed=phase; } };
}
