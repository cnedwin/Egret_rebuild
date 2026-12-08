import { defineModel } from './kit/model3d.ts';


// 盐、油帆布、黄铜和蓝钢构成栈桥共用的材质色板。自发光只留给灯芯和钟面的刻度。
const coal = 0x172827, tar = 0x263e40, iron = 0x405a59, oxide = 0x497573;
const dockBrass = 0xc49851, pale = 0xd5c59a, gild = 0xe6af53, wax = 0xffdf8c;

export const salvager = defineModel('salvager-foldlamp', m => {
  const boot = m.box(.25,.24,.38,coal,{bevel:.04}).ground().move(.16,0,0).name('salt-boot');
  const shin = m.limb([.16,.17,0],[.15,.72,-.035],.116,tar,{end:.14}).name('wader');
  m.mirror('x',m.group(boot,shin));
  const coat = m.taper(.395,.25,.68,oxide,8).at(0,.93,-.015).name('bell-cut-coat');
  m.taper(.397,.37,.105,tar,8).at(0,.625,-.015).name('waxed-hem');
  // 裙摆由相互搭住的斜裁油布构成，凸起处吃灯、折回处留暗；远景仍有明确的明暗面。
  for(let i=0;i<7;i++){
    const a=(i+.3)*Math.PI*2/7;
    const corner=(angle:number,r:number,y:number):readonly [number,number,number]=>[Math.sin(angle)*r,y,Math.cos(angle)*r-.015];
    m.hull([corner(a-.29,.24,1.19),corner(a+.27,.24,1.17),corner(a+.30,.39,.62),
      corner(a+.02,.47,.55+(i%3)*.035),corner(a-.27,.40,.61),corner(a-.07,.383,.88)],
      [0x284c49,0x48706a,0x294745,0x52716b][i%4]).name('oiled-canvas-pleat');
  }
  const collar = m.taper(.41,.25,.23,0xdf9b3a,9).on(coat).sink(.065).material('matte').name('ochre-cowl');
  // The asymmetric wool fold reads from above, with the deeper edge over the free arm.
  m.hull([[-.14,1.39,-.18],[-.32,1.30,.13],[-.45,1.12,.11],[-.41,1.04,-.20],
    [-.19,1.17,-.34],[-.29,1.29,-.17]],0xa96f31).material('matte').name('scarf-shoulder-fold');
  m.hull([[-.32,1.37,-.03],[-.05,1.5,-.19],[.34,1.35,-.10],[.29,1.19,-.30],[-.18,1.13,-.35],[-.36,1.26,-.15]],0xb77d32).name('folded-cowl');
  m.limb([-.20,1.24,-.10],[-.38,1.12,-.69],.142,0xd29b49,{end:.085,sides:4}).name('scarf-tail');
  m.limb([-.38,1.12,-.69],[-.60,1.03,-1.00],.11,0xc28b40,{end:.018,sides:4}).name('scarf-fringe');
  const head = m.ball(.224,0xad8061).on(collar).sink(.08).name('face');
  const hair=m.dome(.24,0x2b322c,9).on(head).sink(.19).name('cropped-hair');
  m.wedge(.27,.13,.24,0x4b4837).on(hair).sink(.09).move(-.04,0,.045).name('swept-forelock');
  m.box(.18,.07,.065,coal,{bevel:.012}).beside(head,'front',{y:.005}).sink(.045).name('goggles');
  const pack = m.box(.41,.47,.22,0x905c37,{bevel:.04}).beside(coat,'back',{y:.045}).sink(.10).name('satchel');
  m.box(.45,.105,.24,dockBrass).on(pack).sink(.03).material('metal').name('satchel-flap');
  m.prism(.104,.035,dockBrass,10).turn(90,0,0).beside(pack,'back').material('metal').name('pack-dial');
  const badge=m.box(.20,.14,.046,0x354541,{bevel:.018}).beside(pack,'back',{y:-.095}).name('latch-plate');
  m.box(.14,.046,.04,0xd6b479).beside(badge,'back').material('metal').name('rubbed-brass-latch');
  for (const x of [-.13,.13]) m.box(.048,.43,.04,gild).beside(pack,'back',{x}).sink(.014).name('twill-strap');
  m.limb([-.19,1.22,-.24],[.27,.73,-.21],.047,dockBrass,{sides:4}).name('cross-strap');
  m.limb([-.22,1.21,0],[-.355,.91,.04],.102,oxide).name('free-sleeve');
  m.ball(.084,pale).at(-.356,.89,.06).name('free-hand');
  m.limb([.23,1.21,.00],[.34,1.08,.24],.105,oxide).name('lamp-sleeve');
  m.limb([.34,1.08,.24],[.32,1.11,.41],.077,dockBrass).name('lamp-glove');
  const lamp = m.prism(.115,.25,dockBrass,8).turn(90,0,0).at(.32,1.13,.43).material('metal').name('lamp-barrel');
  m.prism(.109,.027,wax,8).turn(90,0,0).beside(lamp,'front').glow().name('lamp-lens');
});

export const ticker = defineModel('enemy-ticker', m => {
  const foot = m.wedge(.26,.18,.46,coal).at(.22,.09,.045).name('claw');
  const leg = m.limb([.22,.16,.02],[.19,.69,-.075],.076,dockBrass,{end:.12}).name('tick-leg');
  const knee = m.ball(.123,iron).at(.19,.64,-.07).name('ratchet-knee');
  const thigh = m.limb([.19,.65,-.06],[.13,.91,.035],.105,iron).name('thigh');
  m.mirror('x',m.group(foot,leg,knee,thigh));
  const hull = m.taper(.235,.395,.55,0x515b4d,6).at(0,1.14,.02).name('inverted-clock-case');
  m.prism(.41,.09,dockBrass,6).on(hull).sink(.055).material('metal').name('shoulder-rim');
  const head = m.box(.52,.30,.32,tar,{bevel:.045}).on(hull).sink(.016).name('shutter-mask');
  const brim = m.prism(.32,.065,dockBrass,8).on(head).sink(.015).material('metal').name('dial-cap');
  m.cone(.18,.17,iron,6).on(brim).name('finial');
  for (const x of [-.148,.148]) m.box(.103,.072,.045,0xcd8e38).beside(head,'front',{x,y:.012}).glow().name('signal-eye');
  m.limb([-.32,1.36,0],[-.48,.93,.12],.103,iron,{end:.069}).name('short-arm');
  const arm = m.limb([.33,1.37,0],[.48,1.03,.11],.11,dockBrass).name('ruler-arm');
  m.box(.117,.55,.16,dockBrass).under(arm,{z:.035}).sink(.06).name('folding-rule');
  m.box(.075,.19,.052,pale).beside(hull,'front',{y:.036}).sink(.04).name('escapement');
});

// 8 米一节的甲板含分板、窄缝、压条、方帽钉和剥离的漆线；同一区里重复的是共用网格。
export const deck = defineModel('ground-quay', m => {
  const frame = m.box(8,.155,8,0x3f5855).ground().name('keel');
  const colors = [0x3e5a53,0x68766a,0x475952,0x61766b,0x414f48,0x5e6957,0x465e5b,0x788070];
  for (let i=0;i<16;i++) {
    const z=-3.75+.5*i, seam= i%3===0 ? -1.35 : i%3===1 ? .6 : 2.28;
    m.box(4+seam-.026,.047,.471,colors[(i*3)%8]).on(frame,{x:(seam-4)/2,z}).name('wet-board-a'+i);
    m.box(4-seam-.026,.047,.471,colors[(i*5+3)%8]).on(frame,{x:(seam+4)/2,z}).name('wet-board-b'+i);
  }
  for (const x of [-3.39,3.39]) {
    m.box(.085,.025,7.96,0x849183).at(x,.211,0).material('metal').name('iron-strap');
    for (const z of [-3.5,-1.52,.48,2.48]) m.box(.135,.029,.10,0x9a9881).at(x,.218,z).name('square-nail');
  }
  for(let i=0;i<16;i++) {
    const x=-2.85+((i*7)%13)*.46,z=-3.75+i*.5;
    const length=.32+((i*5)%7)*.16;
    m.box(length,.012,.036,i%3===0?0x9b997b:0x71847a).at(x,.204,z+.12).name('salt-scuff');
    m.box(length*.64,.013,.025,0x354945).at(x-.12,.204,z+.067).name('split-grain');
  }
});
export const quayWall = defineModel('wall-segment',m=>{
  const plinth=m.box(3,.23,1.05,tar,{bevel:.055}).ground().name('footing');
  const panel=m.box(2.91,1.03,.84,iron).on(plinth).name('retaining-wall');
  for (const x of [-1.21,-.41,.41,1.21]) {
    m.box(.07,1.02,.095,dockBrass).beside(panel,'front',{x}).sink(.045).name('riveted-strap');
    m.box(.06,.2,.10,pale).beside(panel,'front',{x,y:.29}).sink(.04).name('tide-scale');
  }
  m.box(3.02,.16,.99,0x78877c,{bevel:.035}).on(panel).name('cap');
});
export const spool = defineModel('cover-spool',m=>{
  const foot=m.box(1.53,.25,1.44,tar,{bevel:.04}).ground().name('chock');
  const barrel=m.prism(.52,1.17,0x846948,12).turn(0,0,90).on(foot).sink(.075).name('rope-drum');
  for (const side of ['left','right'] as const) {
    const flange=m.prism(.685,.13,oxide,12).turn(0,0,90).beside(barrel,side).sink(.04).name('flange');
    m.prism(.19,.12,dockBrass,8).turn(0,0,90).beside(flange,side).sink(.03).name('hub');
  }
  for(let n=0;n<6;n++)m.prism(.535,.056,0xb29b71,12).turn(0,0,90).at(-.44+n*.174,barrel.middle[1],0).name('cable-turn');
});
export const drawer = defineModel('prop-drawer',m=>{
  const foot=m.box(1.36,.15,.95,coal,{bevel:.035}).ground().name('skid');
  const box=m.box(1.25,.65,.86,0x826d49,{bevel:.035}).on(foot).name('case');
  const lid=m.box(1.39,.115,.94,dockBrass,{bevel:.026}).on(box).name('weigh-pan');
  const bed=m.box(1.13,.07,.73,0x6a7972).on(lid).name('scale-bed');
  for(const x of [-.46,.46])m.box(.067,.62,.045,gild).beside(box,'front',{x}).name('brass-banding');
  const plate=m.box(.41,.16,.047,coal).beside(box,'front').name('label-plate');
  m.box(.31,.052,.083,wax).beside(plate,'front').glow().name('drawer-pull');
  m.box(.38,.015,.19,wax).on(bed,{x:.26,z:.23}).name('inspection-ticket');
});
export const locker = defineModel('prop-locker',m=>{
  const base=m.box(1.12,.115,.79,coal).ground().name('base');
  const body=m.box(1.05,1.35,.75,oxide,{bevel:.035}).on(base).name('locker');
  for(const x of [-.25,.25]) {
    const door=m.box(.46,1.20,.055,iron).beside(body,'front',{x}).name('door');
    m.box(.068,.25,.044,dockBrass).beside(door,'front',{x:x<0?.12:-.12}).name('bolt');
    for(let j=0;j<3;j++)m.box(.29,.033,.02,tar).beside(door,'front',{y:.38-j*.075}).name('louvers');
  }
  m.box(1.14,.08,.83,dockBrass).on(body).name('hood');
});
export const remains = defineModel('prop-husk',m=>{
  const chassis=m.taper(.36,.24,.36,tar,7).scale(1.55,1,1).ground().name('broken-case');
  const lid=m.prism(.27,.075,dockBrass,10).on(chassis).sink(.022).name('inspection-cover');
  m.prism(.11,.04,coal,8).on(lid).name('empty-socket');
  const leg=m.limb([.28,.15,.08],[.63,.065,.32],.07,iron).name('buckled-limb');
  m.mirror('x',leg);
});
export const weighHouse=defineModel('landmark-scale',m=>{
  const sill=m.box(4.05,.27,2.6,tar,{bevel:.055}).ground().name('weigh-house-sill');
  const cabin=m.box(2.72,1.86,1.66,0x374b48).on(sill,{x:-.54,z:-.31}).name('timber-shed');
  for (const x of [-1.20,0,1.20]) {
    const mull=m.box(.12,1.86,.10,dockBrass).beside(cabin,'front',{x}).name('mullion');
    m.box(.095,.13,.04,pale).beside(mull,'front',{y:.46}).name('salt-mark');
  }
  for(const x of [-.60,.60]){
    const window=m.box(.86,.66,.045,tar).beside(cabin,'front',{x,y:.20}).name('ticket-window');
    m.box(.71,.48,.027,0xd2a86b).beside(window,'front').glow().name('lit-pane');
    m.box(.052,.55,.04,coal).beside(window,'front').name('glazing-bar');
  }
  const fascia=m.box(2.94,.13,1.80,0x50524a).on(cabin).name('eaves');
  const roof=m.wedge(3.02,.68,1.92,0x172d32).on(fascia).name('zinc-roof');
  m.box(3.02,.055,.09,0x354749).on(roof).sink(.032).name('ridge-cap');
  const flue=m.prism(.12,.78,iron,8).at(-1.48,2.86,-.42).name('stove-pipe');
  m.prism(.17,.07,0x69624e,8).on(flue).name('rain-hat');
  const scale=m.box(.77,.44,1.36,0x344a47,{bevel:.06}).on(sill,{x:1.43,z:.20}).name('outside-scale');
  m.box(.84,.065,1.40,0x746c52).on(scale).name('weighing-pan');
});

export const ticketHouse=defineModel('landmark-ticket',m=>{
  const base=m.box(4.1,.25,2.85,tar,{bevel:.05}).ground().name('quay-sill');
  const office=m.box(2.28,1.82,2.4,oxide,{bevel:.04}).on(base,{x:-.81}).name('inspection-room');
  const grille=m.box(1.54,.74,.07,coal).beside(office,'front',{y:.12}).name('ticket-window');
  for(const x of [-.52,-.26,0,.26,.52])m.box(.047,.73,.06,dockBrass).beside(grille,'front',{x}).name('window-bars');
  m.box(1.7,.09,.26,pale).under(grille,{z:.08}).name('counter');
  for(const z of [-1.08,1.08])m.box(.20,1.82,.20,dockBrass).on(base,{x:1.78,z}).name('porch-post');
  const eave=m.box(4.1,.16,2.83,iron).on(office,{x:.81}).name('covered-porch');
  const board=m.box(1.52,.39,.10,dockBrass).under(eave,{x:1.14,z:1.29}).name('fare-board');
  for(const x of [-.41,0,.41])m.prism(.083,.035,coal,8).turn(90,0,0).beside(board,'front',{x}).name('punched-tickets');
});

export const berthHouse=defineModel('landmark-berth',m=>{
  const base=m.box(4.1,.32,2.85,tar,{bevel:.09}).ground().name('berth-stone');
  for(const x of [-1.57,1.57]){
    const bollard=m.taper(.32,.25,1.18,0x504639,8).on(base,{x,z:.85}).name('mooring-pile');
    m.prism(.35,.18,dockBrass,8).on(bollard).name('capstan-cap');
    m.prism(.32,.12,pale,8).beside(bollard,'front').sink(.33).name('salt-ring');
  }
  const shed=m.box(3.61,1.08,1.34,oxide).on(base,{z:-.59}).name('hawser-house');
  m.wedge(3.86,.39,1.67,iron).on(shed).name('sloping-roof');
  const drum=m.prism(.44,1.45,dockBrass,10).turn(0,0,90).on(base,{z:.58}).name('rope-winch');
  for(const x of [-.47,-.24,0,.24,.47])m.prism(.455,.075,0x887858,10).turn(0,0,90).at(x,drum.middle[1],.58).name('hawser');
});

export const ferry = defineModel('ferry-hoist',m=>{
  const base=m.box(4.45,.21,3.5,tar,{bevel:.05}).ground().name('boarding-platform');
  const bed=m.box(4.19,.09,3.26,0x69736b).on(base).name('cast-bed');
  for(const sign of [-1,1]) {
    const foot=m.box(.51,.20,.58,dockBrass).on(bed,{x:1.8*sign,z:-1.28}).name('pillar-shoe');
    const post=m.box(.30,3.22,.30,oxide,{bevel:.025}).on(foot).name('derrick-upright');
    m.box(.16,.51,.04,gild).beside(post,'front',{y:-.97}).name('hazard-band');
    m.limb([1.8*sign,2.63,-1.28],[1.12*sign,3.73,-1.28],.082,dockBrass,{sides:4}).name('corner-brace');
  }
  const top=m.box(4.31,.31,.35,oxide).at(0,3.74,-1.28).name('derrick-beam');
  m.box(4.45,.09,.43,dockBrass).on(top).name('derrick-cap');
  const drum=m.prism(.30,.66,dockBrass,10).turn(0,0,90).on(top).name('hoisting-drum');
  m.prism(.10,.10,iron,8).on(drum).name('oil-cup');
  m.box(.91,.50,.065,0xb69254).under(top,{x:-.98,z:.15}).name('notched-banner');
  m.box(.16,.36,.02,pale).at(-1.17,3.35,-1.09).name('first-shift');
});
export const tower = defineModel('city-belltower',m=>{
  const base=m.prism(1.68,.46,tar,8).ground().name('stone-foot');
  const foot=m.taper(1.39,1.14,2.0,0x435f60,8).on(base).name('arched-base');
  const band=m.prism(1.41,.21,dockBrass,8).on(foot).material('metal').name('water-table');
  const drum=m.taper(1.15,.87,2.06,oxide,8).on(band).name('spire-drum');
  for(const x of [-.76,.76])for(const z of [-.76,.76]){
    m.limb([x*1.21,.45,z*1.21],[x,4.63,z],.115,0x577276,{sides:4}).name('tower-buttress');
    m.box(.25,.14,.25,dockBrass).at(x,4.23,z).name('rib-capital');
    m.box(.095,1.10,.05,0xc4ae78).at(x*.52,1.61,Math.sign(z)*1.26).glow().name('tower-slit');
  }
  const skirt=m.prism(1.37,.27,dockBrass,8).on(drum).name('gallery');
  for(const x of [-.80,.80]) for(const z of [-.6,.6]) m.box(.18,1.15,.19,iron).on(skirt,{x,z}).name('bell-frame');
  const bells=m.lathe([[.13,.0],[.21,.12],[.28,.34],[.49,.63],[.55,.67]],0xaf8853,12).turn(180,0,0).on(skirt).move(0,.28,0).material('metal').name('bronze-bell');
  m.prism(.095,.35,tar,6).on(bells).name('bell-yoke');
  const cap=m.prism(1.33,.20,iron,8).on(skirt).move(0,1.14,0).name('turret');
  const ruche=m.taper(1.35,.73,.65,oxide,8).on(cap).name('mansard');
  const needle=m.cone(.68,2.2,tar,8).on(ruche).name('needle');
  m.prism(.068,.39,dockBrass,6).on(needle).sink(.045).name('lightning-rod');
  for(const x of [-.81,.81])for(const z of [-.81,.81]){
    const spire=m.prism(.15,.56,dockBrass,6).on(cap,{x,z}).material('metal').name('corner-pin');
    m.cone(.19,1.08,tar,6).on(spire).name('corner-spire');
  }
  // 把两侧表盘略向天空斜倾，俯视仍读得出十二个刻痕与不同长度的双针。
  for(const a of [0,Math.PI/2,Math.PI,-Math.PI/2]){
    const sx=Math.sin(a),cz=Math.cos(a),deg=a*180/Math.PI,cy=3.53,r=1.05;
    const px=sx*r,pz=cz*r;
    m.prism(.97,.13,gild,20).turn(72,deg,0).at(px,cy,pz).material('metal').name('dial-bezel');
    m.prism(.87,.10,0xe4c895,20).turn(72,deg,0).at(px+sx*.08,cy+.03,pz+cz*.08).glow().name('enamel-dial');
    for(let j=0;j<12;j++){
      const t=j*Math.PI/6,dx=Math.sin(t)*.715,dy=Math.cos(t)*.715;
      m.box(.057,j%3===0?.168:.098,.046,tar).turn(-18,deg,-j*30).at(px+cz*dx+sx*(.15-dy*.31),cy+.055+dy*.95,pz-sx*dx+cz*(.15-dy*.31)).name('engraved-hour');
    }
    const hand=(bx:number,by:number,name:string)=>{
      m.limb([px+sx*.16,cy+.05,pz+cz*.16],[px+cz*bx+sx*(.16-by*.31),cy+.05+by*.95,pz-sx*bx+cz*(.16-by*.31)],.044,coal,{sides:4,end:.018}).name(name);
    }; hand(.43,.38,'minute-hand');hand(-.24,.18,'hour-hand');
  }
});
export const clockHammer=defineModel('clock-hammer',m=>{
  const hinge=m.prism(.105,.20,dockBrass,8).turn(90,0,0).ground().name('hinge');
  const rod=m.box(.075,.92,.07,gild).on(hinge).name('shaft');
  m.ball(.195,0x9a7747).on(rod).sink(.074).name('hammer-head');
});

export const lampPost = defineModel('quay-lamppost',m=>{
  const shoe=m.prism(.31,.23,dockBrass,8).ground().name('anchor-shoe');
  const foot=m.taper(.24,.14,.55,oxide,8).on(shoe).name('cast-foot');
  const post=m.taper(.116,.085,2.58,iron,8).on(foot).name('mast');
  m.tube([[0,3.24,0],[0,3.55,0],[.25,3.76,0],[.59,3.76,0],[.73,3.61,0],[.73,3.52,0]],.075,dockBrass).name('swan-neck');
  const socket=m.prism(.088,.14,dockBrass,8).at(.73,3.49,0).name('lamp-socket');
  const shade=m.taper(.36,.12,.17,oxide,8).under(socket).sink(.02).name('lamp-shade');
  const lamp=m.taper(.17,.195,.34,0xffd899,8).under(shade).sink(.03).glow().name('lit-glass');
  m.prism(.177,.06,dockBrass,8).under(lamp).name('cage-base');
  for(let i=0;i<4;i++){const a=i*Math.PI*.5; m.box(.026,.32,.026,tar).at(.725+.17*Math.sin(a),lamp.middle[1],.17*Math.cos(a)).name('lamp-cage');}
});
export const markings=defineModel('quay-marking',m=>{
  // 阴刻字牌，与甲板平齐；断笔字、双随行线及大小刻痕组成港区编号 01。
  const base=m.box(3.70,.018,1.74,0x425958).ground().name('stencil-field');
  const c=0xafb1a0;
  for(const x of [-1.59,.13])m.box(.034,.01,1.46,dockBrass).on(base,{x}).name('registration-rule');
  for(const x of [-1.22,-.64]) m.box(.115,.012,.97,c).on(base,{x}).name('zero-side');
  for(const z of [-.52,.52])m.box(.50,.012,.12,c).on(base,{x:-.93,z}).name('zero-bridge');
  m.box(.14,.012,1.12,c).on(base,{x:-.24}).name('one');
  m.box(.29,.012,.09,c).turn(0,-32,0).on(base,{x:-.32,z:-.45}).name('one-serif');
  for(let i=0;i<7;i++)m.box(.085,.012,i%3===0?.36:.22,dockBrass).on(base,{x:.39+i*.18,z:.31}).name('tide-ticks');
  for(let j=0;j<3;j++)m.box(.79-j*.13,.012,.037,c).on(base,{x:.81,z:-.52+j*.14}).name('registry-strokes');
});
export const pinGun=defineModel('gun-pin',m=>{
  const grip=m.box(.081,.19,.088,0x8d6840,{bevel:.014}).ground().name('pistol-grip');
  const receiver=m.box(.12,.12,.31,iron,{bevel:.018}).on(grip,{z:.06}).name('receiver');
  const barrel=m.prism(.059,.30,pale,8).turn(90,0,0).beside(receiver,'front').sink(.04).name('needle-barrel');
  m.prism(.072,.066,dockBrass,8).turn(90,0,0).beside(barrel,'front').name('muzzle-collar');
});

export const stoneQuay=defineModel('ground-quay-pavers',m=>{
  const floor=m.box(8,.157,8,0x273e42).ground().name('stone-foundation');
  const colors=[0x566b65,0x495c56,0x778074,0x536460,0x69766a,0x475958];
  for(let r=0;r<8;r++){
    let left=-4,i=0;
    while(left<3.97){const w=Math.min(r%2&&i===0?.92:1.98,4-left);if(w>.10)m.box(w-.035,.044,.964,colors[(i*5+r*7)%6]).on(floor,{x:left+w*.5,z:-3.5+r}).name('salt-paver');left+=w;i++;}
  }
  for(let i=0;i<5;i++)m.box(.13+i*.039,.014,.023,0x768b82).at(2.1-i*.237,.204,1.54+i*.046).name('stone-vein');
});
export const dialPlate=defineModel('quay-marking-compass',m=>{
  const floor=m.prism(2.01,.03,tar,16).ground().name('turntable-joint');
  const plate=m.prism(1.91,.018,0x667772,16).on(floor).name('weigh-dial');
  const rim=m.prism(1.64,.014,0x435b5a,16).on(plate).name('worn-enamel');
  const med=m.prism(.53,.020,dockBrass,12).on(rim).name('hub');
  m.prism(.36,.018,oxide,8).on(med).name('hub-stud');
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16,r=i%4===0?1.38:1.49;
    m.box(i%4===0?.085:.039,.015,i%4===0?.34:.15,i%4===0?0xc4b285:0x92a297).turn(0,i*11.25,0).on(rim,{x:Math.sin(a)*r,z:Math.cos(a)*r}).name('calibration-tick');
  }
  for(const side of [-1,1])m.box(.066,.013,2.3,dockBrass).turn(0,38,0).on(rim,{x:side*.045}).name('weathered-needle');
});
// 铆接的桁架吊车。吊索最低点高于角色头顶，玩家可以从伸出栈道的吊臂下穿过。
export const dockCrane=defineModel('landmark-crane',m=>{
  const plinth=m.prism(.64,.23,tar,8).ground().name('crane-foundation');
  const wheel=m.prism(.52,.18,dockBrass,12).on(plinth).material('metal').name('bearing-crown');
  const bed=m.prism(.44,.21,iron,8).on(wheel).name('slewing-bed');
  const box=m.box(.91,.53,.69,0x293b3b,{bevel:.076}).on(bed,{x:.42}).name('dark-iron-winch');
  const drum=m.prism(.27,.72,0x706751,10).turn(90,0,0).on(box).sink(.11).name('haulage-drum');
  for(const z of [-.26,-.09,.09,.26])m.prism(.278,.055,0x454840,10).turn(90,0,0).at(drum.middle[0],drum.middle[1],z).name('rope-wrap');
  for(const x of [-.23,.23])for(const z of [-.18,.18]){
    m.limb([x,.55,z],[x*.74,4.16,z*.80],.068,oxide,{sides:4}).name('tower-post');
  }
  for(let y=.89;y<4.1;y+=.65){
    m.box(.52,.059,.43,dockBrass).at(0,y,0).name('tower-girt');
    m.limb([-.23,y,.177],[.22,Math.min(4.16,y+.64),.171],.035,dockBrass,{sides:4}).name('diagonal-brace');
    m.limb([-.23,y,-.177],[.22,Math.min(4.16,y+.64),-.171],.035,iron,{sides:4}).name('rear-brace');
  }
  for(const z of [-.17,.17]){
      m.limb([.12,3.94,z],[-3.63,4.97,z],.122,0x514c3b,{sides:4}).material('metal').name('cantilever-lower');
    m.limb([.13,4.69,z],[-3.63,5.00,z],.079,gild,{sides:4}).material('metal').name('cantilever-upper');
    m.limb([.12,4.69,z],[.12,3.9,z],.083,oxide,{sides:4}).name('masthead');
    for(let i=0;i<4;i++){
      const x=-i*.7,low=3.99+i*.193,high=4.70+i*.054;
      const outer=z+Math.sign(z)*.078;
        m.prism(.125,.064,i%2?0x786444:0x96794e,6).turn(90,0,0).at(x,low,outer).material('metal').name('weathered-gusset');
        m.prism(.051,.064,0xd5b077,6).turn(90,0,0).at(x,low,outer+Math.sign(z)*.043).material('metal').name('rivet-head');
      m.limb([x,low,outer],[x-.69,high+.054,outer],.037,dockBrass,{sides:4}).material('metal').name('cantilever-lattice');
      m.limb([x,high,z],[x-.69,low+.193,z],.031,oxide,{sides:4}).name('cross-lattice');
    }
  }
  m.prism(.51,.13,gild,16).turn(90,0,0).at(-.31,4.50,.23).material('metal').name('master-wheel');
  const hub=m.prism(.415,.04,tar,16).turn(90,0,0).at(-.31,4.50,.328).name('wheel-recess');
  for(let i=0;i<6;i++)m.box(.060,.85,.045,dockBrass).turn(0,0,i*30).beside(hub,'front').name('wheel-spokes');
  m.prism(.113,.10,gild,8).turn(90,0,0).at(-.31,4.50,.371).name('wheel-pin');
  m.prism(.20,.48,dockBrass,12).turn(90,0,0).at(-3.56,4.97,0).name('jib-pulley');
  m.box(.031,2.02,.035,tar).at(-3.64,3.98,0).name('lifting-cable');
  const hook=m.tube([[-3.64,2.99,0],[-3.64,2.83,0],[-3.52,2.78,0],[-3.42,2.90,0]],.041,dockBrass,5).name('cargo-hook');
});



export const strongbox=defineModel('prop-strongbox',m=>{
  const foot=m.box(1.56,.13,1.06,tar,{bevel:.045}).ground().name('iron-skid');
  const chest=m.box(1.48,.69,1.0,0x2f5358,{bevel:.06}).on(foot).name('enamel-chest');
  const rim=m.box(1.53,.085,1.05,dockBrass,{bevel:.035}).on(chest).name('brass-lip');
  const lid=m.box(1.45,.14,.97,0x99a693,{bevel:.05}).on(rim).name('sealed-lid');
  for(const x of [-.45,.45])m.box(.115,.26,.065,gild).beside(chest,'front',{x,y:.23}).sink(.025).name('toggle-clamp');
  m.prism(.16,.033,dockBrass,8).on(lid).name('assay-seal');
});
export const bundle=defineModel('prop-bundle',m=>{
  const base=m.box(.78,.10,.50,tar,{bevel:.04}).ground().name('leather-sole');
  const canvas=m.box(.74,.35,.48,oxide,{bevel:.07}).on(base).name('wrapped-cargo');
  for(const x of [-.21,.21])m.box(.082,.036,.39,dockBrass).on(canvas,{x}).name('webbing');
});

export const saltYard=defineModel('landmark-yard',m=>{
  const plinth=m.box(6,.35,4,coal).ground().name('stone-foundation');
  const walls=m.box(5.88,1.8,3.92,oxide).on(plinth).name('salt-store');
  for(const x of [-2,0,2]){
    m.wedge(1.95,.65,4.04,iron).on(walls,{x}).name('saw-roof');
    if(x!==0){
      const flue=m.taper(.31,.22,x<0?2.7:1.65,tar,8).on(walls,{x,z:-.85}).name('kiln-vent');
      m.prism(.28,.12,dockBrass,8).on(flue).material('metal').name('vent-collar');
    }
    const door=m.box(1.42,1.36,.08,tar).beside(walls,'front',{x,y:-.2}).name('loading-door');
    const lintel=m.box(1.57,.10,.14,dockBrass).on(door).material('metal').name('door-lintel');
    for(const dx of [-.46,0,.46])m.box(.39,.22,.05,0xeac282).on(lintel,{x:dx}).name('transom-pane').glow();
  }
});
export const tideGauge=defineModel('landmark-gaugebridge',m=>{
  const base=m.box(2.8,.4,3,tar).ground().name('bridge-foot');
  const pillar=m.taper(.83,.42,3.3,oxide,8).on(base).name('gauge-column');
  const face=m.box(.43,3.1,.16,dockBrass).beside(pillar,'front').sink(.22).name('gauge-face');
  for(let i=0;i<8;i++)m.box(i%2?.18:.33,.056,.03,pale).beside(face,'front',{y:i*.36-1.24}).name('tide-mark');
  m.ball(.35,wax).on(pillar).glow().name('signal');
});
export const keyGate=defineModel('ferry-key',m=>{
  const bed=m.box(4.4,.30,3.52,iron).ground().name('landing');
  for(const x of [-1.62,1.62]){
    const post=m.box(.52,3.26,.57,oxide).on(bed,{x,z:-1.14}).name('jamb');
    const wheel=m.prism(.51,.20,dockBrass,12).turn(90,0,0).beside(post,'front',{y:.02}).name('key-drum');
    m.box(.12,.42,.03,coal).beside(wheel,'front').name('keyway');
  }
  const bridge=m.box(3.8,.37,.62,dockBrass).at(0,3.70,-1.14).name('lintel');
  for(const x of [-.23,.23])m.wedge(.26,.44,.12,gild).under(bridge,{x,z:.22}).name('ticket-tooth');
});
export const oilBarge=defineModel('ferry-barge',m=>{
  const hull=m.taper(1.56,1.86,.32,tar,8).scale(1.42,1,1).ground().name('barge-hull');
  const deck=m.prism(1.84,.08,dockBrass,8).scale(1.41,1,1).on(hull).name('brass-deck');
  const rail=m.box(3.1,.68,.26,oxide).on(deck,{z:-1.17}).name('lamp-rail');
  for(const x of [-1.1,0,1.1]){
    const stem=m.prism(.095,.52,dockBrass,6).on(rail,{x}).name('lamp-stem');
    const glass=m.taper(.19,.145,.37,wax,8).on(stem).glow().name('oil-flame');
    m.cone(.23,.17,iron,8).on(glass).name('lamp-hood');
  }
});

// 墨绿陶甲压住轮廓，外露铜件接暖光。各岗以耳、肩盘或背齿辨认。
export const cup=defineModel('enemy-cup',m=>{
  const belly=m.taper(.30,.33,.42,tar,8).scale(1,1,2.05).at(0,.66,0).name('oil-case');
  for(const z of [-.4,.38]){
    const shin=m.limb([.22,.66,z],[.34,.19,z-.13],.095,pale,{end:.067}).name('ceramic-leg');
    const toe=m.wedge(.18,.18,.35,dockBrass).ground().move(.34,0,z-.06).name('bronze-paw');
    m.mirror('x',m.group(shin,toe));
  }
  const head=m.box(.47,.33,.49,oxide,{bevel:.07}).beside(belly,'front',{y:.10}).sink(.14).name('snout');
  for(const x of [-.24,.24]){
    m.prism(.25,.105,gild,10).turn(70,0,x*90).on(head,{x,z:-.1}).sink(.10).material('metal').name('listening-cup');
    m.ball(.048,0x437361).beside(head,'front',{x:x*.6}).glow().name('lens');
  }
  m.limb([0,.74,-.50],[0,1.00,-.84],.067,dockBrass,{end:.035}).name('spring-tail');
});
export const quill=defineModel('enemy-quill',m=>{
  const torso=m.taper(.19,.30,.67,oxide,6).at(0,1.39,0).name('tripod-housing');
  for(let n=0;n<3;n++){
    const a=n*2*Math.PI/3,x=Math.sin(a),z=Math.cos(a);
    m.limb([x*.13,1.15,z*.13],[x*.47,.51,z*.47],.088,dockBrass).name('upper-strut');
    m.limb([x*.47,.51,z*.47],[x*.58,.074,z*.58],.068,iron).name('lower-strut');
    m.box(.18,.13,.23,coal).ground().move(x*.58,0,z*.58).name('tripod-shoe');
  }
  const rail=m.box(.28,.23,1.09,dockBrass).on(torso).name('quill-track');
  m.prism(.34,.18,dockBrass,12).turn(0,0,90).beside(rail,'left',{z:-.19}).material('metal').name('quill-spool');
  m.box(.17,.055,.034,0xffa64b).beside(rail,'front').glow().name('sight-slit');
});
export const mite=defineModel('enemy-mite',m=>{
  const core=m.ball(.31,oxide).scale(1,.69,1.44).at(0,.32,0).name('enameled-abdomen');
  for(const z of [-.22,0,.22]){
    const shank=m.limb([.19,.33,z],[.39,.22,z+.05],.047,dockBrass).name('bent-leg');
    const hook=m.limb([.39,.22,z+.05],[.45,.035,z+.14],.044,coal,{end:.023}).name('hook-foot');
    m.mirror('x',m.group(shank,hook));
    m.wedge(.11,.19,.17,gild).on(core,{z}).sink(.07).material('metal').name('spine-tooth');
  }
  const face=m.box(.27,.17,.17,tar).beside(core,'front').sink(.08).name('face');
  for(const x of [-.082,.082])m.ball(.033,0xd39a43).beside(face,'front',{x}).glow().name('pin-eye');
  m.all().ground();
});

export const routeRail=defineModel('quay-route-rail',m=>{
  const strip=m.box(.19,.032,1,tar).ground().name('route-strip');
  m.box(.078,.012,1,0x927749).on(strip).name('brass-inlay');
});
export const shiftFlags=[1,2,3,4].map(n=>defineModel('shift-flag-'+n,m=>{
  const base=m.prism(.32,.17,iron,8).ground().name('socket');
  const post=m.prism(.07,2.5,dockBrass,8).on(base).name('standard');
  const flag=m.box(.94,.55,.07,oxide).beside(post,'right',{y:.88}).sink(.03).name('enamel-flag');
  for(let i=0;i<n;i++){
    const x=(i-(n-1)/2)*.21;
    m.wedge(.145,.21,.07,gild).under(flag,{x}).name('shift-notch');
    m.box(.075,.29,.028,pale).beside(flag,'front',{x}).name('shift-bar');
  }
}));
