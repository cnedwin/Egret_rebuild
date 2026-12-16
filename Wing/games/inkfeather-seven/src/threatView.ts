import { createGeometry3D, createUnlitMaterial3D, InstancedMesh3D, type Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { isBossKind, type Content } from './content.ts';
import { dashTicks, inRushLane, rushRemaining } from './movement.ts';
import type { CombatEvent } from './rules.ts';
import type { Enemy, Run } from './state.ts';
// All enemy warnings use paper over graphite. Thin contrasting insets survive both
// bare shore and old black ink. Geometry is expressed in the rules' local axes.
function strokes() {
  const positions: number[] = [], colors: number[] = [];
  const black = .013, grey = .17, white = .91;
  function tri(a: number[], b: number[], c: number[], tone: number) {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; ++i)
      colors.push(tone, tone, tone);
  }
  function flat(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, tone: number, y = 0) {
    tri([ax, y, az], [bx, y, bz], [cx, y, cz], tone);
  }
  function band(left: number, right: number, from: number, to: number, tone: number, y = 0) {
    flat(left, from, right, from, left, to, tone, y);
    flat(right, from, right, to, left, to, tone, y);
  }
  function arc(from: number, to: number, inner: number, outer: number, tone: number, y = 0) {
    const n = Math.max(2, Math.ceil((to - from) * 10));
    for (let i = 0; i < n; ++i) {
      const a = from + (to - from) * i / n, b = from + (to - from) * (i + 1) / n;
      const ax = Math.sin(a), az = Math.cos(a), bx = Math.sin(b), bz = Math.cos(b);
      flat(ax * outer, az * outer, bx * outer, bz * outer, ax * inner, az * inner, tone, y);
      flat(ax * inner, az * inner, bx * outer, bz * outer, bx * inner, bz * inner, tone, y);
    }
  }
  function make() { return createGeometry3D({ positions, colors }); }
  return { tri, flat, band, arc, make, black, grey, white };
}
function arrow(ready = false) {
  const s = strokes();
  // Keep the two sides of the marked bite visible through the player. A dry
  // centre and tapered barbs show the rush direction on both sand and stains.
  for (const side of [-1,1]) {
    s.flat(side*.14,.04,side*.08,.76,side*.19,.65,s.grey);
    s.flat(side*.36,.68,side*.14,.73,0,1,s.black);
    s.flat(side*.28,.707,side*.17,.743,side*.042,.936,s.white,.003);
  }
  for (let i=0;i<4;i++) {
    const z=.15+i*.15;
    s.flat(-.065,z,.065,z,0,z+.10,s.black);
  }
  if (ready) {
    // A second, hooked pair of barbs opens sideways to signal the exit.
    // Shape and contrast carry the cue even without the turquoise accent.
    for (const side of [-1,1]) {
      s.flat(side*.09,.12,side*.51,.54,side*.31,.78,s.black,.005);
      s.flat(side*.13,.18,side*.43,.55,side*.30,.69,s.white,.008);
    }
  }
  return s.make();
}
function aim() {
  const s = strokes();
  // In a firing line several paths cross under the hero. Leave open paper
  // between pointed dabs while marking both the origin and the impact end.
  for (let i = 0; i < 6; ++i) {
    const z = i / 6, reach = i === 5 ? 1 : z + .096;
    const shoulder = z + (reach-z)*.32, width = i === 5 ? .76 : .52;
    s.flat(0,z,-width,shoulder,0,reach,s.grey);
    s.flat(0,z,0,reach,width*.77,shoulder,s.black);
    s.flat(0,shoulder-.009,-width*.33,shoulder+.008,0,reach-.014,s.white,.003);
  }
  return s.make();
}
function lane() {
  const s = strokes();
  for (const side of [-1, 1]) {
    const edge = side * .50;
    for (let i=0;i<7;i++) {
      const z=i/7, tip=i===6?1:z+.094;
      s.flat(edge,z,edge-side*.069,z+.027,edge,tip,s.grey);
      s.flat(edge-side*.014,z+.021,edge-side*.039,z+.036,edge-side*.009,tip-.012,s.white,.003);
    }
  }
  for (let i = 1; i < 5; ++i) {
    const z = i * .2 - .06;
    s.flat(-.28, z, 0, z + .049, -.07, z, s.black);
    s.flat(.07, z, 0, z + .049, .28, z, s.black);
  }
  return s.make();
}
function circle(broken: boolean) {
  const s = strokes(), turn = Math.PI * 2;
  s.arc(0, turn, .91, 1, s.black);
  s.arc(0, turn, .94, .966, s.white, .004);
  const cuts = broken ? 6 : 4;
  for (let i = 0; i < cuts; ++i) {
    const a = turn * i / cuts;
    s.arc(a + .05, a + (broken ? .63 : .28), .78, .87, s.black);
    s.arc(a + .07, a + .14, .80, .85, s.white, .004);
  }
  if (!broken) {
    s.band(-.13, .13, -.033, .033, s.black);
    s.band(-.033, .033, -.13, .13, s.black);
  }
  return s.make();
}
function bolt() {
  const s = strokes(), tip = [0, 0, .73], tail = [0, .02, -.68];
  const rim = [[-.15, 0, -.07], [0, .17, -.14], [.15, .01, -.09], [0, -.12, -.15]];
  for (let i = 0; i < 4; ++i) {
    const next = rim[(i + 1) % 4];
    s.tri(rim[i], next, tip, i === 0 ? s.white : s.black);
    s.tri(next, rim[i], tail, i === 0 ? s.grey : s.black);
  }
  return s.make();
}
/** A ribbed tile tumbles broadside through the high plane. Its pale curved
 * lip is visible against an enemy as well as against the shore. */
function roofTile() {
  const s = strokes();
  for (let i = 0; i < 6; i++) {
    const x = (i - 3) / 6, nx = (i - 2) / 6;
    const y = .21 * (1 - Math.cos(x * Math.PI)), ny = .21 * (1 - Math.cos(nx * Math.PI));
    s.tri([x, y, -.27], [nx, ny, -.27], [x, y, .37], i < 3 ? s.grey : s.black);
    s.tri([x, y, .37], [nx, ny, -.27], [nx, ny, .37], i < 3 ? s.grey : s.black);
    s.tri([x, y, .37], [nx, ny, .37], [nx, ny + .075, .35], s.white);
    s.tri([x, y, .37], [nx, ny + .075, .35], [x, y + .075, .35], s.white);
  }
  return s.make();
}
/** Two ragged rails mark the exact sides of the footprint. The interior
 * stays transparent so the player, the safe gap and earlier ink stay distinct. */
function bossRails() {
  const s = strokes();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const t = i / 26, next = (i + 1) / 26;
      const thickness = (u: number) => .013 + .015 * Math.sin(u * Math.PI) ** .65 + .007 * Math.sin(29 * u + side);
      const x = side * .50, a = x - side * thickness(t), b = x - side * thickness(next);
      if (i % 4 === 2) continue;
      s.flat(x, t, x, next, a, t, s.grey);
      s.flat(a, t, x, next, b, next, s.grey);
      if (i % 7 !== 0) {
        s.flat(a, t, b, next, a - side * .012, t, s.white, .005);
        s.flat(a - side * .012, t, b, next, b - side * .009, next, s.white, .005);
      }
      if (i % 6 === 1)
        s.flat(a - side * .011, t, a - side * .031, t + .012, b - side * .014, next + .029, s.grey);
    }
  }
  for (let i = 0; i < 4; i++) {
    const z = .15 + .22 * i;
    s.flat(-.082, z, .004, z + .025, -.024, z + .006, s.grey);
    s.flat(.073, z + .003, .004, z + .025, .032, z + .010, s.grey);
  }
  return s.make();
}
function movingWave() {
  const s = strokes();
  for (let i = 0; i < 10; i++) {
    const l = -.5 + i * .10, r = l + .104, peak = .36 + .45 * Math.sin(2.1 * i + .2) ** 2;
    s.tri([l, 0, 0], [r, 0, .07], [l + .067, peak, .035], s.black);
    s.tri([l + .067, peak, .035], [r, 0, .07], [r - .005, peak * .53, .11], s.grey);
    s.tri([l + .041, peak * .60, .026], [l + .070, peak + .024, .04], [l + .083, peak * .55, .057], s.white);
  }
  return s.make();
}
function fallingStone() {
  const s = strokes();
  // A lopsided inkstone tapering into three wet drips. The broad shoulder
  // catches paper light which stays readable even above a field of old ink.
  const corners = [[-.64, .18, -.35], [.11, .22, -.51], [.61, .16, -.19], [.53, .14, .31], [-.21, .17, .47], [-.55, .18, .23]];
  const top = [-.07, .44, -.04], peak = [.05, -.22, .04];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    s.tri(a, b, top, i === 1 ? s.white : i % 2 ? s.black : s.grey);
    s.tri(a, peak, b, i % 3 ? s.black : s.grey);
  }
  return s.make();
}
function reedThrust() {
  const s = strokes();
  for (let fibre = 0; fibre < 7; fibre++) {
    const start = (fibre - 3) * .024, reach = 1 - .025 * Math.abs(fibre - 3);
    const shoulder = start * .80 + .026 * Math.sin(2.2 * fibre);
    s.flat(start - .009, 0, shoulder - .015, .54, start + .010, 0, fibre % 3 ? s.black : s.grey);
    s.flat(start + .010, 0, shoulder - .015, .54, shoulder + .017, .54, fibre % 3 ? s.black : s.grey);
    s.flat(shoulder - .015, .54, start * .69, reach, shoulder + .017, .54, fibre === 3 ? s.white : s.black);
  }
  return s.make();
}
export function threatView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, r: Run) {
  const scope = w.scenes.scope;
  const material = scope.use(createUnlitMaterial3D({ vertexColors: true, side: 'double', fog: false }));
  const counterMaterial = scope.use(createUnlitMaterial3D({ color: 0x2ef7d7, vertexColors: true, side: 'double', fog: false }));
  const counterTicks = dashTicks(c);
  const unit = 128;
  function batch(geo: ReturnType<typeof createGeometry3D>, name: string, ink = material) {
    const geometry = scope.use(geo), pages: InstancedMesh3D[] = [];
    let used = 0;
    return {
      reset() { used = 0; },
      add(x: number, y: number, z: number, a: number, width: number, length: number) {
        const page = Math.floor(used / unit), index = used % unit;
        let mesh = pages[page];
        if (!mesh) {
          mesh = new InstancedMesh3D(geometry, ink, unit);
          mesh.name = name;
          mesh.castShadow = mesh.receiveShadow = mesh.pickable = mesh.frustumCulled = false;
          pages.push(g.scene.addChild(mesh));
          scope.use({ dispose() { mesh.removeFromParent(); } });
        }
        mesh.setTransformAt(index, [x, y, z], [0, Math.sin(a / 2), 0, Math.cos(a / 2)], [width, 1, length]);
        used++;
      },
      flush() {
        for (let i = 0; i < pages.length; ++i) {
          pages[i].count = Math.max(0, Math.min(unit, used - i * unit));
          pages[i].visible = pages[i].count > 0;
        }
      }
    };
  }
  const arrows = batch(arrow(), 'Locked rush'), sights = batch(aim(), 'Ink string'), lanes = batch(lane(), 'Twin strokes'), guard = batch(circle(false), 'Guard seal'), paper = batch(circle(true), 'Burst seal'), projectiles = batch(bolt(), 'Elevated ink shafts');
  const counters = batch(arrow(true), '回翎斩 · 扑线', counterMaterial);
  const tiles = batch(roofTile(), 'Eave tiles'), breakers = batch(movingWave(), 'Breakers either side of clear water');
  const bossLines = batch(bossRails(), 'Boss brush lanes');
  const stones = batch(fallingStone(), 'Falling inkstones'), thrusts = batch(reedThrust(), 'Reed strike fibres');
  const batches = [arrows, counters, sights, lanes, guard, paper, projectiles, tiles, breakers, bossLines, stones, thrusts];
  const soundReady = new Map<string, number>();
  let clock = 0, splashBudget = 4;
  function sound(key: string, e: CombatEvent, volume: number, gate = .18) {
    if ((soundReady.get(key) ?? -1) > clock)
      return;
    const distance = Math.hypot(r.x - e.x, r.z - e.z);
    g.sfx.play(key, { volume: volume * Math.max(.18, 1 - distance / 22) });
    soundReady.set(key, clock + gate);
  }
  function twin(x: number, z: number, a: number, y: number, length: number, species: string) {
    const elite = c.species[species], offset = elite.offset!, width = elite.width!;
    for (const sign of [-1, 1])
      lanes.add(x + sign * offset * Math.cos(a), y, z - sign * offset * Math.sin(a), a, width, length);
  }
  function bossBrush(kind: Enemy['kind'], move: Enemy['bossMove'], x: number, z: number,
    a: number, t: number, release: boolean) {
    if (!isBossKind(c, kind) || !move) return;
    const row = c.bossByKind[kind], y = release ? .14 : .103;
    if (move === 'eaveDrop' || move === 'inkstone') {
      const radius = row.radius!;
      paper.add(x, y, z, 0, radius, radius);
      // A second stroke meets the fixed rim precisely when the tell ends.
      const expanding = radius * (.19 + .81 * t);
      guard.add(x, y + .012, z, t * .31, expanding, expanding);
      if (!release) {
        const height = .27 + 3.1 * (1 - t * t);
        if (move === 'eaveDrop')
          tiles.add(x, height, z, a + .42 * t, 1.58, 2.18);
        else
          stones.add(x, height, z, a + .23 * t, 1.48, 1.48);
      }
    } else if (move === 'tileFan' || move === 'inkFan') {
      const shots = row.fanShots!;
      for (let i=0; i<shots; i++) {
        const angle = a + (i-(shots-1)/2)*row.spread!;
        bossLines.add(x, y, z, angle, 2 * row.projectileRadius!, row.length);
        sights.add(x, y + .006, z, angle, .115, row.length);
        arrows.add(x, y + .009, z, angle, .41, row.length * (.28 + .72 * t));
      }
    } else if (move === 'shoreWave') {
      const sideWidth = (row.width! - row.gap!) / 2, offset = (row.width! + row.gap!) / 4;
      for (const s of [-1, 1]) {
        const bx = x + s * offset * Math.cos(a), bz = z - s * offset * Math.sin(a);
        bossLines.add(bx, y, bz, a, sideWidth, row.length);
        if (release) breakers.add(bx + Math.sin(a) * row.length * t, y, bz + Math.cos(a) * row.length * t, a, sideWidth, 1);
      }
    } else {
      bossLines.add(x, y, z, a, row.width!, row.length);
      if (release)
        thrusts.add(x, .38 + .32 * (1 - t), z, a, row.width!, row.length);
      else
        arrows.add(x, y + .010, z, a, row.width!, row.length * (.28 + .72 * t));
    }
  }
  const releases: {
    e: CombatEvent;
    end: number;
  }[] = [];
  function event(e: CombatEvent) {
    const calm = g.reducedMotion || w.settings.values.calm;
    switch (e.kind) {
      case 'bossStrike':
        if (releases.length >= 48) releases.shift();
        releases.push({ e, end: clock + .36 });
        if (e.bossMove === 'eaveDrop' || e.bossMove === 'inkstone')
          g.burst(e.x, .26, e.z, { color: 0x323031, count: calm ? 6 : 16, speed: 5.4, gravity: 11, life: .46, size: .16 });
        break;
      case 'houndTell':
      case 'rushTell':
        sound('houndTell', e, .73);
        break;
      case 'rush':
        sound('inkImpact', e, .44);
        break;
      case 'guardTell':
        sound('guardTell', e, .83);
        break;
      case 'archerTell':
        sound('bowDraw', e, .72);
        break;
      case 'shot':
        sound('bowRelease', e, .87);
        break;
      case 'blastTell':
        sound('blastTell', e, .78);
        break;
      case 'eliteTell':
        sound('eliteTell', e, .95);
        break;
      case 'elite':
        sound('eliteArrival', e, 1, .75);
        break;
      case 'wave':
        g.sfx.play('tideTurn', { volume: .56 });
        break;
      case 'guardSlam':
      case 'blast':
      case 'eliteStrike': {
        sound('inkImpact', e, .94);
        if (releases.length >= 48)
          releases.shift();
        releases.push({ e, end: clock + .24 });
        // A fast-forwarded frame can resolve hundreds of casts. Their game
        // results and marks all survive; only nearby droplets share a budget.
        if (splashBudget <= 0 || (r.x - e.x) ** 2 + (r.z - e.z) ** 2 > 300)
          break;
        splashBudget--;
        if (e.kind === 'eliteStrike') {
          const mid = e.amount * .5, offset = c.species[e.enemy!].offset!;
          for (const side of [-1, 1])
            g.burst(e.x + Math.sin(e.angle) * mid + side * Math.cos(e.angle) * offset, .23, e.z + Math.cos(e.angle) * mid - side * Math.sin(e.angle) * offset, { color: 0x252525, count: calm ? 3 : 8, speed: 3.1, gravity: 9, life: .31, size: .11 });
        }
        else {
          g.burst(e.x, .22, e.z, { color: 0x202020, count: calm ? 5 : 13, speed: 4, gravity: 10, life: .39, size: .14 });
        }
        break;
      }
    }
  }
  function draw(dt: number) {
    clock += dt;
    splashBudget = 4;
    for (const b of batches)
      b.reset();
    for (const e of r.enemies) {
      if (e.windup <= 0 && !e.rushSpeed)
        continue;
      const s = c.species[e.kind];
      if (isBossKind(c, e.kind)) {
        const mark = e.bossMove === 'inkstone' || e.bossMove === 'eaveDrop';
        bossBrush(e.kind, e.bossMove, mark ? e.targetX : e.x, mark ? e.targetZ : e.z, e.facing,
          Math.max(0, Math.min(1, 1 - e.windup / Math.max(1, e.bossTellTicks ?? e.windup))), false);
      }
      else if (s.behavior === 'hound' || (s.behavior === 'ant' && e.rushSpeed)) {
        const length = rushRemaining(e);
        if (length > 0) {
          const ready = e.windup <= counterTicks && r.tick >= r.dashUntil && r.dashCharges > 0 && inRushLane(r, e, c);
          (ready ? counters : arrows).add(e.x, .083, e.z, e.facing, s.reach! * 2, length);
        }
      }
      else if (s.behavior === 'guard') {
        guard.add(e.targetX, .087, e.targetZ, 0, s.range!, s.range!);
      }
      else if (s.behavior === 'archer') {
        sights.add(e.x, .086, e.z, e.facing, .16, s.range!);
      }
      else if (s.behavior === 'elite') {
        twin(e.x, e.z, e.facing, .086, s.range!, e.kind);
      }
    }
    for (const h of r.hazards) {
      if (h.kind === 'blast') {
        const t = Math.max(0, Math.min(1, (r.tick - h.started) / Math.max(1, h.until - h.started)));
        paper.add(h.x, .089, h.z, 0, h.radius, h.radius);
        const pulse = h.radius * (.19 + .68 * t);
        paper.add(h.x, .091, h.z, .35, pulse, pulse);
      }
      else {
        if (h.bossKind && c.species[h.bossKind].behavior === 'eave') tiles.add(h.x, 1.31, h.z, h.angle + (r.tick - h.started) * .051, 1.07, 1.19);
        else projectiles.add(h.x, 1.27, h.z, h.angle, h.bossKind ? 2.16 : 1, h.bossKind ? 1.18 : 1);
        sights.add(h.x, .085, h.z, h.angle, .15, .52);
      }
    }
    for (let i = releases.length - 1; i >= 0; --i) {
      const { e, end } = releases[i], life = end - clock;
      if (life <= 0) {
        releases.splice(i, 1);
        continue;
      }
      if (e.kind === 'bossStrike' && e.bossKind) {
        bossBrush(e.bossKind, e.bossMove, e.x, e.z, e.angle, 1 - life / .36, true);
        continue;
      }
      const t = 1 - life / .24;
      if (e.kind === 'eliteStrike')
        twin(e.x, e.z, e.angle, .11 + Math.sin(t * Math.PI) * .32, e.amount, e.enemy!);
      else {
        const radius = e.amount * (.38 + .62 * t);
        paper.add(e.x, .11 + Math.sin(t * Math.PI) * .16, e.z, t * .31, radius, radius);
      }
    }
    for (const b of batches)
      b.flush();
  }
  return { event, draw };
}
