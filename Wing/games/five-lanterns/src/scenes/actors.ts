import { printGate } from './original-print.ts';
import { Bitmap, Sprite } from '@egret/2d';
import type { Graphics, PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import * as ink from './portrait-ink.ts';
import { gateTool, lampCage } from './gate-tools.ts';
import { masonParts, boatParts } from './gate-ink.ts';
import type { Gallery } from './board-view.ts';
import { drawnStand, duelPlaces, type DuelPlaces } from './stand.ts';
import { fine } from './pen.ts';

type Side = 'player' | 'foe';
type Draw = (ink: Graphics) => void;

// The lamp describes an upward arc, tongs thrust horizontally, the mason
// leans behind her shield, and the oarsman leads the sweep with the blade.
const motions = {
  'actor-keeper': { reach: 10, arm: -31, tool: 14, guard: -22, lift: -37, cloth: 4.2 },
  'actor-smith': { reach: 14, arm: -16, tool: 6, guard: -26, lift: -25, cloth: 1.8 },
  'actor-mason': { reach: 7, arm: -11, tool: -9, guard: -39, lift: -20, cloth: 2.5 },
  'actor-boatman': { reach: 11, arm: -34, tool: 31, guard: -18, lift: -31, cloth: 3.6 }
};

function bitmapOf(sprite: Sprite): Bitmap | undefined {
  for (let i = 0; i < sprite.numChildren; i++) {
    const item = sprite.getChildAt(i);
    if (item instanceof Bitmap) return item;
    if (item instanceof Sprite) {
      const bitmap = bitmapOf(item);
      if (bitmap) return bitmap;
    }
  }
}

// Fixed attachment order in the two-times resolution woodcut atlas.
const tiles: Draw[] = [ink.keeperSash, ink.keeperCoat, ink.keeperHead, ink.keeperSleeve,
  ink.keeperHand, ink.lampStaff, ink.lantern, ink.lampFringe, ink.smithCord, ink.smithCoat,
  ink.smithHead, ink.smithSleeve, ink.smithGlove, ink.smithTongs,...masonParts,...boatParts];

function mountRig(game: PlayGame, actor: Sprite, id:string, player:boolean, wing: WingContext, atlas: Promise<Bitmap | undefined>) {
  const fallback = actor.getChildAt(0) as Sprite;
  const parts: {joint: Sprite; vector: Sprite; tile: number; print?: Bitmap}[] = [];
  function bone(parent: Sprite, x: number, y: number, draw?: Draw) {
    const joint = game.sprite(undefined, parent);
    joint.x = x; joint.y = y;
    if (draw) parts.push({joint, vector:game.sprite(fine(draw), joint), tile:tiles.indexOf(draw)});
    return joint;
  }

  const opponent=id==='actor-mason'?masonParts:id==='actor-boatman'?boatParts:undefined;
  const joints = ink.bindPortrait(fallback, player, bone, opponent);
  // Replace only the small tool plate, never the printed hands, heads or costumes.
  const tool=player ? undefined : gateTool(game,joints.prop,id);
  const lampLight=joints.lamp ? lampCage(game,joints.lamp) : undefined;
  const replaced=(joint:Sprite)=>!!tool && joint===joints.prop;
  for(const part of parts)if(replaced(part.joint))part.vector.visible=false;
  const facing = player ? 1 : -1;
  joints.root.scaleX = facing;
  joints.coat.clipRect = {x:-75,y:-68,width:150,height:109};
  joints.hemCloth.clipRect = {x:-75,y:36,width:150,height:32};
  let atlasBitmap: Bitmap | undefined;
  void atlas.then(bitmap => { atlasBitmap = bitmap; });
  let mounted: Sprite | undefined;
  let printedHem: Sprite | undefined;
  const check=printGate(id,game.scope?.signal);
  let previous: Sprite | undefined;
  function updateArtwork() {
    const visual = actor.numChildren === 2 ? actor.getChildAt(1) as Sprite : undefined;
    const canonical=check(wing.asset(id),!!previous && visual!==previous);
    previous=visual;
    if (mounted && (visual !== mounted || !canonical)) {
      if (!mounted.isDisposed) mounted.visible = true;
      if (printedHem) game.remove(printedHem);
      joints.hemCloth.visible = true;
      fallback.visible = actor.numChildren === 1;
      mounted = printedHem = undefined;
    }
    if (mounted || !Object.hasOwn(motions,id) || !canonical || !visual || !atlasBitmap?.textureLease) return;
    const full = bitmapOf(visual);
    if (!full?.textureLease || full.naturalWidth !== 450 || full.naturalHeight !== 408) return;
    for (const part of parts) {
      if(replaced(part.joint) || part.joint===joints.lamp)continue;
      if (!part.print) {
        const image = new Bitmap(atlasBitmap.textureLease);
        image.sharedMaterial = atlasBitmap.sharedMaterial;
        image.sourceRect = {x: (part.tile % 4)*256, y: Math.floor(part.tile/4)*256, width: 256, height: 256};
        image.x = image.y = -64;
        image.width = image.height = 128;
        part.joint.addChild(image);
        part.print = image;
      }
      part.vector.visible = false;
    }
    // Borrow the visible fabric of the slot print. The atlas keeps complete
    // silhouettes underneath the face, arm and tool as they move apart.
    printedHem = game.sprite(undefined, joints.hem);
    printedHem.scaleX = facing;
    printedHem.clipRect = {x:-75,y:0,width:150,height:32};
    const cloth = new Bitmap(full.textureLease);
    cloth.sharedMaterial = full.sharedMaterial;
    cloth.x = -75; cloth.y = -104; cloth.width = 150; cloth.height = 136;
    printedHem.addChild(cloth);
    joints.hemCloth.visible = false;
    mounted = visual;
    mounted.visible = false;
    fallback.visible = true;
  }
  return {actor, ...joints, facing, motion: motions[id] ?? motions['actor-smith'], updateArtwork,
    tool,lampLight,id,raised:0,action:'idle',age:0,clock:player ? 0 : .85};
}

type Rig = ReturnType<typeof mountRig>;
const lengths: Record<string, number> = { attack: 0.50, block: 0.60, hurt: 0.37, die: 0.64, cheer: 0.85 };

function attackSweep(age: number): number {
  if (age < .12) return -.28 * Math.sin(age / .12 * Math.PI / 2);
  if (age < .28) return -.28 + 1.28 * Math.sin((age - .12) / .16 * Math.PI / 2);
  return Math.max(0, (1 - (age - .28) / .22)) ** 2;
}

function pose(rig: Rig, dt: number, primed:boolean, calm:boolean) {
  rig.updateArtwork();
  rig.age += dt;
  rig.clock += dt;
  const t = rig.clock;
  const attacking=rig.action==='attack';
  const winding=attacking && rig.age<.12 ? Math.sin(rig.age/.12*Math.PI*.5) :
    attacking?Math.max(0,1-(rig.age-.12)/.11):0;
  const release=attacking && rig.age>.28 ? Math.sin(Math.min(1,(rig.age-.28)/.22)*Math.PI) : 0;
  rig.raised+=((primed && rig.action==='idle'?1:0)-rig.raised)*(1-Math.exp(-dt*18));
  const ready=calm?0:rig.raised;
  const phase = Math.min(1, rig.age / (lengths[rig.action] ?? 1));
  const wave = Math.sin(phase * Math.PI);
  const hit = rig.action === 'hurt' ? Math.sin(Math.sqrt(phase) * Math.PI) : 0;
  const strike = rig.action === 'attack' ? attackSweep(rig.age) : 0;
  const guard = rig.action === 'block' ? wave : 0;
  const cheer = rig.action === 'cheer' ? wave : 0;
  const fall = rig.action === 'die' ? 1 - (1 - phase) ** 2 : 0;
  const cycle = Math.PI * 2 / 1.6;
  const breath = Math.sin(t * cycle) * (1 - fall);
  const cloth = Math.sin((t - .12) * cycle) * (1 - fall);
  const sway = Math.sin(t * 2.25 + 0.42) * (1 - fall);
  if (phase >= 1 && rig.action !== 'die') rig.action = 'idle';

  // Angles are degrees. Positive arm rotation drops a wrist pointing right.
  rig.root.x = rig.facing * (rig.motion.reach * strike - 10 * hit - 2 * guard);
  rig.root.y = 4 * guard + 20 * fall - 5 * cheer;
  rig.root.rotation = rig.facing * (3 * strike - 8 * hit - 25 * fall);
  rig.hip.rotation = .7 * sway - 4 * guard + 5 * fall;
  rig.chest.y = -36 - 1.7 * breath;
  rig.chest.rotation = 1.4 * sway + 5 * strike + 5 * guard - 4 * cheer;
  rig.head.rotation = -2.3 * sway + 7 * hit + 4 * guard - 8 * cheer + 12 * fall;
  rig.head.y = -19 - 0.55 * breath;
  rig.arm.rotation = 3.3 * Math.sin(t * 2.55 + 0.6) * (1 - fall)
    + rig.motion.arm * strike + rig.motion.guard * guard + rig.motion.lift * cheer + 18 * fall + 12 * hit;
  rig.wrist.rotation = -1.9 * breath + 11 * strike - 10 * guard + 7 * hit - 7 * cheer;
  rig.prop.rotation = 1.9 * sway + rig.motion.tool * strike - 14 * guard + 10 * hit + 24 * fall;
  rig.hem.rotation = rig.motion.cloth * cloth + 6 * strike - 4 * hit + 3 * fall;
  rig.ribbon.rotation = 7 * Math.sin(t * 3.5 + 1) - 13 * strike + 7 * hit;
  if(!calm){
    const wind=Math.max(winding,.58*ready);
    const punch=Math.max(0,strike);
    const tail=release+.18*cloth;
    rig.chest.rotation+=-6*wind-7*hit+2*release;
    rig.head.rotation+=6*ready+5*wind-13*hit-4*release;
    rig.head.y+=2.7*wind-3.6*hit;
    rig.root.x+=rig.facing*(-5*wind-5*hit);
    rig.root.y+=3.4*wind+2*hit-2*punch;
    rig.ribbon.rotation+=-12*wind+16*release-12*hit;
    if(rig.tool){
      // The portrait rail cuts off at y=94. Pivot from the glove, so the
      // silhouette breaks on the sky side even as the chest recoils.
      const stone=rig.id==='actor-mason', oar=rig.id==='actor-boatman';
      rig.arm.rotation+=-7-10*wind-11*hit;
      const angle=stone ? -4+10*wind-5*guard+13*hit :
        oar ? 5-18*wind+17*punch-13*hit+8*tail :
          -6-9*wind+10*punch+12*hit+4*tail;
      rig.prop.rotation=angle-rig.arm.rotation-rig.wrist.rotation-rig.chest.rotation-rig.hip.rotation;
      rig.root.x-=rig.facing*(stone?1:5)*punch;
      rig.tool(wind,punch,hit,guard,tail);
    }else{
      rig.arm.rotation-=10*ready+8*wind;
      rig.wrist.rotation+=7*release;
    }
    rig.lampLight?.(ready+punch);
  }else{
    rig.lampLight?.(0);
    rig.tool?.(0,0,0,0,0);
  }
  if (rig.lamp && rig.fringe) {
    // A hanging lantern counter-rotates at the hook, then its silk trails it.
    rig.lamp.rotation = -0.72 * (rig.arm.rotation + rig.wrist.rotation + rig.prop.rotation)
      + 4 * Math.sin(t * 3.4);
    rig.fringe.rotation = 9 * Math.sin(t * 3.5 - 0.8) - 16 * strike + 8 * guard;
  }
}

export function makeActors(game: PlayGame, w: WingContext, art: Gallery, playerSlot:string, foeSlot:string, foeName:string,
  anchors:{heroX:number;heroY:number;foeX:number;foeY:number}, layer:Sprite) {
  const atlas = art.source('actor-joints');
  const common = { layer, y: 145, width: 150, height: 136, role: 'actor', fallbackDraw: () => {} };
  const drawn = duelPlaces(drawnStand);
  const playerOptions = { ...common, x:drawn.hero.x, y:drawn.hero.y, label:w.text('player') };
  const playerActor = w.slot2d('actor-' + playerSlot.slice('actor-'.length), playerOptions);
  const player = mountRig(game, playerActor, playerSlot, true, w, atlas);
  const foeOptions = { ...common, x:drawn.foe.x, y:drawn.foe.y, label:foeName };
  const foeSlotActor = w.slot2d('actor-' + foeSlot.slice('actor-'.length), foeOptions);
  const foe = mountRig(game, foeSlotActor, foeSlot, false, w, atlas);
  // The stage table moves a portrait from where the duel was drawn for it: x 88 and 355 on the ground at 197 and 186.
  const place = ({hero,foe:rival}:DuelPlaces) => {
    for(const [actor,at,dx,dy] of [[playerActor,hero,anchors.heroX-88,anchors.heroY-197],
      [foeSlotActor,rival,anchors.foeX-355,anchors.foeY-186]] as const) {
      actor.scaleX=actor.scaleY=at.size;
      actor.x=at.x+dx; actor.y=at.y+dy;
    }
  };
  place(drawn);
  const rigs = { player, foe };
  let aiming=false;
  function step(dt: number): void {
    pose(player,dt,aiming,game.reducedMotion);
    pose(foe,dt,aiming,game.reducedMotion);
  }
  step(0);
  return {
    step,
    place,
    aim(active:boolean){aiming=active;},
    /** The keeper's flame, in the coordinates of the layer that draws the cast. */
    wick(layer:Sprite){
      // Only the visible jointed print owns this flame. Replacement portraits
      // keep their original screen anchor even while the hidden rig moves.
      if(!player.lamp || !player.root.parent?.visible)return;
      const p=player.lamp.localToGlobal(0,21);
      return layer.globalToLocal(p.x,p.y);
    },
    act(side: Side, move: string): void {
      const rig = rigs[side];
      const aliases: Record<string, string> = {
        hit: 'hurt', defend: 'block', shield: 'block', guard: 'block',
        death: 'die', lose: 'die', win: 'cheer', cast: 'attack'
      };
      rig.action = aliases[move] ?? move;
      rig.age = 0;
      w.act(rig.actor, rig.action);
    }
  };
}
