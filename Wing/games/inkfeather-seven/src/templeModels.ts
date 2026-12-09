import { defineModel, type ModelBuilder, type Vec3 } from './kit/model3d.ts';

// The temple has one ink wash under its eaves, an ash-grey sunward face and
// coarse white snow on the ridge. Wooden shafts and hanging bronze stay dark.
const ink = 0x232529, wood = 0x413b39, slate = 0x626366, ash = 0x999895;
const chalk = 0xd9d7cf, snow = 0xf1f0e9;

function pillars(m: ModelBuilder, x: number, z: number, height: number, width: number) {
  const base = m.articulated('temple-feet', [0, 0, 0], () => {
    const foot = m.box(width * 1.65, .25, width * 1.65, slate).ground().move(x, 0, z).name('方础');
    return m.prism(width * .70, .19, ash, 8).on(foot).name('覆盆础');
  });
  const shaft = m.taper(width * .47, width * .39, height - .76, wood, 8).on(base).name('老木立柱');
  const cap = m.box(width * 1.48, .19, width * 1.48, ink).on(shaft).name('柱头');
  m.box(width * 2.18, .17, width * 1.75, slate).on(cap).name('承檐斗栱');
}

/** Pitched tile runs fall into a shallow concave sweep; the four tips lift
 * past the ridge ends. The snow breaks short of the dark scalloped drip edge. */
function roof(m: ModelBuilder, width: number, depth: number, base: number, rise: number, courses = 6) {
  for (const side of [-1, 1]) {
    const point = (u: number, t: number): Vec3 => [
      u * width * (.61 + .39 * t),
      base + rise * (1 - t) ** 1.65 + .35 * (Math.abs(u) ** 4) * (.30 + .70 * t),
      side * t * depth
    ];
    for (let i = 0; i < courses; i++) {
      const a = -1 + 2 * i / courses, b = a + 2 / courses;
      for (const [near, far] of [[0, .51], [.51, 1]]) {
        const corners = [point(a, near), point(b, near), point(b, far), point(a, far)];
        m.hull([...corners, ...corners.map(([x, y, z]): Vec3 => [x, y - .135, z])],
          near ? ink : slate).name('反宇弧瓦');
        const end = far === 1 ? .65 + .20 * Math.sin((i + 1) * 3.7 + side) : far;
        const snowCorners = [point(a + .007, near), point(b - .008, near), point(b - .014, end), point(a + .012, end - .015)];
        m.hull([...snowCorners.map(([x, y, z]): Vec3 => [x, y + .035, z]),
        ...snowCorners.map(([x, y, z]): Vec3 => [x, y - .031, z])], i % 3 === 1 ? 0xb7b5af : snow).name('雪压瓦垄');
      }
      const lip = point(a, 1), mid = point(a, .51), top = point(a, 0);
      m.limb(lip, mid, .052, slate, { end: .047, sides: 5 }).name('瓦当起脊');
      m.limb(mid, top, .050, ash, { end: .044, sides: 5 }).name('筒瓦脊线');
    }
    // Sloping gables close each short side of the hipped roof.
    const sideX = side * width;
    for (const sign of [-1, 1]) {
      const tip = point(side, 0), outer = point(side, 1);
      const p: Vec3 = [sideX, base + .04, 0], q: Vec3 = [outer[0], outer[1], sign * depth];
      m.hull([tip, p, q, [tip[0], tip[1] - .16, 0], [p[0], p[1] - .16, 0], [q[0], q[1] - .16, q[2]]], slate).name('垂脊山面');
    }
  }
  const spine = m.box(width * 1.25, .18, .22, chalk).at(0, base + rise + .10, 0).name('正脊');
  for (const s of [-1, 1]) {
    const heel: Vec3 = [s * width * .58, spine.middle[1] - .01, 0];
    const turn: Vec3 = [s * width * .67, spine.middle[1] + .18, 0];
    m.limb(heel, turn, .13, ink, { end: .095, sides: 5 }).name('鸱尾');
    m.limb(turn, [s * width * .68, turn[1] + .23, -.08], .096, ash, { end: .02, sides: 5 }).name('吻脊翘梢');
  }
}

export const gateStone = defineModel('gate-stone', m => {
  for (const x of [-3.65, 3.65]) {
    const foundation = m.articulated('temple-feet', [0, 0, 0], () =>
      m.box(1.58, .32, 1.64, slate).ground().move(x, 0, 0).name('山门柱础'));
    const jamb = m.box(1.32, 2.85, 1.22, chalk).on(foundation).name('厚石门垛');
    const cap = m.box(1.58, .22, 1.47, ash).on(jamb).name('压垛石');
    m.box(1.74, .22, 1.62, ink).on(cap).name('山门斗口');
    for (const h of [.68, 1.34, 2.02, 2.70])
      m.box(1.34, .041, 1.24, ash).at(x, h, 0).name('石料分缝');
    // A weathered bevel surrounds the prominent uninscribed tablet. A seam of
    // sediment catches in the bottom of the relief on the approach side.
    m.box(.77, 1.81, .082, ash).at(x, 1.78, .619).name('门垛石刻边框');
    m.box(.59, 1.57, .057, chalk).at(x, 1.78, .665).name('风化素碑');
    m.box(.76, .087, .22, slate).at(x, .85, .63).name('碑趺墨线');
    for (const sign of [-1, 1])
      m.limb([x, 3.17, sign * .40], [x - Math.sign(x) * .96, 3.62, sign * .40], .13, wood, { end: .10, sides: 5 }).name('门楣斜撑');
  }
  m.box(8.35, .38, .91, wood).at(0, 3.67, 0).name('门楣主梁');
  m.box(7.9, .21, 1.26, slate).at(0, 3.95, 0).name('承檐横枋');
  for (const x of [-3.4, 0, 3.4])
    m.box(.34, .37, 2.48, wood).at(x, 4.17, 0).name('承瓦横担');
  m.box(1.83, .55, .15, ink).at(0, 3.69, .50).name('无字墨额');
  roof(m, 4.75, 1.65, 4.06, .88, 8);
}, { shade: .19 });

export const gallery = defineModel('walk-gallery', m => {
  for (const z of [-1.72, 1.72]) for (const x of [-2.58, 2.58]) pillars(m, x, z, 2.62, .35);
  for (const z of [-1.72, 1.72]) {
    m.box(5.92, .28, .36, wood).at(0, 2.74, z).name('廊下纵梁');
    for (const x of [-2.58, 2.58]) for (const side of [-1, 1])
      m.limb([x, 2.03, z], [x + side * .55, 2.68, z], .086, wood, { end: .10, sides: 4 }).name('廊下雀替');
  }
  for (const x of [-2.58, 2.58]) m.box(.38, .21, 3.86, ink).at(x, 2.71, 0).name('横柁');
  roof(m, 3.24, 2.13, 2.88, .61);
}, { shade: .16 });

export const bellPavilion = defineModel('bell-pavilion', m => {
  for (const x of [-2.06, 2.06]) for (const z of [-1.78, 1.78]) pillars(m, x, z, 3.12, .52);
  for (const z of [-1.78, 1.78]) m.box(4.95, .34, .56, wood).at(0, 3.18, z).name('钟亭额枋');
  for (const x of [-2.06, 2.06]) m.box(.55, .31, 4.18, ink).at(x, 3.18, 0).name('钟亭侧枋');
  const beam = m.box(4.67, .37, .35, slate).at(0, 3.17, 0).name('悬钟横梁');
  const chain = m.prism(.10, .43, ink, 8).under(beam).name('悬钟铁索');
  const bell = m.lathe([[.96, 0], [1.04, .14], [.90, .30], [.73, 1.25], [.58, 1.50], [.26, 1.61]], 0x54534c, 12)
    .under(chain).material('metal').name('灰铜梵钟');
  m.prism(1.079, .084, 0x918b77, 12).under(bell).sink(.036).material('metal').name('钟唇弦纹');
  roof(m, 2.98, 2.57, 3.36, .76);
  m.box(2.31, .37, 1.50, chalk).at(0, 4.16, 0).name('重檐腰身');
  roof(m, 1.96, 1.50, 4.29, .76, 4);
}, { shade: .20 });

export const brokenSteps = defineModel('stair-broken', m => {
  for (let i = 0; i < 6; i++) {
    const z = 1.58 - i * .62, h = .14 + i * .12;
    const right = i === 1 ? .74 : i === 2 ? 1.14 : i === 3 ? 1.57 : 2.26;
    const left = -2.27 + .075 * Math.sin(i * 1.9);
    const corners: Vec3[] = [[left + .06, h, z - .35], [right, h, z - .35], [right - .16, h, z + .33], [left, h, z + .33]];
    m.hull([...corners, ...corners.map(([x, , d]): Vec3 => [x, 0, d])], i % 2 ? slate : ash).name('缺角踏步');
    const seam = left + .22 + .17 * Math.sin(i);
    m.hull([[seam, h - .012, z - .29], [right - .35, h - .011, z - .29], [right - .48, h + .025, z + .14],
    [seam + .23, h + .045, z + .22], [seam - .06, h + .022, z + .06]], chalk).name('踏步残雪');
  }
}, { shade: .16 });

export const templeBase = defineModel('land-temple', m => {
  const foot = m.box(4.8, .23, 1.58, slate).ground().name('台基勒脚');
  const plinth = m.box(4.56, 1.04, 1.30, ash).on(foot).name('风化束腰');
  for (const s of [-1, 1]) {
    for (const x of [-1.47, 0, 1.47]) m.box(1.38, .58, .052, 0x797977)
      .at(x, plinth.middle[1], s * .65).name('砌石方心');
    m.box(4.64, .11, 1.41, slate).at(0, plinth.middle[1] + s * .45, 0).name('台基线脚');
  }
  const cap = m.box(4.94, .21, 1.65, chalk).on(plinth).name('压顶条石');
  m.rock(4.89, .12, 1.58, snow, { seed: 67, corners: 12 }).on(cap).sink(.062).name('残雪封边');
}, { shade: .22 });
