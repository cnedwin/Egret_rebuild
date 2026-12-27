import { createGeometry3D, createTrail3D, createUnlitMaterial3D, Mesh3D, Texture3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { Run } from './state.ts';
import type { CombatEvent } from './rules.ts';
import { flightResponse, hitResponse, riposteResponse, turnMoyu } from './combatFeel.ts';
import { nibPressure, trailClock } from './brushRules.ts';
function featherBrush() {
  const width = 96, height = 32, data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const t = (col + .5) / width, v = 2 * (row + .5) / height - 1;
    const bend = .17 * Math.sin(t * 4.8), pressure = nibPressure(t);
    const fibre = .5 + .5 * Math.sin(22 * v + 2.4 * t + 1.2 * Math.sin(t * 7));
    const edge = Math.max(0, Math.min(1, (pressure - Math.abs(v - bend)) * 8));
    const i = (row * width + col) * 4;
    // One dry edge, a bank of ink and a narrow jade core. Both fibres travel
    // with the same stroke, so the mark survives a fast turn without new draws.
    const lateral = (v - bend) / Math.max(.035, pressure);
    const wet = Math.max(0, 1 - Math.abs(lateral + .28) * 2);
    const sky = Math.max(0, 1 - Math.abs(lateral - .32) * 4.2);
    const broken = Math.sin(45 * v + 2.6 * Math.sin(t * 8.5)) > .77 && lateral > .46;
    data[i] = Math.round(245 - wet * 215);
    data[i+1] = Math.round(216 + sky * 39 - wet * 180);
    data[i+2] = Math.round(218 + sky * 37 - wet * 169);
    data[i+3] = Math.round(255 * edge * (broken ? .08 : Math.min(1, .32 + .63 * fibre + .52 * wet + .45 * sky)));
  }
  return new Texture3D({width,height,data},{name:'羽闪枯湿笔锋',minFilter:'linear',magFilter:'linear'});
}
function shadowGeometry() {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16;
    positions.push(Math.cos(a) * .83, 0, Math.sin(a) * .47);
    if (i > 1)
      indices.push(0, i - 1, i);
  }
  return createGeometry3D({ positions, indices });
}
// A single short split stroke in the camera plane. One mesh is shared by all
// contacts in a run, regardless of how many enemies the same sweep reaches.
function contactStroke() {
  const positions: number[] = [], indices: number[] = [];
  for (const [angle, length, width] of [[.55,.85,.064], [3.69,.72,.047], [2.14,.34,.043],
    [5.28,.38,.056], [.26,.45,.021], [3.18,.54,.024]]) {
    const x = Math.cos(angle), y = Math.sin(angle), base = positions.length / 3;
    positions.push(0,0,0, .17*x-y*width,.17*y+x*width,0, length*x,length*y,0,
      .12*x+y*width,.12*y-x*width,0);
    indices.push(base,base+1,base+2,base,base+2,base+3);
  }
  return createGeometry3D({ positions, indices });
}

// The slot swaps the entire kit actor for an independently animated GLB.
// Keep procedural controls on parents that the baked clips never key.
function bindMoyu(root: PlayThing3D['node']) {
  const bone = (part: string) => root.getObjectByName('moyu-' + part);
  const side = (suffix: string) => ({
    fold: bone('fold-' + suffix), tuck: bone('tuck-' + suffix),
    wrist: bone('wrist-' + suffix), pinion: bone('pinion-' + suffix)
  });
  return { root, keel: bone('keel'), mantle: bone('mantle'), left: side('left'), right: side('right') };
}

export function wingMotionView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, run: Run, hero: PlayThing3D) {
  const scope = w.scenes.scope;
  const calm = () => g.reducedMotion || w.settings.values.calm;
  // The kit fallback has a shoulder joint per wing. Slot replacements retain
  // their own rig and receive the selected action clip in combatView.
  const joints = [hero.node.getObjectByName('pinion-left'), hero.node.getObjectByName('pinion-right')];
  // Preserve the authored rest position when binding the two wrist pivots.
  const tips = joints.map((arm, index) => {
    const tip = hero.node.getObjectByName(index ? 'quills-right' : 'quills-left');
    if (!arm || !tip || arm.parent !== tip.parent) return;
    const [x,y,z] = tip.position;
    tip.removeFromParent();
    arm.addChild(tip);
    tip.setPosition(x-arm.position[0],y-arm.position[1],z-arm.position[2]);
    return tip;
  });
  let wristFold = 0, flex = 0;
  const nape = hero.node.getObjectByName('ink-nape');
  const streamers = hero.node.getObjectByName('ink-streamers');
  const feet = [hero.node.getObjectByName('step-left'),hero.node.getObjectByName('step-right')];
  let drift = 0, trailLift = 0;
  const moyu = c.characters[run.characterId].model === 'hero-moyu';
  let rig: ReturnType<typeof bindMoyu> | undefined;
  let fold = .31, flap = .16, yaw = run.facing;
  const respond = flightResponse(c);
  let flight = respond(run, 0, calm());
  let recoil = 0, cutSide = 1, tuck = 0, shoulderTurn = 0;
  const impact = hitResponse(), counter = riposteResponse();
  let clock = 0;
  const counterPose = counter.sample(0, false);
  let sweep = .46, fan = -.30;
  const tip = [0,0,0], offset = [0,0,0];
  function followSlot() {
    if (!moyu) return;
    if (hero.node.visible || !hero.visible) rig = undefined;
    else if (!rig?.root.parent) {
      const root = g.scene.children.find(child => child.name === 'moyu-rig');
      rig = root ? bindMoyu(root) : undefined;
    }
  }
  function pose(dash: boolean, seconds: number) {
    const airborne = run.altitude / c.mobility.glideHeight;
    const opened = run.glideActive ? Math.min(1, airborne * 2) : airborne * .7;
    // Lean back to cut the air, fan out on lift, then let the upstroke settle.
    const targetFold = dash ? .97 : .31 - opened * .44 + flight.load * .18 - flight.landing * .17;
    const stride = Math.min(1, Math.hypot(run.vx, run.vz) / c.characters[run.characterId].speed);
    const breathing = calm() ? 0 : (1 - opened) * (.032 * Math.sin(run.tick * .044)
      + .072 * stride * Math.sin(run.tick * 12 / c.rules.ticksPerSecond));
    const scull = joints[0] && moyu && !calm() ? .095 * opened * Math.sin(8.4 * run.tick / c.rules.ticksPerSecond) : 0;
    const targetFlap = dash ? .16 : .16 + scull + breathing + opened * (.07 * Math.sin(run.tick * .105) - .16);
    const blend = 1 - Math.exp(-seconds * 24);
    fold += (targetFold - fold) * blend;
    flap += (targetFlap - flap) * blend;
    // Air pressure bends the tips behind each wing beat. Do not run a
    // second clock during a pause, or add motion in reduced-motion mode.
    const flexGoal = calm() ? 0 : .064 * stride * Math.cos(run.tick * 12 / c.rules.ticksPerSecond)
      + opened * (.14 * Math.cos(run.tick * .14) - .083) + .18 * flight.landing - .09 * flight.load;
    flex += (flexGoal - flex) * (1 - Math.exp(-seconds * 17));
    wristFold += ((dash ? .28 : .059 + .15 * flight.load - .125 * opened) - wristFold)
      * (1 - Math.exp(-seconds * 13));
    if (!rig) return;
    const ease = calm() ? .25 : 1;
    sweep = .10 + fold * 1.16;
    const downstroke = Math.sin(run.tick * 8.4 / c.rules.ticksPerSecond);
    fan = -.30 + (flap - .16 + opened * .22 * downstroke) * ease - opened * .09 + flight.landing * .24;
    tuck += ((dash ? 1.12 : airborne * 1.32) - tuck) * blend;
    rig.left.tuck?.setRotation(tuck, 0, 0);
    rig.right.tuck?.setRotation(tuck, 0, 0);
  }
  function spread(left: number, right: number) {
    left += counterPose.left;
    right += counterPose.right;
    // The kit's long, raised primaries close downwards. The rig starts lower.
    joints[0]?.setRotation(0, -fold - .67 * left, -flap + .84 * left);
    joints[1]?.setRotation(0, fold + .67 * right, flap - .84 * right);
    const wingTwist = calm() ? 0 : bank * .008 + counterPose.twist * .12;
    tips[0]?.setRotation(-flex, -wristFold - .15 * left, flex + wingTwist + .14 * left);
    tips[1]?.setRotation(-flex, wristFold + .15 * right, -flex + wingTwist - .14 * right);
    rig?.left.fold?.setRotation(0, -sweep - .74 * left, -fan - .58 * left);
    rig?.right.fold?.setRotation(0, sweep + .74 * right, fan + .58 * right);
  }
  function plane(geometry: ReturnType<typeof createGeometry3D>, color: number, opacity: number) {
    const mat = scope.use(createUnlitMaterial3D({ color, opacity, alphaMode: 'blend', depthWrite: false, side: 'double' }));
    const mesh = new Mesh3D(scope.use(geometry), mat);
    mesh.pickable = mesh.castShadow = mesh.receiveShadow = false;
    g.scene.addChild(mesh);
    return { mesh, mat };
  }
  const shadow = plane(shadowGeometry(), 0x1b2223, .20);
  const spark = plane(contactStroke(), 0xfff7cb, 1);
  spark.mesh.name = 'moyu-contact';
  spark.mesh.visible = false;
  let flash = 0, power = 0;
  function contact(e: CombatEvent) {
    power = Math.min(1, e.amount / 50);
    const side = Math.max(-1, Math.min(1, (e.x - run.x) / 4));
    g.sfx.play('land', { volume: .34 + power * .29, pan: side * .6, pitch: 1.37 - power * .44 });
    if (calm()) return;
    if (!impact.active && Math.hypot(e.x - run.x, e.z - run.z) <= c.blade.range + .4)
      recoil = .58 + power * .42;
    flash = 1;
    spark.mesh.setPosition(e.x, .56, e.z);
    spark.mesh.setRotation(-.48, 0, side * .54);
  }
  const trailLife = w.tune<number>('featherTrailSeconds');
  const nib = scope.use(featherBrush());
  const feathers = ([
    { side: 1.32, front: 1.66, y: 1.08, width: .31, color: [ .28, 1.46, 1.20 ] },
    { side: -1.66, front: -.93, y: 1.47, width: .19, color: [ .42, .69, .60 ] },
    { side: 1.65, front: -.91, y: 1.47, width: .13, color: [ .16, .67, .56 ] }
  ] as const).map(spec => {
    // One persistent world-space ribbon per blade/wing tip. The engine bounds
    // the history and fades it by age; no meshes are allocated by a dash.
    const trail = createTrail3D({ lifetime: trailLife, points: 24, minDistance: .07, width: spec.width, endWidth: .004,
      map:nib, color: spec.color, endColor: 0x285350, opacity: .94, endOpacity: 0 });
    trail.pickable = trail.receiveShadow = trail.castShadow = false;
    g.scene.addChild(trail);
    scope.use({ dispose() { trail.removeFromParent(); trail.dispose(); } });
    return { ...spec, trail, pending:false, x:0, y:0, z:0 };
  });
  w.onTune('featherTrailSeconds', seconds => {
    if (typeof seconds === 'number' && seconds > 0)
      for (const f of feathers) f.trail.lifetime = seconds;
  }, { signal: scope.signal });
  let lastCharge = run.dashCount, lastFlight = run.glideActive, bank = 0;
  let lastSampleTick = run.tick, sampledSeconds = 0;
  let wind: ReturnType<Play3DGame['sfx']['loop']> | undefined;
  scope.use({ dispose() { wind?.stop(.08); } });
  // A draw may contain several simulation steps. Keep the intermediate ink
  // points, but attach the newest one after the full shoulder and bank pose.
  function finishTips(presenting: boolean) {
    for (const f of feathers) {
      if (!f.pending) continue;
      f.pending = false;
      const side = Math.sign(f.side), tipJoint = tips[side < 0 ? 0 : 1];
      if (presenting && hero.node.visible && tipJoint) {
        offset[0] = side * 1.42;
        offset[1] = -.122;
        offset[2] = -.78;
        tipJoint.localToWorld(tip, offset);
        f.trail.push(tip[0], tip[1], tip[2]);
      } else {
        f.trail.push(f.x, f.y, f.z);
      }
    }
  }
  function sample() {
    finishTips(false);
    // The preview can resolve many seconds in one display frame. Age the
    // fibres with the sampled movement so they cannot span the whole shore.
    const elapsed = trailClock(run.tick, lastSampleTick, c.rules.ticksPerSecond);
    lastSampleTick = run.tick;
    sampledSeconds += elapsed;
    for (const f of feathers) f.trail.update(elapsed);
    const dash = run.tick < run.dashUntil;
    const fresh = lastCharge !== run.dashCount || (!lastFlight && run.glideActive);
    lastCharge = run.dashCount;
    lastFlight = run.glideActive;
    followSlot();
    flight = respond(run, elapsed, calm());
    pose(dash, Math.min(.1, elapsed));
    if (!dash && !run.glideActive)
      return;
    const guard = impact.sample(0, calm());
    spread(guard.left, guard.right);
    const angle = dash ? run.dashAngle : moyu ? yaw : run.facing;
    const sx = Math.sin(angle), cz = Math.cos(angle);
    for (const f of feathers) {
      if (fresh)
        f.trail.clear();
      if (!dash && f.front > 0)
        continue;
      f.trail.opacity = (dash ? .94 : .43) * (calm() ? .58 : 1);
      f.trail.width = f.width * (dash ? 1.52 : .76);
      let x: number = f.side, y: number = f.y, z: number = f.front;
      const side = Math.sign(x);
      const wrist = side < 0 ? rig?.left.wrist : rig?.right.wrist;
      const quill = tips[side < 0 ? 0 : 1];
      if (!rig && quill && f.front < 0) {
        // Trail ink leaves the leading primary even during a folding turn.
        offset[0] = side * 1.42;
        offset[1] = -.122;
        offset[2] = -.78;
        quill.localToWorld(tip, offset);
        hero.node.worldToLocal(tip, tip);
        x = tip[0]; y = tip[1]; z = tip[2];
      } else if (rig && wrist && f.front < 0) {
        // Sample the posed wrist in actor space, then use the current fixed
        // step's origin. The slot itself only follows after this display frame.
        offset[0] = side * 1.17;
        offset[1] = .51;
        offset[2] = .19;
        wrist.localToWorld(tip, offset);
        rig.root.worldToLocal(tip, tip);
        x = tip[0] * rig.root.scale[0];
        y = tip[1] * rig.root.scale[1];
        z = tip[2] * rig.root.scale[2];
      } else if (f.front < 0 && joints[side < 0 ? 0 : 1]) {
        const dx = x - side * .19, dy = y - 1.25, dz = z + .06;
        const brace = side < 0 ? guard.left : guard.right;
        const a = side * (flap - .84 * brace), b = side * (fold + .67 * brace);
        const spread = dx * Math.cos(a) - dy * Math.sin(a);
        x = side * .19 + spread * Math.cos(b) + dz * Math.sin(b);
        y = 1.25 + dx * Math.sin(a) + dy * Math.cos(a);
        z = -.06 - spread * Math.sin(b) + dz * Math.cos(b);
      }
      const pitch = flight.pitch * Math.PI / 180;
      const ahead = y * Math.sin(pitch) + z * Math.cos(pitch);
      f.x = run.x + x * cz + ahead * sx;
      f.y = run.altitude + y * Math.cos(pitch) - z * Math.sin(pitch);
      f.z = run.z - x * sx + ahead * cz;
      f.pending = !rig && !!quill && f.front < 0 && hero.node.visible;
      if (!f.pending) f.trail.push(f.x, f.y, f.z);
    }
  }
  function event(e: CombatEvent, batch: readonly CombatEvent[]) {
    if (e.kind === 'hurt') {
      impact.begin(e, batch, run.enemies, yaw);
      // Preserve a simultaneous cut's direction even when the hit owns the clip.
      recoil = 0;
    }
    if (e.kind === 'slash' || e.kind === 'returnSlash') {
      cutSide = e.kind === 'returnSlash' ? -1 : 1;
      // An auto-attack may reach behind a strafing player. Never point
      // the feet away from the direction a neutral dash will actually take.
      const delta = Math.atan2(Math.sin(e.angle - yaw), Math.cos(e.angle - yaw));
      shoulderTurn = calm() ? 0 : Math.max(-.48, Math.min(.48, delta + .21 * cutSide));
    }
    if (e.kind === 'riposte') {
      counter.begin(clock, e.angle, run.dashAngle);
      recoil = shoulderTurn = 0;
    }
    if (e.kind === 'dash') {
      g.sfx.play('dash', { volume: .68, pan: Math.sin(run.dashAngle) * .42 });
      if (!calm()) {
        // Shed a short split plume at the launch point, leaving the landing clear.
        const dx = Math.cos(run.dashAngle), dz = -Math.sin(run.dashAngle);
        for (const side of [-1, 1]) {
          g.burst(e.x + side * dx * .72, .72 + run.altitude, e.z + side * dz * .72,
            { color: 0xe9f3dc, count: 3, speed: 1.65, gravity: 4, life: .31, size: .09 });
        }
      }
      g.burst(e.x, .93 + run.altitude, e.z, { color: 0x65dcd1, count: calm() ? 3 : 7, speed: 2.1, gravity: 3, life: .24, size: .07 });
    }
    else if (e.kind === 'takeoff') {
      g.sfx.play('glide', { volume: .65 });
      g.burst(e.x, .24, e.z, { color: 0x737b78, count: calm() ? 3 : 7, speed: 2, gravity: 4, life: .33, size: .078 });
    }
    else if (e.kind === 'land') {
      g.sfx.play('land', { volume: .53 });
      g.burst(e.x, .10, e.z, { color: 0x7b807e, count: calm() ? 2 : 6, speed: 2.4, gravity: 5, life: .23, size: .083 });
    }
  }
  function draw(dt: number, time: number) {
    clock = time;
    counter.sample(clock, calm() || impact.active);
    const tailTime = Math.max(0, dt - sampledSeconds);
    if (tailTime > 0) for (const f of feathers) f.trail.update(tailTime);
    sampledSeconds = 0;
    if (run.glideActive && !wind)
      wind = g.sfx.loop('wind', { fadeIn: .12, volume: .11 });
    if (!run.glideActive && wind) {
      wind.stop(.12);
      wind = undefined;
    }
    const dive = run.tick < run.dashUntil, lift = Math.min(1, run.altitude / c.mobility.glideHeight);
    const speed = Math.min(1, Math.hypot(run.vx, run.vz) / c.characters[run.characterId].speed);
    followSlot();
    const intent = dive ? run.dashAngle : run.facing;
    const turn = Math.atan2(Math.sin(intent - yaw), Math.cos(intent - yaw));
    yaw = turnMoyu(yaw, intent, dt, dive || !moyu || calm());
    const targetBank = calm() || dive ? 0 : Math.max(-1, Math.min(1, turn)) * (7 * speed + lift * 11);
    bank += (targetBank - bank) * (1 - Math.exp(-16 * dt));
    hero.x = run.x;
    hero.z = run.z;
    const stride = calm() ? 0 : speed * (1 - lift) * (1 - flight.dive) * (1 - flight.load);
    hero.y = run.altitude + Math.abs(Math.sin(clock * 12)) * .07 * stride;
    hero.rotationX = flight.pitch;
    hero.rotationY = yaw * 180 / Math.PI;
    hero.rotationZ = bank + Math.sin(clock * 12) * 2.6 * stride;
    const guard = impact.sample(dt, calm());
    spread(guard.left, guard.right);
    const turnChest = (shoulderTurn + counterPose.twist) * (1 - .7 * guard.brace);
    if (hero.node.visible) {
      // React after the body turns. All movement stays in the view and uses
      // absolute rotations, so a pause or direction reversal cannot accumulate drift.
      const quiet = calm();
      const driftGoal = quiet ? 0 : Math.max(-.51, Math.min(.51, turn*.49 - bank*.014 + turnChest*.24));
      drift += (driftGoal - drift) * (1 - Math.exp(-8*dt));
      trailLift += ((dive ? .32 : lift*.265 + .072*stride) - trailLift) * (1 - Math.exp(-10*dt));
      streamers?.setRotation(quiet ? 0 : trailLift + .057 * Math.sin(clock*4.3) - recoil*.132,
        quiet ? 0 : drift + .058 * Math.sin(clock*3.3), quiet ? 0 : -.52*drift);
      // The egret leads a turn with its gaze. The long feathers trail the same
      // input so that the silhouette opens before the body banks.
      const gaze = Math.max(-.35,Math.min(.35,turn));
      nape?.setRotation(quiet ? 0 : -.12*recoil+.087*guard.brace+.04*stride*Math.cos(clock*12),
        quiet ? 0 : gaze+.12*Math.sin(clock*1.65), quiet ? 0 : bank*.011);
      const legAngle = quiet ? 0 : Math.sin(clock*12) * stride*.37;
      const tuckLegs = quiet ? 0 : Math.min(1, lift + flight.dive)*1.18;
      feet[0]?.setRotation(tuckLegs+legAngle,0,0);
      feet[1]?.setRotation(tuckLegs-legAngle,0,0);
      hero.rotationX += 6 * recoil - 15 * guard.brace;
      hero.rotationZ += 16 * guard.roll - 9 * turnChest;
    }
    if (rig?.keel) {
      // Compress through the hips on touchdown, then open into the next step.
      const compression = flight.landing + (calm() ? 0 : flight.load * .78);
      rig.mantle?.setRotation(.16 * compression - .12 * recoil - .47 * guard.brace,
        turnChest - .12 * cutSide * recoil, .04 * cutSide * recoil + .39 * guard.roll);
      // Absorb the blow above the hips. Scaling the keel lifts both planted feet.
      rig.mantle?.setScale(1, 1 - .09 * guard.brace, 1);
      rig.keel.setScale(1, 1 - .11 * compression, 1);
    }
    finishTips(true);
    spark.mesh.visible = flash > 0 && !calm();
    if (spark.mesh.visible) {
      spark.mesh.setScale((.7 + .65 * power) * (1.45 - .55 * flash));
      spark.mat.opacity = flash * flash;
      spark.mat.touch();
    }
    flash = Math.max(0, flash - dt / .115);
    shoulderTurn *= Math.exp(-dt * 13);
    recoil *= Math.exp(-dt * 23);
    shadow.mesh.setPosition(run.x, .061, run.z);
    shadow.mesh.setScale(1 + lift * .48, 1, 1 + lift * .34);
    shadow.mat.opacity = .22 - .09 * lift;
    shadow.mat.touch();
  }
  return { sample, event, draw, contact, ringSocket: () => rig?.right.pinion };
}
