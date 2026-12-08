import {defineModel} from './kit/model3d.ts';

// 廊市沿用蓝黑湿石与氧化黄铜。褪色帆布压在深色摊位上，白热炉缝只在重甲起势时显眼。
const marketIron=0x354e58, steel=0x516d78, marketTar=0x193639, marketBrass=0xb78d50, linen=0xc49f61, lamp=0xffcf78;
export const mantle=defineModel('enemy-mantle',m=>{
  const boot=m.box(.39,.23,.56,marketTar,{bevel:.05}).ground().move(.25,0,0).name('shoe');
  const knee=m.prism(.16,.44,marketBrass,6).on(boot).sink(.04).name('piston');
  m.mirror('x',m.group(boot,knee));
  const skirt=m.taper(.63,.48,.46,steel,8).at(0,.78,0).name('riveted-skirt');
  const grate=m.prism(.48,.28,linen,8).on(skirt).sink(.03).material('metal').name('under-rim');
  const hood=m.taper(.66,.40,.63,marketIron,8).on(grate).sink(.07).material('metal').name('furnace-hood');
  const top=m.dome(.38,steel,8).on(hood).sink(.08).name('armored-crown');
  m.prism(.12,.15,marketBrass,6).on(top).sink(.05).name('vent');
  const shoulder=m.box(.32,.25,.53,marketBrass,{bevel:.04}).beside(hood,'right',{y:.08}).sink(.09).name('shoulder-hinge');
  const gauntlet=m.box(.31,.49,.47,steel,{bevel:.07}).under(shoulder).sink(.04).name('striking-plate');
  m.mirror('x',m.group(shoulder,gauntlet));
  for(const x of [-.15,.15])m.box(.11,.055,.09,lamp).beside(hood,'front',{x}).sink(.09).glow().name('slit-eye');
});
export const reedGun=defineModel('gun-reed',m=>{
  const grip=m.box(.10,.19,.13,marketTar).ground().name('grip');
  const seat=m.box(.20,.13,.35,marketIron).on(grip).name('spring-seat');
  for(const x of [-.06,.06])m.prism(.048,.46,marketBrass,8).turn(90,0,0).beside(seat,'front',{x}).sink(.05).name('shuttle');
  m.wedge(.13,.13,.24,linen).beside(seat,'back').name('stock');
});
export const dialGun=defineModel('gun-dial',m=>{
  const stock=m.box(.14,.18,.25,marketTar,{bevel:.03}).ground().name('stock');
  const drum=m.prism(.15,.33,marketBrass,10).turn(90,0,0).on(stock,{z:.13}).sink(.03).name('index-drum');
  const tube=m.prism(.075,.56,steel,8).turn(90,0,0).beside(drum,'front').name('long-tube');
  m.prism(.10,.10,marketBrass,8).turn(90,0,0).beside(tube,'front').name('band');
});
export const marketPaving=defineModel('ground-arcade',m=>{
  const base=m.box(8,.15,8,marketTar).ground().name('grouted-bed');
  const slate=[0x465d60,0x556c6c,0x3b5356,0x4a6262];
  for(let row=0;row<8;row++){
    const edges=row%2?[-4,-3,-1,1,3,4]:[-4,-2,0,2,4];
    for(let i=1;i<edges.length;i++)
      m.box(edges[i]-edges[i-1]-.025,.045,.973,slate[(row*3+i)%4]).on(base,{x:(edges[i]+edges[i-1])/2,z:row-3.5}).name('long-stone');
  }
  m.box(.035,.054,7.97,marketBrass).on(base).material('metal').name('drain-seam');
});
// 炉庭从成排炉板的接缝、吊轨及铆头辨认方向；大片深铁压低，磨亮的轨脊接住手电。
export const foundryPaving=defineModel('ground-foundry',m=>{
  const bed=m.box(8,.15,8,0x233334).ground().name('ash-bed');
  const plates=[0x475754,0x56675f,0x506159,0x435550];
  for(let row=0;row<4;row++)for(let col=0;col<4;col++){
    const plate=m.box(1.97,.046,1.966,plates[(col*3+row)%4]).on(bed,{x:col*2-3,z:row*2-3}).name('cast-panel');
    for(const side of [-1,1])m.prism(.047,.02,steel,6).on(plate,{x:side*.79,z:side*.78}).name('rivet');
  }
  const vent=m.box(1.48,.064,.65,0x182b2e).on(bed,{x:2.88,z:1}).name('inspection-grate');
  for(let i=0;i<7;i++)m.box(.08,.022,.59,0x8c927d).on(vent,{x:(i-3)*.19}).material('metal').name('grate-rib');
  for(const x of [-1,1])m.box(.082,.068,8,0x9b8b68).on(bed,{x}).material('metal').name('trolley-rail');
});
export const marketHouses=Object.fromEntries(['cloth','arcade','sign','tax'].map(kind=>[kind,defineModel('landmark-'+kind,m=>{
  const base=m.box(6,.38,3.8,marketIron,{bevel:.08}).ground().name('stone-foot');
  const slab=m.box(5.8,1.05,2.7,marketTar).on(base,{z:-.35}).name('counter');
  for(const x of [-2.65,0,2.65])m.box(.24,2.85,.27,marketBrass).on(base,{x,z:1.42}).name('canopy-post');
  const roof=m.box(6.16,.29,4.05,kind==='arcade'?steel:marketBrass,{bevel:.06}).on(base).move(0,2.84,0).name('lintel');
  if(kind==='cloth'){
    for(let i=0;i<8;i++)m.box(.74,.64+(i%3)*.13,.13,i%2?linen:0x658781).under(roof,{x:(i-3.5)*.75,z:1.93}).name('cloth-valance');
    for(let i=0;i<4;i++)m.prism(.19,1.45,i%2?linen:steel,8).turn(0,0,90).on(slab,{x:(i-1.5)*1.38}).name('fabric-roll');
  }else if(kind==='arcade'){
    for(const x of [-1.36,1.36])m.prism(.97,.24,marketIron,8).turn(90,0,0).under(roof,{x,z:1.44}).sink(.79).name('arch-medallion');
  }else if(kind==='sign'){
    for(let i=0;i<5;i++)m.box(.88,.73,.12,i%2?linen:marketBrass).turn(i%2?18:-15,0,0).under(roof,{x:(i-2)*1.08,z:1.72}).name('turning-sign');
  }else{
    for(let i=0;i<9;i++)m.box(.09,1.65,.1,marketBrass).on(slab,{x:(i-4)*.58,z:1.04}).material('metal').name('tax-grille');
    m.prism(.48,.11,linen,10).on(slab,{z:1.18}).name('weighing-pan');
  }
})]));

export const warden=defineModel('enemy-warden',m=>{
  const foot=m.box(.5,.46,.71,marketIron,{bevel:.06}).ground().move(-.39,0,0).name('clock-foot');
  const shin=m.box(.31,.52,.40,marketBrass).on(foot).name('clock-leg');
  m.mirror('x',m.group(foot,shin));
  const frame=m.box(1.44,.35,.77,marketIron,{bevel:.07}).on(shin,{x:.39}).name('crossbar');
  for(const x of [-.55,.55])m.box(.24,1.22,.45,steel).on(frame,{x}).name('clock-upright');
  const crown=m.box(1.45,.31,.77,marketBrass,{bevel:.09}).on(frame).move(0,1.22,0).name('crown');
  const rod=m.box(.10,.71,.16,marketBrass).under(crown,{z:.18}).name('rod');
  m.prism(.33,.24,linen,10).turn(90,0,0).under(rod).sink(.08).name('swing-weight');
  for(const x of [-.24,.24])m.box(.15,.08,.09,lamp).beside(crown,'front',{x}).name('ember-eye');
});

// 铸铜盘与背扣是独立实物，解扣后司摆身上的暖光随之消失。
export const motherWeight=defineModel('prop-heart',m=>{
  const disk=m.prism(.34,.16,marketBrass,10).turn(90,0,0).ground().material('metal').name('cast-weight');
  const face=m.prism(.25,.05,linen,10).turn(90,0,0).beside(disk,'back').glow().name('face');
  m.box(.08,.3,.04,marketTar).beside(face,'back').name('index');
  m.box(.12,.22,.12,steel).on(disk).name('catch');
});

export const foundryHouses=Object.fromEntries(['coal','hoist','measure','cradle'].map(kind=>[kind,defineModel('landmark-'+kind,m=>{
  const foot=m.box(6,.42,3.8,marketIron,{bevel:.09}).ground().name('stone-bed');
  if(kind==='coal'){
    const kiln=m.prism(1.29,2.07,marketTar,8).on(foot).name('coal-furnace');
    m.prism(.49,1.35,marketBrass,8).on(kiln).name('flue');
    for(const x of [-.48,0,.48])m.box(.24,.41,.13,lamp).beside(kiln,'front',{x}).sink(.1).name('fire-grate');
  }else if(kind==='hoist'||kind==='cradle'){
    for(const x of [-2.25,2.25])m.box(.36,2.85,.67,steel).on(foot,{x}).name('iron-post');
    const lintel=m.box(5.35,.35,.79,marketBrass).on(foot).move(0,2.85,0).material('metal').name('crossbeam');
    const line=m.box(.12,.94,.14,marketBrass).under(lintel).name('hanger');
    if(kind==='hoist')m.prism(.82,1.22,marketTar,8).under(line).name('hanging-crucible');
    else{
      m.box(1.08,.22,.29,linen).under(line).name('empty-fork');
      m.box(3.45,.68,1.54,steel,{bevel:.09}).on(foot,{z:.41}).name('repair-bed');
    }
  }else{
    const hall=m.box(5.4,1.64,3.15,marketTar).on(foot).name('gauge-room');
    m.box(5.85,.24,3.55,steel).on(hall).name('roof');
    for(const x of [-1.61,0,1.61])m.prism(.44,.19,linen,12).turn(90,0,0).beside(hall,'front',{x}).name('dial');
  }
})]));
