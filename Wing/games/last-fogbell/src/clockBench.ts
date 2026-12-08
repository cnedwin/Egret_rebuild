import type {Play3DGame} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import {defineModel,worldLook} from './kit/model3d.ts';
import {motherWeight} from './marketModels.ts';

// 湿木桌的窄腰支住旧钟；面盘留盐白，低处留空给唯一那件母摆。
const clockBench=defineModel('bench-clock',m=>{
  const iron=0x29434a,brass=0xb88d52,wood=0x594731,paper=0xe3c98e;
  const leg=m.box(.23,.89,.27,wood).ground().move(1.58,0,.55).name('workbench-leg');
  m.mirror('z',m.group(leg,m.mirror('x',leg)));
  const desk=m.box(3.66,.23,1.59,0x735a3e,{bevel:.07}).on(leg,{x:-1.58,z:-.55}).name('worktop');
  const foot=m.box(2.28,.18,1.02,brass,{bevel:.045}).on(desk).name('clock-plinth');
  const pier=m.box(.21,2.53,.57,iron,{bevel:.025}).on(foot,{x:.89}).name('clock-pier');
  m.mirror('x',pier);
  for(const x of [-.89,.89]){
    const shoe=m.box(.32,.15,.69,brass,{bevel:.025}).on(foot,{x}).name('pier-shoe');
    const strip=m.box(.058,2.20,.045,0x8c754d).on(shoe,{z:.275}).name('brass-inlay');
    for(const y of [-.89,0,.89])m.prism(.044,.03,brass,6).turn(90,0,0).beside(strip,'front',{y}).name('fastener');
  }
  const head=m.box(2.11,.31,.89,iron,{bevel:.065}).on(pier,{x:-.89}).name('clock-cornice');
  const cornice=m.box(2.22,.073,.99,brass,{bevel:.026}).on(head).name('crown-moulding');
  m.box(1.76,.072,.69,iron,{bevel:.02}).on(cornice).name('stepped-crown');
  const dial=m.prism(.86,.20,brass,24).turn(90,0,0).under(head,{z:.32}).sink(.19).name('dial-rim');
  const face=m.prism(.76,.06,paper,24).turn(90,0,0).beside(dial,'front').name('enamel-dial');
  for(let i=0;i<36;i++){
    if(i%3===0)continue;
    const a=i*Math.PI/18;
    m.box(.013,.044,.013,0x8a7754).turn(0,0,-i*10)
      .beside(face,'front',{x:Math.sin(a)*.697,y:Math.cos(a)*.697}).name('minute-graduation');
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    m.box(i%3===0?.048:.028,i%3===0?.16:.095,.027,iron).turn(0,0,-i*30)
      .beside(face,'front',{x:Math.sin(a)*.63,y:Math.cos(a)*.63}).name('hour-index');
  }
  const pin=m.prism(.071,.08,brass,8).turn(90,0,0).beside(face,'front').name('spindle');
  m.box(.06,.45,.03,iron).turn(0,0,38).beside(pin,'front',{x:-.13,y:.16}).name('hour-hand');
  m.box(.036,.61,.03,iron).turn(0,0,-51).beside(pin,'front',{x:.22,y:.18}).name('minute-hand');
  const socket=m.prism(.125,.29,brass,8).under(dial,{z:-.09}).sink(.06).name('suspension');
  m.prism(.091,.19,iron,8).under(socket).name('pinion');
  for(const x of [-.97,0,.97]){
    const drawer=m.box(.83,.28,1.02,wood).under(desk,{x,z:.09}).name('parts-drawer');
    m.box(.25,.06,.08,brass).beside(drawer,'front').name('drawer-pull');
  }
});

const shaft=defineModel('clock-rod',m=>{
  const bar=m.box(.066,.64,.076,0xb9975e).ground().material('metal').name('pendulum-strap');
  m.prism(.10,.08,0xd5ae72,8).turn(90,0,0).on(bar).sink(.08).name('pin-eye');
});

export function drawClockBench(game:Play3DGame,wing:WingContext<Play3DGame>){
  game.follow();
  game.look({background:0x10282b,sky:0xc2d0b3,ground:0x65786d,light:.65,sun:0xffdc99,sunIntensity:1.04,sunFrom:[-4,6,5],fog:.019});
  // The whole look is set here: the street's contrast left on would crush this darker room to black and green.
  worldLook(game,{exposure:1.1,bloom:.19,occlusion:game.app.quality==='low'?0:.19,vignette:.16,contrast:1,saturation:1});
  game.camera.fov=36;game.camera.x=-1.58;game.camera.y=3.55;game.camera.z=7.6;
  game.camera.lookAt(-1.72,1.91,0);
  const [width,height,depth]=clockBench.size;
  const table=wing.slot3d('bench-clock',{width,height,depth,fallback:()=>clockBench.add(game,{})});
  const rod=wing.slot3d('clock-rod',{width:shaft.size[0],height:shaft.size[1],depth:shaft.size[2],fallback:()=>shaft.add(game,{})});
  const heart=wing.slot3d('prop-heart',{width:motherWeight.size[0],height:motherWeight.size[1],depth:motherWeight.size[2],fallback:()=>motherWeight.add(game,{})});
  const floor=game.ground(32,0x29403c,-.015);
  let disposed=false;
  function dispose(){
    if(disposed)return;
    disposed=true;
    for(const body of [table,rod,heart,floor])game.remove(body);
  }
  game.scope.use({dispose});
  // 从钟面的固定轴心计算吊杆脚点与摆坠脚点，替换后的模型同样沿圆弧摆动。
  const update=(installed:boolean,age:number)=>{
    rod.visible=installed;heart.visible=installed;
    if(!installed)return;
    const a=game.reducedMotion?0:Math.sin(age*Math.PI/.8)*.225;
    const pivotY=2.35,rodLength=.61,heartScale=.60,heartRadius=.34*heartScale;
    const dx=Math.sin(a),dy=Math.cos(a);
    rod.rotationZ=heart.rotationZ=a*180/Math.PI;
    rod.x=dx*rodLength;rod.y=pivotY-dy*rodLength;rod.z=.22;
    heart.scale=heartScale;heart.x=dx*(rodLength+heartRadius*1.8);
    heart.y=pivotY-dy*(rodLength+heartRadius*1.8);heart.z=.22;
  };
  update(false,0);
  return Object.assign(update,{dispose});
}
