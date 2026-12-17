import { Object3D } from '@egret/3d';
import { defineModel } from './kit/model3d.ts';
import { bundle } from './models.ts';
import type { SalvagePose } from './sim/presentation.ts';
import { ease, joint, piping, shell, unit } from './quayForm.ts';

// 潮线以下的布料偏黑褐，迎雨面偏橘红。帽沿、卷口包、摆动的黄领从上方也各占一块。
const rubber=0x11202c, seam=0x54272a, leather=0x713b29, storm=0x263c50;
const red=0xb63418, oil=0xf35817, fold=0xff8525, gold=0xffb635, salt=0xffe3a3;
const blue=0x164368, enamel=0x28759a, brass=0xe9a54a, darkBrass=0x976031;
const both=[-1,1];
const beltY=.81;

const slicker=defineModel('foldlamp-storm-coat',m=>{
  // 后长前短的双层雨摆。左襟向下拖出一角，前面让出蹲下时的膝盖。
  const hem=(i:number,x:number,z:number)=>i>1?0:z*.062+x*.038-.055*Math.max(0,-x-z-.55);
  shell(m,'pitch lining',seam,[[.515,.406,.349,-.032],[.594,.406,.35,-.032],[.79,.334,.28]],14,hem);
  shell(m,'split oilskin',red,[[.554,.421,.354,-.032],[.631,.412,.349,-.033],
    [.819,.341,.272],[.94,.313,.247],[1.15,.344,.241],[1.3,.245,.2]],14,hem);
  shell(m,'storm front',oil,[[.825,.334,.28],[.914,.316,.273],[1.12,.353,.265],[1.29,.296,.216]],12);
  shell(m,'harness',leather,[[.758,.37,.304],[.852,.362,.302]],12);
  m.box(.155,.09,.035,brass,{bevel:.013}).at(.013,.809,.299).name('belt clasp');
  m.limb([-.08,.855,.263],[-.045,1.203,.249],.032,seam,{sides:4}).name('storm placket');
  for(const x of [-.32,.32]){
    m.box(.172,.163,.093,leather,{bevel:.027}).turn(0,x*117,0).at(x*.84,.774,.187).name('belt pouch');
    m.box(.18,.067,.108,darkBrass,{bevel:.018}).turn(0,x*117,0).at(x*.84,.822,.2).name('snap flap');
  }
  const slope=(k:number,x:number,z:number)=>(k<2?1:.25)*(.058*z+.043*x);
  shell(m,'cape shadow',seam,[[1.05,.471,.312],[1.127,.489,.318],[1.352,.248,.221]],14,slope);
  shell(m,'shoulder cape',oil,[[1.08,.49,.321],[1.165,.469,.317],[1.313,.337,.239],[1.368,.24,.203]],14,slope);
  shell(m,'washed seam',fold,[[1.083,.494,.325],[1.116,.493,.325],[1.132,.474,.313]],14,slope);
  for(const s of both){
    // 背架的两条带子越过肩头，落到胸前的黄铜插扣。
    piping(m,'pack yoke',[[s*.193,.86,.208],[s*.25,1.146,.255],[s*.292,1.303,.101],
      [s*.271,1.325,-.095],[s*.202,1.212,-.314]],.049,storm,6);
    m.box(.103,.078,.064,brass,{bevel:.014}).turn(-13,s*21,0).at(s*.228,1.032,.254).name('tensioner');
  }
  m.hull([[-.468,1.115,.08],[-.39,1.235,.109],[-.298,1.284,.045],
    [-.32,1.266,-.171],[-.454,1.133,-.106],[-.395,1.175,-.008]],salt).name('salted shoulder');
  shell(m,'wool collar',gold,[[1.241,.273,.258,.045],[1.315,.38,.321],
    [1.392,.34,.294,.007],[1.448,.285,.242,.01]],12,(_,x,z)=>-.04*x+.035*z);
  m.all().move(0,-beltY,0);
},{shade:.2});

const hood=defineModel('foldlamp-sou-wester',m=>{
  // 檐口前探，蓝玻璃陷在橡胶眼罩中，后脑有一条顺水的压胶接缝。
  shell(m,'oil hood',oil,[[-.105,.228,.231,-.022],[-.03,.326,.298,-.034],
    [.14,.349,.347,-.021],[.313,.322,.354,.014],[.443,.239,.28,.016],
    [.508,.124,.153,.023],[.524,.049,.07,.028]],16);
  shell(m,'nape fold',red,[[-.056,.324,.312,-.044],[.011,.351,.315,-.046],
    [.073,.34,.289,-.06]],12,(_,x,z)=>.053*z-.024*x);
  piping(m,'taped crown',[[0,.024,-.353],[0,.165,-.361],[0,.316,-.33],
    [0,.448,-.247],[0,.518,-.107],[0,.53,.071],[0,.46,.264],[0,.36,.357]],.021,fold);
  shell(m,'mask',rubber,[[-.014,.125,.083,.209],[.076,.23,.134,.191],[.219,.267,.147,.213],
    [.31,.231,.114,.241],[.358,.135,.07,.239]],12);
  for(const s of both){
    const x=s*.122;
    m.prism(.131,.074,darkBrass,12).turn(79,12*s,0).at(x,.203,.327).name('riveted socket');
    m.prism(.113,.061,rubber,12).turn(79,12*s,0).at(x,.211,.354).name('gasket');
    m.dome(.099,0x50d9ff,12).scale(1,.48,1).turn(79,12*s,0).at(x,.218,.392)
      .material('gem').name('blue lens');
    m.limb([x-.048,.247,.413],[x-.008,.278,.407],.013,0xc4ffff).glow().name('rain glint');
  }
  m.prism(.084,.105,storm,10).turn(104,0,0).at(0,.065,.351).name('breather');
  for(let i=-1;i<=1;i++) m.box(.104,.012,.024,brass).turn(14,0,0).at(0,.053+i*.03,.405+i*.007).name('valve');
  const brim=(i:number,x:number,z:number)=>-.061*x*x+.041*z;
  shell(m,'visor shadow',seam,[[.309,.315,.267,.147],[.35,.342,.279,.144]],16,brim);
  shell(m,'peaked brim',fold,[[.337,.353,.294,.147],[.379,.323,.28,.137],[.426,.236,.191,.118]],16,brim);
  piping(m,'flex hose',[[-.091,.046,.336],[-.216,.017,.313],[-.306,.02,.166],
    [-.334,.055,.02],[-.32,.092,-.085]],.044,storm,7);
},{shade:.22});

const pack=defineModel('foldlamp-drawer-frame',m=>{
  // 上部是横卷防雨布，下面才是硬抽屉。铜盘上仰，俯视和标题都能接到光。
  m.box(.534,.621,.232,rubber,{bevel:.054}).at(0,-.181,.038).name('backboard');
  m.box(.613,.484,.343,blue,{bevel:.059}).at(0,-.215,-.062).name('drawer chest');
  m.box(.611,.187,.363,storm,{bevel:.042}).at(0,-.424,-.053).name('kick plate');
  m.box(.451,.116,.052,rubber,{bevel:.017}).at(0,-.421,-.226).name('drawer recess');
  m.box(.173,.055,.056,brass,{bevel:.013}).at(0,-.401,-.26).name('drawer pull');
  const roll=m.lathe([[.12,-.364],[.173,-.322],[.182,-.196],[.185,.17],[.172,.321],[.121,.363]],
    enamel,12).turn(0,0,90).at(0,.033,-.063).name('dry roll');
  for(const s of both){
    m.prism(.107,.033,blue,10).turn(0,0,90).beside(roll,s<0?'left':'right').sink(.009).name('roll end');
    m.prism(.19,.06,leather,12).turn(0,0,90).at(s*.218,.035,-.063).name('lash');
    m.box(.059,.478,.044,leather).at(s*.218,-.206,-.235).name('webbing');
    m.box(.102,.103,.047,brass,{bevel:.012}).at(s*.218,-.161,-.259).name('hasp');
    m.box(.056,.042,.015,seam).at(s*.218,-.166,-.285).name('slot');
    m.box(.128,.11,.109,darkBrass,{bevel:.022}).at(s*.257,-.467,-.182).name('corner shoe');
  }
  m.prism(.15,.079,brass,12).turn(-62,0,0).at(0,-.068,-.235).material('metal').name('survey dial');
  m.prism(.124,.028,0xffce71,12).turn(-62,0,0).at(0,-.046,-.279).name('dial lip');
  m.prism(.094,.019,storm,12).turn(-62,0,0).at(0,-.034,-.302).name('dial');
  m.limb([-.05,-.076,-.336],[.059,.016,-.29],.019,salt,{sides:4,end:.009}).name('needle');
  for(let i=0;i<3;i++){
    const coil=m.lathe([[.087,-.024],[.13,-.024],[.145,0],[.13,.024],[.087,.024]],i===1?darkBrass:brass,10);
    coil.turn(0,0,90).at(.31+i*.038,-.223,-.066).name('hawser coil');
  }
  m.box(.135,.057,.225,leather).at(.351,-.099,-.061).name('rope keeper');
},{shade:.29});

const scarf=defineModel('foldlamp-knot',m=>{
  shell(m,'wind fold',gold,[[-.388,.026,.026,-.316,-.171],[-.286,.113,.032,-.28,-.152],
    [-.16,.106,.053,-.178,-.121],[-.036,.114,.068,-.069,-.056],[.035,.077,.065]],8,
    (_,x)=>.039*x);
  shell(m,'second fold',0xd97720,[[-.286,.025,.012,-.327,-.056],[-.209,.08,.031,-.271,-.046],
    [-.084,.083,.06,-.158,-.046],[.023,.061,.038]],8);
});

const sleeve=defineModel('foldlamp-free-arm',m=>{
  shell(m,'bent sleeve',oil,[[-.555,.093,.086,.151,-.109],[-.455,.119,.104,.106,-.125],
    [-.308,.125,.129,.014,-.13],[-.24,.131,.128,-.029,-.102],[-.08,.147,.133,0,-.049],[.06,.089,.084]]);
  m.limb([-.115,-.477,.12],[-.11,-.554,.15],.115,rubber,{sides:8}).name('rubber cuff');
  m.ball(.111,storm).scale(.84,1.31,.95).at(-.105,-.605,.192).name('gauntlet');
  m.ball(.059,leather,0).at(-.031,-.595,.235).name('thumb');
});

const lightArm=defineModel('foldlamp-hand-lamp',m=>{
  m.limb([0,0,0],[.138,-.287,.039],.143,oil,{sides:8,end:.118}).name('rain sleeve');
  m.ball(.134,red).at(.125,-.268,.051).name('elbow');
  m.limb([.14,-.28,.057],[.067,-.198,.306],.128,fold,{sides:8,end:.089}).name('gauntlet');
  m.limb([.085,-.222,.204],[.067,-.195,.308],.111,rubber,{sides:8}).name('storm cuff');
  m.ball(.113,storm).at(.067,-.196,.326).name('clasp');
  // 折叠灯架从手背抬起，灯口向前，两个折角在帽沿外形成一小段负形。
  for(const x of [-.044,.182]){
    m.limb([x,-.19,.31],[x,-.035,.227],.03,darkBrass,{sides:6}).name('fork');
    m.limb([x,-.035,.227],[x,.011,.364],.031,brass,{sides:6}).name('fold');
  }
  m.prism(.123,.22,rubber,10).turn(90,0,0).at(.071,.002,.345).name('lamp housing');
  m.taper(.117,.158,.153,brass,10).turn(90,0,0).at(.071,.002,.446).name('reflector');
  m.prism(.161,.048,storm,10).turn(90,0,0).at(.071,.002,.526).name('rim');
  m.prism(.133,.041,0xffedac,10).turn(90,0,0).at(.071,.002,.553).glow().name('foldlamp');
  m.box(.16,.049,.113,salt,{bevel:.013}).at(.071,.139,.471).glow().name('upper window');
});

const thigh=defineModel('foldlamp-waders',m=>{
  shell(m,'trouser',storm,[[-.44,.099,.105],[-.36,.138,.143],[-.134,.167,.161],[.04,.123,.122]],10);
});
const boot=defineModel('foldlamp-high-boot',m=>{
  shell(m,'rubber boot',rubber,[[-.405,.112,.117],[-.309,.102,.108],[-.139,.136,.145,-.014],
    [-.042,.135,.127],[.056,.091,.086]],10);
  m.prism(.152,.068,leather,10).at(0,-.097,0).name('boot top');
  m.prism(.148,.026,brass,10).at(0,-.059,0).name('binding');
  m.box(.157,.144,.061,storm,{bevel:.026}).at(0,-.021,.112).name('knee');
});
const sole=defineModel('foldlamp-cleat',m=>{
  shell(m,'toe',storm,[[-.115,.137,.212,.066],[-.051,.146,.227,.072],[.008,.135,.169,.022],[.069,.094,.101]],10);
  shell(m,'tread',rubber,[[-.137,.135,.211,.061],[-.083,.149,.23,.067]],10);
});

function strideLeg(parent:Object3D,s:number){
  const socket=joint(parent,null),upper=joint(socket,thigh);
  const shin=joint(upper,boot,0,-.38),ankle=joint(shin,null,0,-.38),foot=joint(ankle,sole);
  return (height:number,sway:number,side:number,forward:number,rise:number)=>{
    const dx=s*.185+side, dz=s*.055+forward;
    const dy=height-.137-rise, lateral=dx-s*.163-sway;
    const bank=Math.atan2(lateral,dy), down=Math.hypot(dy,lateral);
    const aim=Math.atan2(-dz,down), flex=Math.acos(unit(Math.hypot(down,dz)/.76));
    socket.setPosition(s*.163+sway,height,0);
    socket.setRotation(0,0,bank);
    upper.setRotation(aim-flex,0,0);
    shin.setRotation(2*flex,0,0);
    ankle.setRotation(-aim-flex,0,0);
    foot.setRotation(-forward*rise*6,0,-bank);
  };
}

export interface RainPose {
  dt:number; time:number; across:number; along:number; angle:number; load:number;
  salvage?:SalvagePose; crouch:boolean; roll:number; tow:boolean; lift:number; bob:number; reduced:boolean;
}

// Reuse the strapped ground bundle. Its origin is the sole, so the glove
// carries its middle until the two brass bands seat across the dry roll.
function packCargo(casework:Object3D,free:Object3D){
  const hand=[0,0,0],grip=[-.105,-.605,.192];
  let parcel:Object3D|undefined;
  return (load:number,stow:number,tuck:number)=>{
    if(!load){
      if(parcel)parcel.visible=false;
      return;
    }
    parcel??=joint(casework,bundle);
    parcel.visible=true;
    const size=.73+.26*load,seat=ease((stow-.46)/.23);
    // The soft wrap folds into the frame as the back hits the wet boards.
    parcel.setScale(size,size*(1-.56*tuck),size*(1-.32*tuck));
    if(seat<1){
      free.localToWorld(hand,grip);
      casework.worldToLocal(hand,hand);
    }
    const loose=1-seat;
    parcel.setPosition((hand[0]-.06)*loose-.18*seat,(hand[1]-.21*size)*loose+.19*seat-.20*tuck,
      hand[2]*loose-.19*seat+.13*tuck);
    parcel.setRotation(-.18*seat,.67*loose,-.38*loose-.095*seat);
  };
}

export function makeFoldlamp(){
  const node=new Object3D(),pivot=joint(node,null,0,.87),base=joint(pivot,null,0,-.87);
  const trunk=joint(base,slicker),head=joint(trunk,hood,0,1.324-beltY,.048);
  const casework=joint(trunk,pack),knot=joint(trunk,scarf,-.265,1.32-beltY,-.158);
  const free=joint(trunk,sleeve,-.312,1.179-beltY,.015);
  const lamp=joint(trunk,lightArm,.306,1.164-beltY,.012);
  const left=strideLeg(base,-1),right=strideLeg(base,1);
  const carry=packCargo(casework,free);
  const contact=[0,0,0],point=[0,0,0],elbowAxis=[1,0,0];
  let phase=0,walk=0,lag=0,previous=0,lean=0,lastX=0,lastZ=0;
  let ready=0;
  function pose(p:RainPose){
    const speed=Math.hypot(p.across,p.along), carrying=unit(p.load);
    const tuck=Math.sin(Math.PI*p.roll),active=p.roll===0 && !p.tow && !p.lift;
    const motion=p.reduced?0:1, follow=1-Math.exp(-p.dt*16);
    walk+=((active?unit(speed/2):0)-walk)*follow;
    if(speed>.03){ lastX=p.across/speed; lastZ=p.along/speed; }
    if(active) phase=(phase+p.dt*speed*2*Math.PI/2.02)%(2*Math.PI);
    const turn=p.dt>0?p.angle-previous:0;
    previous=p.angle;
    lag=(lag+Math.atan2(Math.sin(turn),Math.cos(turn)))*Math.exp(-p.dt*9)*motion;
    lag=Math.max(-.43,Math.min(.43,lag));
    lean+=(carrying-lean)*follow;
    const wave=Math.cos(phase),step=Math.sin(phase),breath=Math.sin(p.time*2.24)*motion;
    const {target,search=0,stow=1}=p.salvage??{};
    const brace=p.tow?1:0, lifting=stow<1;
    // Brace first, feel across the pan, then rise into the left shoulder.
    // Pressing search never pre-empts the player's aim or claims the cargo.
    ready+=(Number(!!target && !lifting)-ready)*follow;
    if(ready<.001 || !active)ready=0;
    const probe=p.reduced && search>0 ? 1 : ease(search/.32);
    const sweep=motion*Math.sin(2*Math.PI*search)*probe;
    const lift=ease((stow-.09)/.48),release=ease((stow-.68)/.32);
    const impact=ease((stow-.51)/.16)*(1-ease((stow-.67)/.33));
    const work=lifting?1-lift:Math.max(.28*ready,probe);
    let bearing=0, side=0, forward=0;
    if(target && work){
      // Track the pan until the glove closes. Once lifted, the grip turns
      // with the player, even on an immediate about-face toward the ferry.
      if(!lifting || stow===0){
        const waistHigh=target.kind==='drawer' || target.kind==='strongbox';
        const height=target.kind==='locker' ? 1.16 : waistHigh ? .99 : .51;
        point[0]=target.x;
        point[1]=target.opened ? height*.77 : height;
        point[2]=target.z;
        node.worldToLocal(contact,point);
      }
      const span=Math.max(.4,Math.hypot(contact[0],contact[2]));
      side=contact[0]/span;
      forward=contact[2]/span;
      bearing=Math.atan2(side,Math.max(.32,forward));
    }
    const gait=walk*(p.reduced?.5:1)*(p.crouch?.67:1);
    const travel=wave*gait*.283, pad=.169*gait;
    const y=beltY-.035*lean-.065*(p.crouch?1:0)-.146*work-.102*tuck-.061*brace-.078*impact
      -.039*gait*step*step+.008*breath;
    const sway=.045*gait*step+(.108+.15*side)*work-.058*impact;
    const shift=.21*work*forward;
    // 以腰为翻滚中心。升降和抓缆仍完全交给街景根节点。
    // 帽檐着地时垫肩，背架擦过甲板时压低重心，随后用靴跟接回站姿。
    const brim=ease((p.roll-.23)/.11)*ease((.535-p.roll)/.115);
    const back=ease((p.roll-.516)/.115)*ease((.931-p.roll)/.113);
    pivot.setPosition(0,.87+.119*brim-.213*back,0);
    pivot.setRotation(p.roll*2*Math.PI,0,0);
    base.setPosition(0,-.87-p.bob,0);
    left(y,sway,-lastX*travel,-lastZ*travel-shift,pad*Math.max(0,step)**2+.175*tuck);
    right(y,sway,lastX*travel,lastZ*travel-shift,pad*Math.max(0,-step)**2+.207*tuck);
    const pitch=.061+.121*lean+.096*gait+(.07+.32*forward)*work+.11*Number(p.crouch)+.31*tuck+.13*impact;
    const twist=.85*bearing*work+.13*sweep;
    trunk.setPosition(sway,y,shift);
    trunk.setRotation(pitch,.107*gait*wave-.38*lag+twist,-.067*gait*step+.18*lag-.22*work+.14*impact);
    head.setRotation(-.66*pitch+.45*work+.017*breath,.46*lag-.078*gait*wave+.34*bearing*work,.03*gait*step);
    casework.setPosition(0,1.146-beltY-.033*lean+.026*gait*Math.sin(phase*2-.72)-.105*impact,
      -.322-.025*lean-.055*impact);
    casework.setRotation(-.087-.09*lean+.068*gait*wave+.16*impact,-.27*lag,
      .062*gait*Math.cos(phase-.42)+.19*impact);
    knot.setRotation(.18+.57*gait+.112*breath+.178*gait*wave,-lag,.13*step*gait);
    const swing=-.07+.64*gait*wave-.38*brace-.65*tuck;
    if(work || lifting){
      // Aim the sleeved arm in shoulder space. Leave the legs on their real
      // stride even when the player turns away during the transfer.
      let yaw=0,reach=-1.19;
      if(target && work){
        node.localToWorld(point,contact);
        trunk.worldToLocal(point,point);
        const dx=point[0]-free.position[0],dz=point[2]-free.position[2];
        const span=Math.max(.64,Math.hypot(dx,dz));
        yaw=Math.atan2(dx,dz)+.16+.24*sweep;
        // Take the left arc around the coat for a drawer behind the player.
        if(yaw>Math.PI*.76)yaw-=Math.PI*2;
        reach=-1.26-Math.asin(Math.max(-.82,Math.min(.82,(point[1]-free.position[1])/span)));
      }
      const hook=lifting ? lift*(1-release) : 0;
      const walkBlend=1-work-hook;
      const arc=.32*Math.sin(lift*Math.PI);
      free.setRotation(0,yaw*work-2.93*hook,(-.105-.12*gait)*walkBlend);
      free.rotateOnAxis(elbowAxis,swing*walkBlend+reach*work-1.8*hook-arc);
    }else free.setRotation(swing,0,-.105-.12*gait);
    lamp.setRotation(-.71*pitch+.045*gait*step+.285*work+.56*tuck,-.071*gait*wave-twist,.075);
    const onBack=ease((p.roll-.36)/.14)*ease((.83-p.roll)/.13);
    carry(carrying,stow,onBack);
  }
  return {node,pose};
}
