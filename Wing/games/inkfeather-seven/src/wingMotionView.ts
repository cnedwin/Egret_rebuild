import { createGeometry3D, createTrail3D, createUnlitMaterial3D, Mesh3D, Texture3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { Run } from './state.ts';
import type { CombatEvent } from './rules.ts';
import { nibPressure, trailClock } from './brushRules.ts';
function featherBrush() {
  const width = 96, height = 32, data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const t = (col + .5) / width, v = 2 * (row + .5) / height - 1;
    const bend = .17 * Math.sin(t * 4.8), pressure = nibPressure(t);
    const fibre = .5 + .5 * Math.sin(22 * v + 2.4 * t + 1.2 * Math.sin(t * 7));
    const edge = Math.max(0, Math.min(1, (pressure - Math.abs(v - bend)) * 8));
    const i = (row * width + col) * 4;
    data[i] = data[i+1] = data[i+2] = 255;
    data[i+3] = Math.round(255 * edge * (.25 + .75 * fibre));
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
export function wingMotionView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, run: Run, hero: PlayThing3D) {
  const scope = w.scenes.scope;
  const calm = () => g.reducedMotion || w.settings.values.calm;
  // The kit fallback has a shoulder joint per wing. Slot replacements retain
  // their own rig and receive Wing's jump / attack clips in event().
  const joints = [hero.node.getObjectByName('pinion-left'), hero.node.getObjectByName('pinion-right')];
  let fold = .31, flap = .16;
  function pose(dash: boolean, seconds: number) {
    const airborne = run.altitude / c.mobility.glideHeight;
    const opened = run.glideActive ? Math.min(1, airborne * 2) : airborne * .7;
    // Lean back to cut the air, fan out on lift, then let the upstroke settle.
    const targetFold = dash ? .97 : .31 - opened * .44;
    const targetFlap = dash ? .16 : .16 + opened * (.07 * Math.sin(run.tick * .105) - .16);
    const blend = 1 - Math.exp(-seconds * 24);
    fold += (targetFold - fold) * blend;
    flap += (targetFlap - flap) * blend;
    joints[0]?.setRotation(0, -fold, -flap);
    joints[1]?.setRotation(0, fold, flap);
  }
  function plane(geometry: ReturnType<typeof createGeometry3D>, color: number, opacity: number) {
    const mat = scope.use(createUnlitMaterial3D({ color, opacity, alphaMode: 'blend', depthWrite: false, side: 'double' }));
    const mesh = new Mesh3D(scope.use(geometry), mat);
    mesh.pickable = mesh.castShadow = mesh.receiveShadow = false;
    g.scene.addChild(mesh);
    return { mesh, mat };
  }
  const shadow = plane(shadowGeometry(), 0x1b2223, .20);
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
    return { ...spec, trail };
  });
  w.onTune('featherTrailSeconds', seconds => {
    if (typeof seconds === 'number' && seconds > 0)
      for (const f of feathers) f.trail.lifetime = seconds;
  }, { signal: scope.signal });
  let lastCharge = run.dashCount, lastFlight = run.glideActive, lastYaw = run.facing, bank = 0;
  let lastSampleTick = run.tick, sampledSeconds = 0;
  let wind: ReturnType<Play3DGame['sfx']['loop']> | undefined;
  scope.use({ dispose() { wind?.stop(.08); } });
  function sample() {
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
    pose(dash, 1 / c.rules.ticksPerSecond);
    if (!dash && !run.glideActive)
      return;
    const angle = dash ? run.dashAngle : run.facing, sx = Math.sin(angle), cz = Math.cos(angle);
    for (const f of feathers) {
      if (fresh)
        f.trail.clear();
      if (!dash && f.front > 0)
        continue;
      f.trail.opacity = (dash ? .94 : .43) * (calm() ? .58 : 1);
      f.trail.width = f.width * (dash ? 1 : .58);
      let x = f.side, y = f.y, z = f.front;
      const side = Math.sign(x);
      if (f.front < 0 && joints[side < 0 ? 0 : 1]) {
        const dx = x - side * .19, dy = y - 1.25, dz = z + .06;
        const a = side * flap, b = side * fold;
        const spread = dx * Math.cos(a) - dy * Math.sin(a);
        x = side * .19 + spread * Math.cos(b) + dz * Math.sin(b);
        y = 1.25 + dx * Math.sin(a) + dy * Math.cos(a);
        z = -.06 - spread * Math.sin(b) + dz * Math.cos(b);
      }
      const pitch = (dash ? 25 : 15 * run.altitude / c.mobility.glideHeight) * Math.PI / 180;
      const ahead = y * Math.sin(pitch) + z * Math.cos(pitch);
      f.trail.push(run.x + x * cz + ahead * sx, run.altitude + y * Math.cos(pitch) - z * Math.sin(pitch),
        run.z - x * sx + ahead * cz);
    }
  }
  function event(e: CombatEvent) {
    if (e.kind === 'dash') {
      g.sfx.play('dash', { volume: .68 });
      w.act(hero, 'attack');
      g.burst(e.x, .93 + run.altitude, e.z, { color: 0x65dcd1, count: calm() ? 3 : 7, speed: 2.1, gravity: 3, life: .24, size: .07 });
    }
    else if (e.kind === 'takeoff') {
      w.act(hero, 'jump');
      g.sfx.play('glide', { volume: .65 });
      g.burst(e.x, .24, e.z, { color: 0x737b78, count: calm() ? 3 : 7, speed: 2, gravity: 4, life: .33, size: .078 });
    }
    else if (e.kind === 'land') {
      g.sfx.play('land', { volume: .53 });
      g.burst(e.x, .10, e.z, { color: 0x7b807e, count: calm() ? 2 : 6, speed: 2.4, gravity: 5, life: .23, size: .083 });
    }
  }
  function draw(dt: number, clock: number) {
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
    const yaw = dive ? run.dashAngle : run.facing;
    const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
    lastYaw = yaw;
    const targetBank = lift * Math.max(-17, Math.min(17, turn / Math.max(.016, dt) * 3.5));
    bank += (targetBank - bank) * (1 - Math.exp(-10 * dt));
    hero.x = run.x;
    hero.z = run.z;
    hero.y = run.altitude + (dive ? 0 : Math.abs(Math.sin(clock * 12)) * .07 * speed * (1 - lift));
    hero.rotationX = dive ? 25 : lift * 15;
    hero.rotationY = yaw * 180 / Math.PI;
    hero.rotationZ = bank + Math.sin(clock * 12) * 2.6 * speed * (1 - lift);
    shadow.mesh.setPosition(run.x, .061, run.z);
    shadow.mesh.setScale(1 + lift * .48, 1, 1 + lift * .34);
    shadow.mat.opacity = .22 - .09 * lift;
    shadow.mat.touch();
  }
  return { sample, event, draw };
}
