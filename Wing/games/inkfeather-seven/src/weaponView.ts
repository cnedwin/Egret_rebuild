import { createGeometry3D, createUnlitMaterial3D, InstancedMesh3D, type Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';
import { sevenStroke, type Seven } from './arts.ts';
import type { Point, Run } from './state.ts';
import { brushBudget, nibPressure } from './brushRules.ts';
import { arenaQualityTier } from './arenaQuality.ts';
type Vertex = [
  number,
  number,
  number
];
const pigment = { ink: [.011, .029, .030], jade: [.002, .57, .51], aqua: [.006, 1.38, 1.13], silk: [.085, 2.2, 1.71] };
// Cross sections run from a dry, broken outer edge through the wet centre to a
// dark backing. All colours are linear and share one vertex-coloured material.
function brushGeometry(simple = false) {
  const positions: number[] = [], colors: number[] = [];
  function tri(a: Vertex, b: Vertex, c: Vertex, tone: number[]) {
    positions.push(...a, ...b, ...c);
    colors.push(...tone, ...tone, ...tone);
  }
  function ribbon(steps: number, point: (t: number, side: number) => Vertex, tone: number[]) {
    if (simple) {
      if (tone === pigment.silk || tone === pigment.ink) return;
      steps = Math.max(1, Math.ceil(steps / 2));
    }
    let a = point(0, -1), b = point(0, 1);
    for (let i = 1; i <= steps; i++) {
      const nextA = point(i / steps, -1), nextB = point(i / steps, 1);
      tri(a, b, nextA, tone);
      tri(b, nextB, nextA, tone);
      a = nextA;
      b = nextB;
    }
  }
  return { tri, ribbon, geometry: () => createGeometry3D({ positions, colors }) };
}
function sevenInk() {
  const s = brushGeometry();
  // One continuous wet body, a loaded heel and a single irregular dry edge. Both
  // segments meet at their tips and stay on the same world path as the live nib.
  const stroke = (u:number,side:number,offset:number,half:number,y:number): Vertex => {
    const pressure=Math.sin(Math.PI * u ** .66) ** .62;
    const heel=.17 * Math.exp(-((u-.11)**2)/.005);
    const bend=.075 * Math.sin(u * 4.3) * pressure;
    return [bend + (offset + side * half) * (pressure + heel),y,u];
  };
  s.ribbon(40,(t,e)=>stroke(t,e,0,.52,.003),pigment.ink);
  s.ribbon(40,(t,e)=>stroke(t,e,.012,.41,.010),pigment.jade);
  s.ribbon(40,(t,e)=>stroke(t,e,.07,.29,.017),pigment.aqua);
  s.ribbon(35,(t,e)=>stroke(.035+.88*t,e,.16,.079*nibPressure(t),.024),pigment.silk);
  return s.geometry();
}
/** Split vane and a paper-white shaft. Seven copies arc off the contact,
 * each keeping its own bend as the leading stroke dries. */
function counterFeather() {
  const s = brushGeometry();
  function vane(t: number, side: number, offset: number, width: number): Vertex {
    const bend = t * t;
    return [.19 * bend + (offset + side * width) * nibPressure(t), .16 * t + .27 * bend, t];
  }
  s.ribbon(10, (t, side) => vane(t, side, 0, .145), pigment.ink);
  s.ribbon(10, (t, side) => vane(t, side, .043, .071), pigment.jade);
  for (let i = 0; i < 4; i++) {
    const u = .08 + .156 * i;
    s.tri(vane(u, 0, 0, 0), vane(u + .21, 0, -.19, 0), vane(u + .13, 0, 0, 0), pigment.ink);
  }
  s.ribbon(10, (t, side) => vane(t, side, .003, .022), pigment.silk);
  return s.geometry();
}
function sweepInk(arc: number, returning: boolean, simple: boolean) {
  const s = brushGeometry(simple);
  const brush = (t:number,side:number,offset:number,half:number,y:number): Vertex => {
    const a=(t-.5)*arc*Math.PI/180, p=nibPressure(t);
    const r=.78+.17*Math.sin(Math.PI*t)+(offset+side*half)*p;
    return [Math.sin(a)*r,y+.46*(t-.5)+.07*Math.sin(t*8),Math.cos(a)*r];
  };
  const width = returning ? .17 : .14;
  s.ribbon(45,(t,e)=>brush(t,e,0,width,.002),pigment.jade);
  s.ribbon(45,(t,e)=>brush(t,e,.015,width*.69,.020),pigment.aqua);
  s.ribbon(34,(t,e)=>brush(.09+.83*t,e,.050,.020*nibPressure(t),.031),pigment.silk);
  s.ribbon(30,(t,e)=>brush(.12+.76*t,e,-width*1.24,.019*nibPressure(t),.008),pigment.ink);
  return s.geometry();
}
function tideEyeInk() {
  const s = brushGeometry();
  for (let i = 0; i < 9; i++) {
    s.ribbon(32, (t, side) => {
      const a = i * Math.PI * 2 / 9 + 2.2 * t + .30 * Math.sin(t * Math.PI);
      const r = .13 + .85 * t ** 1.35 + side * .042 * Math.sin(Math.PI * t) ** .6;
      return [r * Math.sin(a), .035 + .28 * (1 - t) ** 2, r * Math.cos(a)];
    }, [pigment.ink, pigment.aqua, pigment.jade][i % 3]);
  }
  return s.geometry();
}
function piercingNib() {
  const s = brushGeometry();
  for (const side of [-1, 1]) {
    s.tri([0,.05,.68], [side * .14,.02,-.50], [0,.075,-.79], side < 0 ? pigment.silk : pigment.aqua);
    for (let i = 0; i < 3; i++)
      s.tri([side * .024,.035,-.04 - i * .18], [side * (.15 - .023 * i),.064,-.44 - i * .18],
        [side * .039,.04,-.35 - i * .18], i === 1 ? pigment.aqua : pigment.ink);
  }
  return s.geometry();
}
function cloudBloomInk() {
  const s = brushGeometry();
  for (let i = 0; i < 11; i++) {
    const angle = i * 2 * Math.PI / 11;
    const reach = .67 + .31 * Math.sin(i * 5.57) ** 2;
    const joints = [[.015,0], [.34,.075], [.42,-.105], [.70,.14], [reach,0]];
    for (let j = 1; j < joints.length; j++) {
      const [r, a] = joints[j - 1], [next, b] = joints[j];
      s.ribbon(1, (t, side) => {
        const d = r + (next - r) * t, bend = a + (b - a) * t + side * .019 * (1.03 - d);
        return [Math.sin(angle) * d + Math.cos(angle) * bend, .18 * (1 - d), Math.cos(angle) * d - Math.sin(angle) * bend];
      }, i % 3 ? pigment.aqua : pigment.silk);
    }
  }
  return s.geometry();
}
function vortexInk() {
  const s = brushGeometry();
  for (let arm = 0; arm < 3; arm++) {
    const spiral = (t: number, side: number, edge: number, half: number): Vertex => {
      const angle = arm * 2 * Math.PI / 3 + t * 4.5;
      const radius = .09 + .83 * t + edge + side * half * Math.sin(Math.PI * t) ** .55;
      return [Math.sin(angle) * radius, .066 * (1 - t) + edge * .22, Math.cos(angle) * radius];
    };
    s.ribbon(35, (t, side) => spiral(t, side, 0, .095), pigment.jade);
    s.ribbon(35, (t, side) => spiral(t, side, .022, .057), pigment.aqua);
    s.ribbon(18, (t, side) => spiral(.52 + t * .35, side, .048, .018), pigment.silk);
  }
  return s.geometry();
}
function gustInk(arc: number, simple: boolean) {
  const s = brushGeometry(simple);
  for (let side of [-1, 1])
    for (let layer = 0; layer < 3; layer++) {
      const sweep = (t: number, edge: number, offset: number, half: number): Vertex => {
        const a = side * (.016 + t * (1 - layer * .082)) * arc * Math.PI / 360;
        const r = .99 - layer * .13 - t * t * .24 + offset + edge * half * nibPressure(t);
        return [Math.sin(a) * r, .16 + .75 * t * t + layer * .097 + offset * .25, Math.cos(a) * r];
      };
      s.ribbon(23, (t, e) => sweep(t, e, 0, .052), pigment.jade);
      s.ribbon(23, (t, e) => sweep(t, e, .014, .031), layer % 2 ? pigment.aqua : pigment.silk);
    }
  return s.geometry();
}
function dartNib() {
  const s = brushGeometry();
  const point: Vertex = [0, 0, .54], tail: Vertex = [0, 0, -.66], spine: Vertex = [0, .075, .02];
  for (const side of [-1, 1]) {
    const cheek: Vertex = [side * .20, .005, -.06], barb: Vertex = [side * .29, .045, -.48];
    s.tri(cheek, point, spine, side > 0 ? pigment.aqua : pigment.silk);
    s.tri(cheek, spine, tail, pigment.ink);
    s.tri(cheek, barb, tail, pigment.jade);
  }
  return s.geometry();
}
function lightningInk() {
  const s = brushGeometry();
  // Local Z runs from caster to target. Each branch shares its joint with the
  // main vein, so scaling a short hop leaves a single connected silhouette.
  type Joint = [number, number, number];
  function vein(joints: Joint[], halfWidth: number, lift: number, tone: number[]) {
    for (let i = 1; i < joints.length; i++) {
      const a = joints[i - 1], b = joints[i];
      const point = (j: Joint, side: number): Vertex => [j[0] + j[2] * halfWidth * side, lift, j[1]];
      s.tri(point(a, -1), point(a, 1), point(b, -1), tone);
      s.tri(point(a, 1), point(b, 1), point(b, -1), tone);
    }
  }
  const spine: Joint[] = [[0, 0, .2], [.14, .18, 1], [-.23, .35, .82], [.16, .33, .94],
    [-.09, .61, .83], [.22, .74, .66], [0, 1, .1]];
  vein(spine, .19, 0, pigment.jade);
  vein(spine, .125, .003, pigment.aqua);
  vein(spine, .045, .007, pigment.silk);
  vein([spine[2], [-.52, .46, .8], [-.43, .47, .67], [-.72, .57, 0]], .046, .009, pigment.aqua);
  vein([spine[5], [.45, .73, .7], [.43, .77, .5], [.61, .8, 0]], .031, .009, pigment.silk);
  return s.geometry();
}
export function weaponView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, r: Run) {
  const scope = w.scenes.scope;
  const mat = scope.use(createUnlitMaterial3D({ vertexColors: true, side: 'double', alphaMode: 'blend',
    depthWrite: false, fog: false }));
  function batch(source: ReturnType<typeof createGeometry3D>, name: string) {
    const geometry = scope.use(source), pages: InstancedMesh3D[] = [];
    const quat = [0, 0, 0, 1], xyz = [0, 0, 0], size = [1, 1, 1];
    let used = 0;
    return {
      add(x: number, y: number, z: number, angle: number, width: number, length: number, alpha = 1) {
        const local = used % 32, page = Math.floor(used++ / 32);
        if (!pages[page]) {
          const mesh = new InstancedMesh3D(geometry, mat, 32, 4);
          mesh.name = name;
          mesh.pickable = mesh.castShadow = mesh.receiveShadow = mesh.frustumCulled = false;
          pages.push(g.scene.addChild(mesh));
        }
        xyz[0] = x;
        xyz[1] = y;
        xyz[2] = z;
        quat[1] = Math.sin(angle * .5);
        quat[3] = Math.cos(angle * .5);
        size[0] = width;
        size[2] = length;
        pages[page].setTransformAt(local, xyz, quat, size);
        pages[page].setColorAt(local, 1, 1, 1, alpha);
      },
      flush() {
        for (let i = 0; i < pages.length; i++) {
          pages[i].count = Math.max(0, Math.min(32, used - i * 32));
          pages[i].visible = pages[i].count > 0;
        }
        used = 0;
      }
    };
  }
  const line = batch(sevenInk(), '七斩 · 落墨');
  const quills = batch(counterFeather(), '回翎斩 · 飞白');
  let counter: CombatEvent | undefined, counterAt = 0, chimed = false;
  const fans = new Map<string,ReturnType<typeof batch>>();
  function fanMesh(kind:'wind'|'brush'|'return', arc:number) {
    const simple = arenaQualityTier(g,c).id === 'low';
    const key = kind + '/' + arc + '/' + simple;
    let mesh = fans.get(key);
    if (!mesh) {
      mesh = kind === 'wind' ? batch(gustInk(arc,simple),'鹤翼风压 · 扇形锋面') :
        batch(sweepInk(arc,kind === 'return',simple),kind === 'return' ? '双岸开锋 · 往返' : '笔锋横扫 · 丝锋');
      fans.set(key,mesh);
    }
    return mesh;
  }
  const whirl = batch(vortexInk(), '墨旋涡 · 三股旋墨');
  const darts = batch(dartNib(), '追踪羽镖 · 实体');
  const bolts = batch(lightningInk(), '青雷连锁 · 分枝雷纹');
  const needles = batch(piercingNib(), '雁字回针 · 针翎');
  const eye = batch(tideEyeInk(), '潮眼留书 · 向心墨线');
  const bloom = batch(cloudBloomInk(), '一脉穿云 · 末跳裂纹');
  const sweeps: { e: CombatEvent; born: number; height: number }[] = [];
  const impacts: { e: CombatEvent; born: number; sounded: boolean }[] = [];
  const thread = brushGeometry();
  for (let i = 0; i < 3; i++) {
    const edge = [-.22, 0, .19][i], half = [.19, .13, .06][i];
    thread.ribbon(8, (t, side) => [(edge + side * half + .21 * Math.sin(t * 4)) * nibPressure(t),
      .003 * i, t], [pigment.jade, pigment.aqua, pigment.silk][i]);
  }
  const trails = batch(thread.geometry(), '羽镖 · 追索轨迹');
  const winds: {
    e: CombatEvent;
    born: number;
  }[] = [];
  const discharges: { e: CombatEvent; start: number; sounded: boolean }[] = [];
  const pulses = new Map<number, {
    e: CombatEvent;
    born: number;
  }>();
  const writing = new Map<number, {
    path: Seven['points'];
    width: number;
    last: number;
  }>();
  const dartTrails = new Map<number, {
    points: Point[];
    angle: number;
    last: number;
    pierced: boolean;
  }>();
  const soundReady = new Map<string, number>();
  let clock = 0;
  const limits = () => brushBudget(arenaQualityTier(g,c).id, Boolean(w.settings.values.calm || g.reducedMotion));
  let cap = limits();
  function sound(key: string, volume: number, gate: number) {
    if (clock < (soundReady.get(key) ?? -1))
      return;
    g.sfx.play(key, { volume });
    soundReady.set(key, clock + gate);
  }
  function stroke(a: Point, b: Point, width: number, y: number, alpha: number, brush = line) {
    const dx = b.x - a.x, dz = b.z - a.z;
    if (Math.abs(dx) + Math.abs(dz) > .001)
      brush.add(a.x, y, a.z, Math.atan2(dx, dz), width, Math.hypot(dx, dz), alpha);
  }
  function sample() {
    // Sampling intermediate positions captures curved homing trajectories even when
    // the showcase resolves several ticks between two presentation frames.
    for (let i = Math.max(0, r.darts.length - cap.darts); i < r.darts.length; i++) {
      const d = r.darts[i];
      let track = dartTrails.get(d.id);
      if (!track) {
        while (dartTrails.size >= cap.darts) dartTrails.delete(dartTrails.keys().next().value!);
        track = { points: [], angle: d.angle, last: clock, pierced: !!d.evolution };
        dartTrails.set(d.id, track);
      }
      const prev = track.points[track.points.length - 1];
      if (!prev || (prev.x - d.x) ** 2 + (prev.z - d.z) ** 2 > .038) {
        if (prev && (prev.x - d.x) ** 2 + (prev.z - d.z) ** 2 > 1.9 ** 2) track.points.length = 0;
        track.points.push({ x: d.x, z: d.z });
        while (track.points.length > 5 || (track.points[0].x - d.x) ** 2 + (track.points[0].z - d.z) ** 2 > 2.8 ** 2)
          track.points.shift();
      }
      track.last = clock;
      track.angle = d.angle;
    }
  }
  function event(e: CombatEvent) {
    switch (e.kind) {
      case 'riposte':
        counter = e;
        counterAt = clock;
        chimed = false;
        g.sfx.play('returnBrush', { volume: .87, pitch: .82, pan: Math.sin(e.angle) * .5 });
        break;
      case 'slash':
      case 'returnSlash':
        while (sweeps.length >= cap.sweeps) sweeps.shift();
        sweeps.push({ e, born: clock, height: .92 + r.altitude });
        sound(e.kind === 'returnSlash' ? 'returnBrush' : 'brush', .63, .065);
        break;
      case 'chainSplash':
      case 'dartPierce':
        while (impacts.length >= cap.impacts) impacts.shift();
        impacts.push({ e, born: clock + (e.kind === 'chainSplash' ? (e.hop ?? 0) * .058 : 0), sounded: false });
        break;
      case 'chain':
        while (discharges.length >= cap.links) discharges.shift();
        discharges.push({ e, start: clock + e.hop! * .058, sounded: false });
        break;
      case 'dart':
        sound('dartCast', .46, .18);
        break;
      case 'gust':
        while (winds.length >= cap.gusts)
          winds.shift();
        winds.push({ e, born: clock });
        sound('gustCast', .64, .27);
        break;
      case 'vortex':
      case 'vortexPulse':
        pulses.set(e.id, { e, born: clock });
        while (pulses.size > cap.vortices) pulses.delete(pulses.keys().next().value!);
        if (e.kind === 'vortex')
          sound(e.evolution ? 'tideDraw' : 'vortexCast', .53, .31);
        break;
      case 'seven':
        if (e.path) {
          writing.clear();
          writing.set(e.id, { path: e.path, width: e.width!, last: clock });
        }
        sound('sevenCast', .88, .48);
        break;
      case 'sevenStroke':
        g.burst(e.x, .30, e.z, { color: e.amount ? 0x65dcd1 : 0x173537,
          count: w.settings.values.calm || g.reducedMotion ? 2 : 7, speed: 2.4, gravity: 6, life: .38, size: .078 });
        break;
    }
  }
  function drawCounter(e: CombatEvent, calm: boolean) {
    const age = clock - counterAt, tip = e.to!;
    // The low rush thud and tearing brush share contact. The high note
    // answers as the second wing opens, without a timer surviving pause.
    if (!chimed && age >= .11) {
      chimed = true;
      g.sfx.play('ringAwake', { volume: .59, pitch: 1.25 });
    }
    if (age >= .42) { counter = undefined; return; }
    const fade = Math.min(1, (.42 - age) / .23);
    stroke(e, tip, calm ? .46 : .86 * fade, .89, (calm ? .58 : .96) * fade);
    // A single instanced page carries the whole fan, including on mobile.
    const count = calm ? 0 : 7;
    for (let i = 0; i < count; i++) {
      const side = 2 * i / (count - 1) - 1;
      const t = Math.max(0, age - .042 * Math.abs(side)) / .42;
      const lift = 1 - (1 - t) ** 3;
      const angle = e.angle + side * (.78 + .64 * lift);
      const size = (1.82 - .64 * Math.abs(side) - .24 * (i % 2)) * (.68 + .32 * lift);
      const d = .02 + lift * (.78 + (i % 2) * .32);
      quills.add(tip.x + Math.sin(angle) * d, .72 + 3.5 * t * (1 - t), tip.z + Math.cos(angle) * d,
        angle + side * t * .42, size * fade, size, fade);
    }
  }
  function draw(dt: number) {
    clock += dt;
    cap = limits();
    if (sweeps.length > cap.sweeps) sweeps.splice(0, sweeps.length - cap.sweeps);
    if (winds.length > cap.gusts) winds.splice(0, winds.length - cap.gusts);
    if (impacts.length > cap.impacts) impacts.splice(0, impacts.length - cap.impacts);
    if (discharges.length > cap.links) discharges.splice(0, discharges.length - cap.links);
    while (dartTrails.size > cap.darts) dartTrails.delete(dartTrails.keys().next().value!);
    while (pulses.size > cap.vortices) pulses.delete(pulses.keys().next().value!);
    const calm = w.settings.values.calm || g.reducedMotion;
    if (counter) drawCounter(counter, calm);
    const sweepLife = Math.max(.10, w.tune<number>('brushTrailSeconds'));
    for (let i = sweeps.length - 1; i >= 0; i--) {
      const {e, born, height} = sweeps[i], t = (clock - born) / sweepLife;
      if (t >= 1) { sweeps.splice(i, 1); continue; }
      const back = e.kind === 'returnSlash', turn = Math.min(1, t * 3);
      const radius = (e.radius ?? c.blade.range) * (.88 + .12 * turn);
      fanMesh(e.evolution ? 'return' : 'brush', e.arc!).add(e.x, height + (back ? .18 : 0), e.z,
        e.angle + (1 - turn) * (back ? .50 : -.50), back ? -radius : radius, radius, (1 - t * t) * (calm ? .76 : .98));
    }
    for (let i = impacts.length - 1; i >= 0; i--) {
      const impact = impacts[i], e = impact.e, age = clock - impact.born;
      if (age < 0) continue;
      const chain = e.kind === 'chainSplash', t = age / (chain ? .36 : .23);
      if (!impact.sounded) {
        impact.sounded = true;
        sound(chain ? 'cloudThunder' : 'pierceWhistle', chain ? .68 : .53, .12);
        if (!calm) g.burst(e.x, chain ? .36 : .83, e.z, { color: 0x65dcd1, count: chain ? 9 : 4,
          speed: chain ? 3.9 : 2.2, size: .055, life: .21, gravity: 5 });
      }
      if (t >= 1) { impacts.splice(i, 1); continue; }
      if (chain) {
        const radius = e.radius! * (.27 + .73 * (1 - (1 - t) ** 3));
        bloom.add(e.x, .10, e.z, e.angle, radius, radius, (1 - t * t) * (calm ? .60 : .96));
      } else {
        // Two torn feather barbs open behind the impact while the live needle flies on.
        for (const side of [-1, 1]) {
          const a = e.angle + Math.PI + side * (.43 + t * .26), length = .46 + .49 * t;
          needles.add(e.x + Math.sin(a) * length, .83, e.z + Math.cos(a) * length, a, .78, .52, 1 - t);
        }
      }
    }
    for (let i = 0; i < discharges.length;) {
      const link = discharges[i], age = clock - link.start;
      if (age < 0) { i++; continue; }
      const e = link.e, tip = e.to!, hop = e.hop!;
      if (!link.sounded) {
        link.sounded = true;
        g.sfx.play('chainStrike', { volume: .53 - .045 * hop, pitch: 1 + .16 * hop });
        if (!calm) g.burst(tip.x, .85, tip.z, { color: 0x65dcd1, count: 4, speed: 2.3, gravity: 6, life: .19, size: .057 });
      }
      if (age >= .24) { discharges.splice(i, 1); continue; }
      const reach = Math.hypot(tip.x - e.x, tip.z - e.z);
      const width = Math.min(1.1, reach * .26) * (e.id % 2 ? 1 : -1);
      bolts.add(e.x, .85, e.z, e.angle, width * (calm ? .72 : 1), reach,
        (calm ? .6 : .95) * (1 - age / .24));
      i++;
    }
    for (const [id, t] of dartTrails) {
      const age = clock - t.last;
      if (age > .14) {
        dartTrails.delete(id);
        continue;
      }
      const points = t.points, p = points[points.length - 1], alpha = Math.max(0, 1 - age / .14);
      if (!p)
        continue;
      for (let i = 1; i < points.length; i++)
        stroke(points[i - 1], points[i], .086 + (t.pierced ? .29 : .23) * i / points.length, .83, alpha * i / points.length, trails);
      (t.pierced ? needles : darts).add(p.x, .84, p.z, t.angle, 1.22, 1.05, alpha);
    }
    for (let i = winds.length - 1; i >= 0; i--) {
      const { e, born } = winds[i], t = (clock - born) / .43;
      if (t >= 1) {
        winds.splice(i, 1);
        continue;
      }
      const scale = e.radius! * (.24 + .76 * (1 - (1 - t) ** 2));
      fanMesh('wind', e.arc!).add(e.x, .21 + .16 * t, e.z, e.angle, scale, scale, 1 - t * t);
    }
    for (let i = Math.max(0, r.vortices.length - cap.vortices); i < r.vortices.length; i++) {
      const vortex = r.vortices[i];
      const fade = Math.min(1, (vortex.until - r.tick + 1) / (.28 * c.rules.ticksPerSecond));
      if (vortex.evolution) {
        eye.add(vortex.x, .10, vortex.z, -clock * 1.45 + vortex.id, vortex.radius, vortex.radius, .83 * fade);
        const core = vortex.radius * .45;
        whirl.add(vortex.x, .19, vortex.z, clock * 2.6, core, core, .68 * fade);
      } else whirl.add(vortex.x, .105, vortex.z, clock * 2.8 + vortex.id, vortex.radius, vortex.radius, .88 * fade);
    }
    for (const [id, pulse] of pulses) {
      const t = (clock - pulse.born) / .36, e = pulse.e;
      if (t >= 1) {
        pulses.delete(id);
        continue;
      }
      const radius = e.radius! * (e.evolution ? 1 - .82 * t : .30 + .70 * t);
      (e.evolution ? eye : whirl).add(e.x, .17, e.z, -clock * 1.9 + id, radius, radius, (1 - t) * .72);
    }
    const s = r.sevens.at(-1);
    if (s) {
      writing.clear();
      writing.set(s.id, { path: s.points, width: s.width, last: clock });
      const nib = sevenStroke(s, r.tick);
      if (nib.segment === 1)
        stroke(s.points[0], s.points[1], s.width, .155, 1);
      stroke(nib.a, nib.b, s.width, .174, 1);
    }
    for (const [id, note] of writing) {
      if (r.sevens.some(s => s.id === id))
        continue;
      const t = (clock - note.last) / .65;
      if (t >= 1) {
        writing.delete(id);
        continue;
      }
      const [a, b, end] = note.path;
      stroke(a, b, note.width, .155, 1 - t * t);
      stroke(b, end, note.width, .174, 1 - t * t);
    }
    for (const b of [line, quills, whirl, darts, trails, bolts, needles, eye, bloom, ...fans.values()])
      b.flush();
  }
  return { sample, event, draw };
}
