// Matched to assets/style.jpg: an ivory S neck over fitted black flight feathers,
// five thin empty rings, a needle-fine sword. Rock faces are dry greys under paper light.
import { defineModel, type ModelBuilder, type Vec3 } from './kit/model3d.ts';
import { moyuPlumage } from './moyu.ts';
export { antModel, abyssModel } from './ink-beasts.ts';

const plume = { black: 0x171a1d, ink: 0x302f32, slate: 0x545457, grey: 0x838180,
  silk: 0xc5c1b8, paper: 0xd7d2c6, silver: 0xa8a59e, aqua: 0x65dcd1 };
function taperedStroke(m: ModelBuilder, from: Vec3, to: Vec3, radius: number, end: number, color: number, name: string) {
  return m.limb(from, to, radius, color, { end, sides: 6 }).name(name);
}
/** A narrow folded polygon, with a raised midrib and a fine point in any direction. */
function vane(m: ModelBuilder, root: Vec3, tip: Vec3, spread: number, lift: number, color: number, name: string) {
  const dx = tip[0] - root[0], dz = tip[2] - root[2];
  const horizontal = Math.hypot(dx, dz) || 1;
  const wx = -dz / horizontal * spread, wz = dx / horizontal * spread;
  const x = root[0] + dx * 0.42, z = root[2] + dz * 0.42;
  const y = root[1] * 0.58 + tip[1] * 0.42;
  return m.hull([root, [x - wx, y, z - wz], [x, y + lift, z],
    [x + wx, y, z + wz], [x, y - lift * 0.35, z], tip], color).name(name);
}
// A tapered ink contour follows the nape even where the sky behind the egret is paper white.
function neckContour(m: ModelBuilder, centers: Vec3[], radii: number[]) {
  const point = (i: number): Vec3 => [centers[i][0]+radii[i] * .34, centers[i][1], centers[i][2] - radii[i] * .84];
  for (let i = 2; i < centers.length; i++)
    taperedStroke(m, point(i - 1), point(i), radii[i - 1] * .29, radii[i] * .29, plume.slate, '后颈墨线');
}
export const heroModel = moyuPlumage(false);
export const snowHeroModel = moyuPlumage(true);
/** A light grey-capped egret with a short mantle and a long, forked brush tail.
 * Both actors share the shoulder pivot and the five ring positions authored in wingNodes. */
export const jilingModel = defineModel('hero-jiling', m => {
  const { black, ink, slate, grey, silver, silk, paper } = plume;
  for (const side of [-1, 1]) {
    const knee: Vec3 = [side * .20, .53, .09 * side];
    const ankle: Vec3 = [side * .28, .10, .18 * side - .09];
    taperedStroke(m, [side * .12, .88, -.07], knee, .114, .063, ink, '短披下的腿');
    taperedStroke(m, knee, ankle, .061, .037, slate, '细跗');
    for (const digit of [-1, 0, 1]) {
      taperedStroke(m, ankle, [ankle[0] + .13 * digit, .018, ankle[2] + .28 - .05 * Math.abs(digit)], .036, .006, black, '细趾');
    }
  }
  const body = m.ball(.335, ink).scale(.84, 1.30, 1.19).at(0, 1.04, -.025).name('修长墨身');
  m.ball(.265, silk).scale(.86, 1.25, .83).beside(body, 'front', {y: .035}).sink(.27).name('霜白前襟');
  const neck: Vec3[] = [[0, 1.27, .15], [0, 1.42, .30], [0, 1.58, .23],
    [0, 1.68, .08], [0, 1.83, .09], [0, 1.94, .26]];
  const widths = [.149, .128, .106, .090, .086, .106];
  for (let i = 1; i < neck.length; i++) {
    taperedStroke(m, neck[i-1], neck[i], widths[i-1], widths[i], paper, '霜颈');
    if (i + 1 < neck.length) m.ball(widths[i], paper, 0).at(...neck[i]).name('颈弯');
  }
  neckContour(m, neck, widths);
  const head = m.ball(.16, silk).scale(.78,.88,1.43).at(0,1.944,.32).name('霁翎首');
  taperedStroke(m, [0,1.93,.48], [0,1.82,1.11], .082,.004, black,'点墨长喙');
  for (const side of [-1,1]) {
    m.ball(.041, black, 0).scale(.57,.81,1.6).beside(head,side > 0 ? 'right' : 'left',{y:.016,z:.048}).sink(.018).name('眼尾');
    vane(m,[side*.039,2.024,.37],[side*.112,2.143,-.50],.085,.052,side < 0 ? slate : grey,'后掠长灰冠');
    const shoulder: Vec3 = [side * .19, 1.25, -.06];
    m.articulated(side < 0 ? 'pinion-left' : 'pinion-right', shoulder, () => {
      // A short silver half-cape stops at the bent wrist. The empty rings lie
      // along the outer ink wing, where its primaries cross the shoulder fan.
      m.hull([[side*.12,1.29,.14],[side*.64,1.44,.15],[side*1.35,1.56,-.60],
        [side*1.42,1.59,-.89],[side*.51,1.25,-.68],[side*.17,1.14,-.29],
        [side*.65,1.43,-.30]], grey).name('折翼短披');
      for (let i=0;i<5;i++) {
        const t=i/4;
        vane(m,[side*(.18+.80*t),1.21+.26*t,-.09-.28*t],
          [side*(.47+1.72*t),1.02+.71*t,-1.01-.38*Math.sin(t*Math.PI)],
          .223-.031*t,.078,[slate,black,ink,black,slate][i],'外展长羽');
      }
      vane(m,[side*.11,1.30,.16],[side*.98,1.44,-.55],.19,.091,silver,'银灰短披面');
      vane(m,[side*.10,1.26,.15],[side*.51,1.11,-.79],.139,.077,silk,'披角飞白');
      // A single folded row of dark coverts follows the wing's leading edge.
      // Its top sits a brush-width beneath the five luminous rings.
      m.hull([[side*.22,1.31,-.24],[side*.33,1.36,-.33],[side*1.35,1.62,-.88],
        [side*1.56,1.63,-1.07],[side*1.24,1.49,-.97],[side*.45,1.26,-.58]],
        ink).name('翼脊长覆羽');
    });
    // Black fork and the conspicuous gap between its two tips identify this
    // runner from above, including hundreds of metres into a saved run.
    vane(m,[side*.095,.96,-.19],[side*.59,.65,-1.62],.142,.084,black,'燕分长墨尾');
    vane(m,[side*.08,.91,-.20],[side*.34,.65,-.97],.109,.047,slate,'覆尾短羽');
    const wrist: Vec3 = [side*.46,1.02,.39];
    taperedStroke(m,[side*.13,1.24,.11],wrist,.088,.055,grey,'掷羽翼臂');
    vane(m,wrist,[side*.72,1.10,.85],.076,.033,silver,'夹指羽镖').material('metal');
  }
  m.all().ground();
}, { shade: .18, budget: 3100 });
// Each rank uses one matte mesh. The animal's nose, a guard's breastplate, and
// both brush tips all face positive Z, the common attack direction in the simulation.
const foeInk = { wet: 0x171619, dry: 0x343237, grey: 0x615d5d, ash: 0xaaa8a0, bone: 0xeee9dd };
export const houndModel = defineModel('foe-hound', m => {
  const { wet, dry, grey, ash } = foeInk;
  const chest = m.ball(.38, dry, 0).scale(.75, 1.15, 1.47).at(0, .64, .21).name('起伏前胸');
  const rump = m.ball(.32, wet, 0).scale(.77, .91, 1.43).beside(chest, 'back', { y: -.10 }).sink(.27).name('收窄后腰');
  const jaw = m.ball(.25, grey, 0).scale(.85, .84, 1.34).beside(chest, 'front', { y: -.09 }).sink(.20).name('低探犬首');
  m.hull([[-.14, .51, .82], [.14, .51, .82], [0, .65, .79], [-.10, .44, 1.15], [.10, .44, 1.15], [0, .54, 1.25], [0, .43, .95]], wet).name('长墨吻');
  for (const s of [-1, 1]) {
    vane(m, [s * .10, .69, .67], [s * .24, 1.00, .49], .085, .06, s > 0 ? ash : grey, '竖耳');
    m.ball(.055, ash, 0).scale(.55, .69, 1.6).beside(jaw, s < 0 ? 'left' : 'right', { y: .048, z: .085 }).sink(.032).name('犬目');
    for (const fore of [false, true]) {
      const stride = (fore ? 1 : -1) * s * .13;
      const root: Vec3 = [s * .16, fore ? .62 : .49, fore ? .31 : rump.middle[2]];
      const joint: Vec3 = [s * .21, fore ? .32 : .26, root[2] + (fore ? -.10 : .16) + stride];
      const ankle: Vec3 = [s * .23, .09, joint[2] + (fore ? .10 : -.24)];
      taperedStroke(m, root, joint, fore ? .135 : .13, .074, dry, '屈腿');
      taperedStroke(m, joint, ankle, .076, .047, wet, '腕跗');
      m.ball(.10, wet, 0).scale(.72, .61, 1.61).at(ankle[0], .058, ankle[2] + .047).name('压地墨爪');
    }
  }
  const tail: Vec3 = [.04, .67, rump.middle[2] - .38];
  taperedStroke(m, [0, .51, rump.middle[2] - .09], tail, .12, .066, wet, '尾根');
  vane(m, tail, [.17, .96, tail[2] - .47], .084, .061, dry, '甩墨犬尾');
  vane(m, [0, .87, .40], [-.04, .70, -.49], .16, .09, 0xc1c5c3, '斜披背鬃');
  m.all().ground();
}, { shade: .19, budget: 750 });

export const guardModel = defineModel('foe-guard', m => {
  const { wet, dry, grey, bone } = foeInk;
  const waist = m.rock(.64, .79, .51, wet, { seed: 17 }).at(0, .70, -.02).name('束身砚心');
  const chest = m.rock(1.03, .91, .68, dry, { seed: 31, corners: 10 }).on(waist).sink(.28).name('重甲胸膛');
  const helm = m.rock(.48, .43, .45, wet, { seed: 15 }).on(chest, { z: .08 }).sink(.15).name('覆面砚盔');
  m.rock(.36, .14, .11, 0x99998e, { seed: 19 }).beside(helm, 'front', { y: -.018 }).sink(.045).name('盔面横牙');
  // A single continuous paper seam is visible only from the undefended rear.
  const back = m.rock(.44, .64, .19, bone, { seed: 21, corners: 8 }).beside(chest, 'back', { y: .035 }).sink(.135).name('背甲露白');
  m.rock(.20, .35, .17, 0xc1bab0, { seed: 23 }).under(back, { z: .04 }).sink(.19).name('白隙下梢');
  for (const s of [-1, 1]) {
    m.rock(.44, .57, .62, dry, { seed: 26 + s }).at(s * .27, .285, .05 + s * .10).name('蹲立砚足');
    const shoulder = m.rock(.57, .44, .74, 0x888d8c, { seed: 38 + s }).beside(chest, s < 0 ? 'left' : 'right', { y: .17, z: .03 }).sink(.32).name('重砚肩甲');
    if (!m.simple) m.rock(.53,.12,.65,0xdbdfdc,{seed:42+s}).on(shoulder).sink(.075).name('砚肩白棱');
    const gauntlet = m.rock(.41, .57, .50, wet, { seed: 56 + s }).under(shoulder, { x: s * .08, z: .08 }).sink(.096).name('擂地腕甲');
    m.rock(.47, .29, .61, dry, { seed: 67 + s }).under(gauntlet, { z: .09 }).sink(.10).name('墨卫重拳');
    m.hull([[s * .02, .84, .32], [s * .37, .74, .25], [s * .61, 1.31, .26], [s * .43, 1.54, .32],
    [s * .10, 1.43, .40], [s * .28, 1.17, .54], [s * .17, 1.10, .22]], s === 1 ? wet : dry).name('砚台前甲');
  }
  m.all().ground();
}, { shade: .24, budget: 650 });

export const archerModel = defineModel('foe-archer', m => {
  const { wet, dry, grey, ash } = foeInk;
  const trunk = m.rock(.41, .73, .34, dry, { seed: 61 }).at(.04, .83, 0).name('偏身弓躯');
  const head = m.ball(.23, wet, 0).scale(.84, 1.03, .87).on(trunk, { x: .04, z: .055 }).sink(.13).name('偃首');
  vane(m, [-.08, head.middle[1] + .01, .16], [.20, head.middle[1] + .04, .23], .073, .041, ash, '面门横痕');
  m.ball(.245, grey, 0).scale(.87, 1.28, .90).beside(trunk, 'front', { y: .012 }).sink(.10).name('胸前吐墨囊');
  for (const s of [-1, 1]) {
    const heel: Vec3 = [s * .30, .077, -s * .19];
    taperedStroke(m, [s * .10, .56, .02], [s * .19, .31, s * .10], .113, .077, wet, '弓步大腿');
    taperedStroke(m, [s * .19, .31, s * .10], heel, .079, .049, dry, '弓步小腿');
    m.ball(.105, wet, 0).scale(.75, .59, 1.45).at(heel[0], .062, heel[2] + .052).name('弓足');
  }
  const grip: Vec3 = [-.51, 1.01, .34], top: Vec3 = [-.77, 1.69, .22], bottom: Vec3 = [-.46, .26, .17];
  taperedStroke(m, [-.13, 1.07, .02], grip, .126, .090, wet, '长弓臂');
  for (const [bend, end] of [[[-.68, 1.41, .42], top], [[-.53, .64, .41], bottom]] as const) {
    taperedStroke(m, grip, bend, .117, .086, 0xedf0ec, '弯弓背');
    taperedStroke(m, bend, end, .090, .025, 0xc5cbca, '收弓梢');
  }
  const draw: Vec3 = [-.10, 1.03, .05];
  for (const tip of [top, bottom]) m.limb(tip, draw, .028, ash, { end: .018, sides: 4 }).name('张弦');
  taperedStroke(m, [.17, 1.07, .02], [.41, .98, -.17], .091, .067, wet, '后肘');
  taperedStroke(m, [.41, .98, -.17], draw, .068, .043, grey, '扣弦手');
  vane(m, [head.middle[0], head.middle[1] + .065, head.middle[2] - .07], [.36, head.middle[1] + .03, -.47], .087, .045, dry, '兜巾长尾');
  m.all().ground();
}, { shade: .19, budget: 650 });

export const burstModel = defineModel('foe-burst', m => {
  const { wet, dry, grey, ash } = foeInk;
  const sac = m.ball(.46, dry, 1).scale(1.03, 1.18, .97).at(0, .65, -.02).name('膨胀墨囊');
  const collar = m.prism(.17, .13, grey, 7).on(sac, { z: -.035 }).sink(.071).name('囊口硬结');
  taperedStroke(m, [0, collar.middle[1], -.03], [-.12, 1.36, -.12], .10, .024, wet, '拧起囊口');
  // Seams run over the outside of the skin and meet along the front like cracked glaze.
  for (const s of [-1, 1]) {
    const cheek: Vec3 = [s * .37, .70, .23];
    taperedStroke(m, [s * .16, .98, .26], cheek, .083, .049, 0xd8dcd9, '囊皮裂痕');
    taperedStroke(m, cheek, [s * .23, .51, .36], .052, .018, 0x9da5a1, '分裂墨纹');
    for (const fore of [-1, 1]) {
      const foot: Vec3 = [s * .47, .085, fore * .32];
      taperedStroke(m, [s * .19, .38, fore * .13], foot, .110, .065, wet, '短跛足');
      m.ball(.091, dry, 0).scale(1.17, .71, 1.35).at(foot[0], .052, foot[2] + .04).name('囊趾');
    }
  }
  m.all().ground();
}, { shade: .24, budget: 420 });

export const envoyModel = defineModel('foe-envoy', m => {
  const { wet, dry, grey, ash, bone } = foeInk;
  const body = m.rock(.60, .93, .43, dry, { seed: 86, corners: 8 }).at(0, 1.09, -.02).name('瘦长袍身');
  const head = m.ball(.23, grey, 0).scale(.93, 1.32, .83).on(body, { z: .045 }).sink(.15).name('皴面');
  m.rock(.55, .21, .49, wet, { seed: 93 }).on(head, { z: -.025 }).sink(.15).name('折角冠');
  for (const s of [-1, 1]) {
    const foot: Vec3 = [s * .25, .079, -s * .14];
    taperedStroke(m, [s * .14, .79, 0], foot, .17, .074, wet, '直袍下摆');
    m.ball(.13, dry, 0).scale(.86, .63, 1.58).at(foot[0], .071, foot[2] + .07).name('长靴');
    const shoulder: Vec3 = [s * .21, 1.43, -.018], elbow: Vec3 = [s * .56, 1.12, -.12], wrist: Vec3 = [s * .72, .90, .33];
    vane(m, [s * .14, 1.45, -.02], [s * .68, 1.58, -.37], .15, .09, wet, '上挑披肩');
    taperedStroke(m, shoulder, elbow, .16, .104, wet, '袖臂');
    taperedStroke(m, elbow, wrist, .113, .068, grey, '尺腕');
    const ferrule: Vec3 = [s * .75, .85, .48], bristle: Vec3 = [s * .79, .81, .64];
    taperedStroke(m, wrist, ferrule, .086, .098, ash, '笔箍');
    taperedStroke(m, ferrule, bristle, .100, .128, dry, '饱墨双毫');
    taperedStroke(m, bristle, [s * .91, .67, 1.05], .13, .006, wet, '压锋');
    const cheekY = head.middle[1], cheekZ = head.middle[2] + .148;
    taperedStroke(m, [s * .13, cheekY + .16, cheekZ - .085], [s * .075, cheekY - .11, cheekZ + .029], .034, .012, bone, '双皴面纹');
  }
  vane(m, [0, 1.47, -.09], [-.06, .28, -.62], .26, .12, wet, '裂衫长背');
  m.all().ground();
}, { shade: .22, budget: 650 });
// Each crown has an articulated silhouette; the three encounter telegraphs can
// be read from the back when the actor is advancing away from the camera.
export const reedBossModel = defineModel('boss-reed', m => {
  const { wet, dry, grey, ash, bone } = foeInk;
  const hip = m.rock(.92, .86, .80, dry, { seed: 32 }).at(0, 1.31, -.25).name('苇叟束腰');
  const hump = m.rock(1.23, 1.24, 1.12, wet, { seed: 29 }).on(hip, { z: .18 }).sink(.31).name('弓背蓑衣');
  const face = m.rock(.55, .77, .50, bone, { seed: 51, corners: 9 }).beside(hump, 'front', { y: .27 }).sink(.19).name('狭长苇面');
  const headY = face.middle[1], headZ = face.middle[2];
  taperedStroke(m, [0, headY - .12, headZ + .14], [.05, headY - .56, headZ + .35], .12, .022, ash, '苇须');
  for (const side of [-1, 1]) {
    const knee: Vec3 = [side * .46, .67, .21 + side * .22], foot: Vec3 = [side * .53, .12, -.04 + side * .30];
    taperedStroke(m, [side * .27, 1.30, -.24], knee, .20, .135, dry, '芦节长腿');
    taperedStroke(m, knee, foot, .141, .072, grey, '篾骨');
    vane(m, foot, [foot[0] + side * .12, .06, foot[2] + .44], .10, .07, wet, '分岔足履');
    taperedStroke(m, [side * .035, headY + .10, headZ + .13], [side * .24, headY + .15, headZ + .19], .053, .024, wet, '墨线眉峰');
    const elbow: Vec3 = [side * .65, 1.53, .52], palm: Vec3 = [side * .58, 1.32, .83];
    taperedStroke(m, [side * .34, 2.16, .06], elbow, .18, .108, dry, '蓑袖');
    taperedStroke(m, elbow, palm, .11, .069, ash, '挑苇臂');
    for (let i = 0; i < 4; i++) {
      vane(m, [side * (.15 + .084 * i), 2.19 - .03 * i, -.02], [side * (.44 + .10 * i), .80 + .13 * i, -.72 + .15 * i], .16, .086, i % 2 ? dry : grey, '交披蓑片');
    }
  }
  m.articulated('boss-weapon', [0, 2.07, -.27], () => {
    for (let i = -2; i <= 2; i++) {
      const root: Vec3 = [i * .070, 2.05, -.27], crook: Vec3 = [i * .29, 2.91 - .055 * Math.abs(i), -.49 - .14 * Math.abs(i)];
      const ear: Vec3 = [i * .65, 3.82 - .19 * Math.abs(i), -.94 - .10 * Math.abs(i)];
      const tip: Vec3 = [ear[0] + i * .15, ear[1] + .67, ear[2] - .38];
      taperedStroke(m, root, crook, .074, .045, i % 2 ? grey : dry, '挑苇长秆');
      taperedStroke(m, crook, ear, .047, .035, i % 2 ? ash : grey, '芦梢');
      vane(m, ear, tip, .21, .12, i % 2 ? ash : bone, '芦花穗');
      vane(m, ear, [tip[0]+.13,tip[1]-.13,tip[2]+.07], .105, .061, grey, '穗侧干墨');
      const sheath: Vec3 = [root[0] * .52 + crook[0] * .48, 2.46, -.39];
      vane(m, sheath, [crook[0] + .142 * i, crook[1] + .19, crook[2] - .34], .15, .070, i % 2 ? ash : grey, '折扇状叶鞘');
      vane(m, [crook[0], crook[1] - .04, crook[2]], [crook[0] + .14 + .08 * i, crook[1] + .30, crook[2] - .58], .085, .048, grey, '披针苇叶');
    }
  });
  m.all().ground();
}, { shade: .18, budget: 2400 });

export const eaveBossModel = defineModel('boss-eave', m => {
  const { wet, dry, grey, ash, bone } = foeInk;
  const hull = m.rock(2.22, 1.27, 2.32, dry, { seed: 71, corners: 14 }).at(0, 1.00, -.06).name('伏行兽身');
  const head = m.rock(.89, .69, .89, grey, { seed: 76, corners: 11 }).beside(hull, 'front', { y: -.21 }).sink(.32).name('檐下兽面');
  for (const s of [-1, 1]) {
    for (const fore of [-1, 1]) {
      const elbow: Vec3 = [s * 1.22, .53, fore * .78], palm: Vec3 = [s * 1.43, .14, fore * .85 + .18];
      taperedStroke(m, [s * .74, .98, fore * .64], elbow, .30, .19, wet, '伏地前臂');
      taperedStroke(m, elbow, palm, .19, .14, grey, '折肘');
      m.rock(.60, .24, .63, dry, { seed: 36 + fore + s }).at(palm[0], .13, palm[2] + .08).name('石爪');
    }
    taperedStroke(m, [s * .08, head.middle[1] + .10, head.middle[2] + .27],
      [s * .34, head.middle[1] + .17, head.middle[2] + .28], .061, .025, bone, '白檐眼');
    taperedStroke(m, [s * .15, head.middle[1] - .03, head.middle[2] + .21],
      [s * .23, head.middle[1] + .04, head.middle[2] + .61], .11, .012, ash, '檐下牙');
  }
  m.articulated('boss-weapon', [0, 1.40, -.10], () => {
    m.rock(1.80, .82, 1.97, wet, { seed: 63 }).on(hull).sink(.48).name('承檐墨梁');
    const ridge = m.rock(.45, .51, 2.32, ash, { seed: 35 }).at(0, 1.85, -.09).name('瓦垄中脊');
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const z = -1.16 + i * .47, x = 1.45 + .16 * Math.sin(Math.PI * i / 4);
        // One curved tile has a crest and an upturned outer eave; its back edge
        // laps beneath the next one. A graphite recess separates each course.
        m.hull([[s * .11, 1.92, z], [s * .11, 1.91, z + .56], [s * .66, 1.75, z + .34],
        [s * x, 1.57, z - .12], [s * (x + .23), 1.72, z + .28], [s * x, 1.35, z + .42],
        [s * .65, 1.27, z + .24]], i % 2 ? dry : grey).name('覆肩弧瓦');
        vane(m, [s * .09, 1.94, z + .23], [s * (x + .13), 1.62, z + .17], .079, .070, i % 2 ? grey : ash, '瓦面脊线');
      }
      vane(m, [s * .16, 1.95, ridge.middle[2] - .80], [s * .22, 2.22, -1.51], .129, .107, dry, '檐角吻兽');
      for (const end of [-1,1]) {
        const bend: Vec3 = [s*1.51,1.71,end*1.05];
        const tip: Vec3 = [s*2.08,2.29,end*1.48];
        vane(m,[s*.43,1.83,end*.83],bend,.21,.105,dry,'墨檐边梁');
        vane(m,bend,tip,.18,.115,grey,'翘角飞檐');
        taperedStroke(m,bend,tip,.045,.014,bone,'檐角雨白');
      }
    }
  });
  m.all().ground();
}, { shade: .19, budget: 2100 });

export const featherModel = defineModel('pickup-feather', m => {
  // A matte vane carries the pigment; only the fine shaft emits light.
  vane(m, [-.22,.075,-.03], [.24,.65,.18], .120,.042, 0x164d4b, '墨青背羽');
  vane(m, [-.19,.10,.028], [.29,.68,.20], m.simple ? .064 : .078,.029, m.simple ? 0x657b77 : 0x448d86, '青瓷羽缘');
  for (const sign of m.simple ? [] : [-1,1]) {
    vane(m, [-.12,.17,.04], [.02+sign*.14,.49,.24], .043,.018, 0x507b76, '青羽分锋');
  }
  const shaft = taperedStroke(m, [-.24,.014,0], [.28,.67,.20], .022,.004, 0x65dcd1, '羽轴');
  if (!m.simple) shaft.glow();
  m.all().ground();
});
/** Folded, striated stone – the same geometry is shared by beach shingle and distant tors. */
export const rockModel = defineModel('shore-rock', m => {
  // Water-worn shelves interleave rather than meeting as a pointed pyramid.
  const bed=m.rock(2.68,.49,1.63,0x454c4d,{seed:93,corners:22}).ground().name('水磨岩床');
  const shoulder=m.rock(2.15,.70,1.32,0x828785,{seed:74,corners:24})
    .on(bed).sink(.32).move(.18,0,-.09).name('磨圆的石肩');
  m.rock(1.25,.31,1.01,0x96968a,{seed:38,corners:22}).on(shoulder).sink(.18).move(.24,0,-.03).name('干石冠');
  m.rock(1.27,.43,.73,0x71766e,{seed:17,corners:19}).beside(bed,'left',{z:.30}).ground().move(.47,0,0).name('碎石根');
  m.rock(1.46,.29,.60,0x575f5e,{seed:52,corners:19}).beside(bed,'front',{x:.32}).ground().move(0,0,-.31).name('湿石脚');
  m.rock(1.62,.18,.55,0x81837b,{seed:78,corners:20}).at(-.13,.28,.56).name('横卧片理');
}, {shade:.13});
export const bambooModel = defineModel('grove-bamboo', m => {
  // Joined rhizome; the three stems have different bends, leaf fans and heights.
  m.rock(1.37, .14, .71, 0x76796e, { seed: 82, corners:17 }).ground().name('竹根石');
  const stems = [[-.47,-.06,3.72,-.83],[.03,.07,4.35,.32],[.40,-.12,2.98,.90]];
  for (let n = 0; n < stems.length; n++) {
    const [x, z, h, bend] = stems[n];
    const p = (t: number): Vec3 => [x + bend * t * t, 0.08 + h * t, z - 0.34 * t * t];
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
        taperedStroke(m, p(t), p((i + 1) / 5), .075 * (1 - t * .62), .074 * (1 - (t + .2) * .62), n===0?0x59645e:0x727b70, '青灰竹竿');
      if (i > 0) {
        m.prism(0.087 * (1 - t * 0.50), 0.052, 0x92988c, 6).at(...p(t)).name('竹节');
      }
    }
    for (let b = 0; b < 3; b++) {
      const root=p(.44+b*.19), sign=(b+n)%2===0?1:-1;
      const length=1.32-.17*b, out=(b%2?1:-1)*.38;
      const twig=(t:number):Vec3=>[root[0]+sign*length*t,root[1]+.29*t+.27*Math.sin(Math.PI*t),root[2]+out*t];
      taperedStroke(m,root,twig(.56),.034,.020,0x59615a,'弯竹枝');
      taperedStroke(m,twig(.56),twig(1),.021,.004,0x737a71,'竹枝末梢');
      for(let j=0;j<6;j++) {
        const t=.21+j*.145, leaf=twig(t), spread=((j+n+b)%3-1);
        const dx=sign*(.25+.055*j), dy=-.27-.075*((2*j+b)%5);
        const dz=out*.30+spread*.28, breadth=.064+.014*((j+b)%3);
        const norm=Math.hypot(dx,dy);
        const edge=(s:number,w:number):Vec3=>[leaf[0]+dx*s-dy/norm*w,
          leaf[1]+dy*s+.105*Math.sin(Math.PI*s)+dx/norm*w,leaf[2]+dz*s+.25*w];
        const mid=edge(.43,0);
        m.hull([leaf,edge(.25,breadth*.68),edge(.63,breadth*.86),edge(1,0),
          edge(.59,-breadth*.62),edge(.28,-breadth),[mid[0],mid[1],mid[2]+.017]],
          [0x4b5551,0x606a61,0x737c70,0x8a9185][(j+2*b+n)%4]).name('披针竹叶');
      }
    }
  }
}, { shade: .09 });
export const reedModel = defineModel('reed-bank', m => {
  m.rock(1.04, 0.17, 0.7, 0x858980, { seed: 22 }).ground().name('苇根');
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.39996;
    const x = 0.36 * Math.cos(angle), z = 0.26 * Math.sin(angle), h = 0.56 + (i * 7 % 9) * 0.10;
    const root: Vec3 = [x, 0.086, z], elbow: Vec3 = [x + 0.16, h * 0.73, z + 0.02];
    const top: Vec3 = [x + 0.38, h, z + 0.10];
    taperedStroke(m, root, elbow, 0.028, 0.022, 0x585e57, '苇秆');
    taperedStroke(m, elbow, top, 0.022, 0.012, 0x677066, '苇梢');
    vane(m, top, [top[0] + 0.31, top[1] + 0.04, top[2] + 0.04], 0.066, 0.044, 0xa7aa9b, '苇穗');
    vane(m, [x + 0.08, h * 0.39, z], [x + 0.45 * Math.cos(angle), h * 0.72, z + 0.42 * Math.sin(angle)], 0.058, 0.022, 0x5a645a, '苇叶');
  }
});
export const ridgeModel = defineModel('land-lake', m => {
  m.rock(13.9, 1.08, 4.73, 0x393536, { seed: 3, corners: 14 }).ground().name('墨岸岩床');
  for (const [x, z, w, h, lean, c] of [
    [-5.4, 0, 2.7, 2.2, 0.40, 0x575251], [-3.8, 0.3, 3.1, 4.6, 0.32, 0x343233],
    [-1.7, -0.25, 3.8, 6.4, 0.58, 0x272628], [0.6, 0.45, 2.9, 3.3, -0.30, 0x494546],
    [2.5, -0.4, 3.8, 4.2, 0.42, 0x373536], [4.9, 0.15, 3.3, 2.0, 0.54, 0x5d5856]
  ]) {
    const y = 0.32;
    m.hull([[x - w * 0.55, y, z - 1.15], [x + w * 0.50, y, z - 1.06], [x + w * 0.58, y, z + 1.12], [x - w * 0.52, y, z + 1.07],
      [x - w * 0.40, y + h * 0.48, z + 0.96], [x + lean - w * 0.18, y + h * 0.88, z + 0.28],
      [x + lean, y + h, z - 0.45], [x + lean + w * 0.18, y + h * 0.91, z + 0.10], [x + w * 0.49, y + h * 0.35, z + 0.95]], c).name('皴石山峰');
    vane(m, [x + lean, y + h + 0.025, z - 0.445], [x - w * 0.29, y + h * 0.22, z + 1.18], w * 0.072, 0.09, 0x87817c, '山脊亮纹');
    // Broken stepped bluffs skirt the foot of every peak. The cliff face reads
    // as overlapping loaded-brush strokes even against the pale atmospheric wash.
    for (const [offset, height, breadth, pigment] of [
      [-.22,.41,.40,0x413d3c], [.19,.28,.33,0x282728], [.02,.15,.53,0x55504e]
    ]) {
      const cx = x + offset * w, cap = y + h * height, span = w * breadth;
      const face = z + 1.1 + (.45 - height) * 3.6;
      m.hull([[cx-span,.09,face-.75],[cx+span*.83,.12,face-.48],[cx+span,.20,face+.18],
        [cx-span*.81,.13,face+.22],[cx-span*.58,cap*.86,face-.21],[cx+span*.55,cap,face-.52],
        [cx+span*.80,cap*.74,face+.06],[cx-span*.63,cap*.66,face+.12]],pigment).name('叠墨山脚');
    }
  }
}, { shade: 0.22 });
