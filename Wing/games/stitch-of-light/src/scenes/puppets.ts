import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rows, tune } from '../content.ts';
import { content, strikeOf } from '../data.ts';
import { rigActor, type Rig } from './puppet-rig.ts';
import type { Foe } from '../state.ts';
import { dyePuppet } from './dye-puppets.ts';
import { dressLead, leadingPose } from './performer.ts';
import { curtainPrint } from './curtain-art.ts';

export interface Pose {
  foe?: Foe;
  x: number; y: number; facing: number; speed: number; verticalSpeed?: number;
  air?: boolean; lift?: number; dodge?: boolean; guard?: boolean; broken?: boolean;
  attack?: 'light' | 'heavy' | 'windup' | 'strike'; attackTime?: number; dead?: boolean;
}

function attackPose(p: Pose) {
  if (p.attack === 'windup') return {draw: 1, release: 0};
  if (p.attack === 'strike') return {draw: 0, release: 1};
  if (!p.attack) return {draw: 0, release: 0};
  const beat = strikeOf(p.attack);
  const age = p.attackTime ?? 0;
  const power = p.attack === 'heavy' ? 1 : .72;
  if (age < beat.windup) {
    const progress = age / Math.max(.001, beat.windup);
    return {draw: Math.sin(progress * Math.PI) * power, release: progress ** 3 * power};
  }
  const recover = Math.max(0, age - beat.windup - beat.active);
  return {draw: 0, release: Math.max(0, 1 - recover / Math.max(.001,beat.recovery)) * power};
}

function actorSlot(w: WingContext, id: string, parent: Sprite, width: number, height: number) {
  const options = {role:'puppet', x:0, y:-height / 2, width, height, layer:parent,
    fallbackDraw:curtainPrint(w,id,width,height)};
  return id.startsWith('hero-')
    ? w.slot2d('hero-' + id.slice('hero-'.length), options)
    : w.slot2d('foe-' + id.slice('foe-'.length), options);
}

export function makePuppet(game: PlayGame, w: WingContext, layer: Sprite, id: string) {
  const enemy = content.enemies.find(row => row.slot === id);
  if (enemy && ['fly','burst'].includes(enemy.behavior)) return dyePuppet(game,w,layer,id,enemy);
  const rig = rows<Rig>(w, 'rigs').find(row => row.id === id);
  const width = rig?.width ?? 80, height = rig?.height ?? 90;
  const lead = id.startsWith('hero-');
  const root = game.sprite(undefined, layer);
  const shadow = game.sprite(g => g.beginFill(0x281c20, .53)
    .moveTo(-width*.24,0).lineTo(-width*.39,-3).lineTo(-width*.54,-5)
    .lineTo(-width*.64,-9).lineTo(-width*.47,-11).lineTo(-width*.38,-7)
    .lineTo(-width*.12,-5).lineTo(width*.14,-2).lineTo(width*.23,1)
    .lineTo(width*.08,1).lineTo(-width*.06,-2).lineTo(-width*.24,0).endFill(), root);
  const figure = game.sprite(undefined, root);
  // Carved rods cost only two static strokes. The handles pivot with the puppeteer's wrist.
  const rods = game.sprite(g => g.lineStyle(1.05, 0x593a29, .53)
    .moveTo(-width*.07,-height*.38).lineTo(-width*.42,13)
    .lineStyle(.9, 0x795235, .49).moveTo(width*.24,-height*.48).lineTo(width*.56,15), figure);
  const slot = actorSlot(w, id, figure, width, height);
  const fitted = rig && rigActor(game, w, slot, rig);
  const perform = lead && rig && fitted ? dressLead(game,rig,fitted) : undefined;
  // Convert only when the eave thread is on screen. Both ends use the same
  // world transform, including the live slot's hit reaction and mirrored hand.
  function threadPin(world:Sprite) {
    if (!perform || !fitted?.active) return;
    // The seal bearer grips the back of the stamp. Anchor the cord at
    // its leading brass corner so a vertical pull clears his profile.
    const hand=fitted.joints.hand;
    const point=rig.style==='weight'?hand.localToGlobal(18,6):hand.localToGlobal();
    return world.globalToLocal(point.x,point.y);
  }
  const warning = game.sprite(g => g.lineStyle(2,0xf5bd75,.94).moveTo(0,0).lineTo(36,-4)
    .lineStyle(1,0xe79452,.85).moveTo(2,3).lineTo(27,3),figure);
  warning.x = width * .23; warning.y = -height * .48; warning.visible = false;
  if (lead) {
    const seal = game.sprite(g => g.lineStyle(1.3,0xffdf8f).beginFill(0x782e32)
      .moveTo(0,-6).lineTo(6,0).lineTo(0,7).lineTo(-6,0).lineTo(0,-6).endFill()
      .beginFill(0xffda81).drawCircle(0,0,1.6).endFill(), root);
    seal.y = -height - 7;
  }
  const flashSeconds = tune(w,'hitFlashSeconds');
  let flash = 0, stride = 0, landing = 0, wasAir = false;
  function act(move: string) {
    w.act(slot, move);
    if (move === 'hit') {flash = flashSeconds; fitted?.flash(!game.reducedMotion);}
  }
  function pose(p: Pose, time: number, dt: number) {
    root.visible = !p.dead;
    if (p.dead) return;
    root.x = p.x; root.y = p.y;
    const facing = p.facing < 0 ? -1 : 1;
    figure.scaleX = shadow.scaleX = facing;
    const air = !!p.air;
    if (!air && wasAir) landing = 1;
    wasAir = air;
    landing = Math.max(0, landing - dt * 5.8);
    const recoil = Math.max(0, flash / flashSeconds);
    flash = Math.max(0, flash - dt);
    if (!flash || game.reducedMotion) fitted?.flash(false);
    const lift = p.attack ? 0 : (p.lift ?? 0);
    const run = (1-lift) * Math.min(1, Math.abs(p.speed) / 165);
    stride += Math.abs(p.speed) * dt / (rig?.motion.run.stride ?? 23);
    const gait = Math.sin(stride);
    const breath = Math.sin(time * 2 * Math.PI / (rig?.breathSeconds ?? 1.6));
    const {draw, release} = attackPose(p);
    const tuck = air ? (p.verticalSpeed ?? -1) <= 0 ? 1 : .45 : 0;
    const fall = air && (p.verticalSpeed ?? 0) > 0 ? 1 : 0;
    const crouch = p.dodge ? 1 : 0;
    const guard = p.guard ? 1 : 0;
    const broken = p.broken ? 1 : 0;
    const lean = 4 * run + release * (rig?.motion.attack.lean ?? 10) - draw * 10 - recoil * (rig?.motion.hurt.stagger ?? 14) - broken * 12 + guard * 4;
    figure.y = -Math.abs(gait) * 2.5 * run + landing * 2.5;
    figure.scaleY = 1 - crouch * .25 - landing * .08;
    warning.visible = p.attack === 'windup';
    if (warning.visible) warning.alpha = game.reducedMotion ? .94 : .6 + .4 * Math.abs(Math.sin(time * 14));
    rods.rotation = -release * 7 + draw * 4 + gait * run * 2.5 - lift * 14;
    shadow.scaleY = air ? .58 : 1;
    shadow.alpha = air ? .60 : 1;
    if (!rig || !fitted) return;
    fitted.update(time);
    rods.visible=!perform || !fitted.active;
    if (!fitted.active) return;
    const j = fitted.joints;
    j.hip.x = fitted.hip.x + release * 8 - draw * 3 - recoil * 3 + crouch * 3;
    j.hip.y = fitted.hip.y + landing * 1.8;
    const still = 1 - run;
    j.torso.y = (breath - 1) * rig.breathPixels * .5 * still;
    j.torso.rotation = lean + crouch * 18 - fall * 3 + breath * still;
    j.head.rotation = -lean * .46 - crouch * 9 - recoil * rig.motion.hurt.snap + draw * 7 + breath * 1.4;
    const hound = rig.style === 'hound';
    // Winding the shoulder draws the elbow back; the wrist follows through on the active frame.
    // The shield stays close to the breast, the caster throws overhead and the hound lashes its tail.
    const armArc = rig.motion.attack.shoulder;
    const elbowArc = rig.motion.attack.elbow;
    j.arm.rotation = draw * -armArc * .70 + release * armArc - recoil * 17
      + guard * -8 + broken * 24 + gait * run * rig.motion.run.arm + tuck * 8 + breath * still * 2;
    j.forearm.rotation = draw * -elbowArc + release * elbowArc + recoil * 18 + guard * 8
      - gait * run * 6 + tuck * -12 + (hound ? Math.sin(stride - .6) * run * 7 : 0);
    // Let the cut-paper cuff settle one beat behind the forearm.
    const follow = game.reducedMotion || p.foe ? 0 : 4*run*Math.sin(stride-.78)+3*release*draw;
    j.hand.rotation = follow + draw * 9 - release * rig.motion.attack.wrist
      + recoil * 7 + fall * 7 + breath * still * 1.3;
    // The shoulder rises before the cuff opens. The heavy puppet's bent arm
    // starts on the opposite side of the torso, so its elbow turns outward.
    if (lift) {
      j.torso.rotation -= lift * 8;
      j.head.rotation -= lift * 5;
      j.arm.rotation += lift * (rig.style === 'weight' ? -44 : -31);
      j.forearm.rotation += lift * (rig.style === 'weight' ? -26 : 13);
      j.hand.rotation += lift * 16;
    }
    function leg(side: string, phase: number, near: boolean) {
      const wave = Math.sin(stride + phase) * run;
      const bend = Math.max(0, Math.cos(stride + phase)) * run;
      const thigh = wave * rig.motion.run.thigh - tuck * (near ? rig.motion.jump.tuck : -13)
        + fall * (near ? -5 : 8) + landing * (near ? -9 : 9)
        + crouch * (near ? -23 : 16) + release * (near ? -8 : 7) + lift * (near ? -14 : 13);
      const calf = bend * rig.motion.run.knee + tuck * (near ? rig.motion.jump.fold : 18)
        + landing * 14 + crouch * 15 - release * 5;
      j[side + 'Thigh'].rotation = thigh;
      j[side + 'Calf'].rotation = calf;
      j[side + 'Foot'].rotation = -(thigh + calf) * (air ? .30 : .72) + fall * 10;
    }
    leg('far', Math.PI, false);
    leg('near', 0, true);
    if (perform) {
      const {sway,lag}=leadingPose(fitted,rig,{stride,run,draw,release,lift,tuck,fall,landing,
        dodge:crouch,recoil,breath,reduced:game.reducedMotion});
      figure.scaleY=1-crouch*.115-landing*.044;
      figure.y=air?-Math.abs(gait)*run:0;
      perform(!air,sway,lag);
    }
    if (hound) {
      leg('rear', .24, false);
      leg('front', Math.PI + .24, true);
    }
  }
  return {root, shadow, act, pose, width, height, threadPin, shadowOffset: 0};
}
