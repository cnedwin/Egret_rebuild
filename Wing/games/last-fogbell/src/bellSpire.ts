import { defineModel, type Vec3 } from './kit/model3d.ts';

// 街景将塔纵向放大 1.22 倍。表盘预先压扁，外缘向天仰，
// 表房坐在敞开的钟室上方，4.59 米处给场景独立驱动的钟槌留空。
export const bellSpire=defineModel('quay-observatory',m=>{
  const slate=0x1c3653, blue=0x376185, teal=0x578394, dark=0x101f38;
  const patina=0xa35231, brass=0xf3b459, pale=0xffe6a7;
  m.prism(1.657,.42,slate,8).ground().name('granite steps');
  m.taper(1.58,1.319,.47,teal,8).at(0,.616,0).name('tide apron');
  m.taper(1.33,1.011,3.32,slate,8).at(0,2.432,0).name('battered masonry');
  m.prism(1.432,.13,patina,8).at(0,.91,0).name('high water mark');
  for(const s of [-1,1])for(const f of [-1,1]){
    m.limb([s*.953,.311,f*.953],[s*.733,4.139,f*.733],.183,blue,{sides:4,end:.137}).name('pier');
    m.box(.281,1.597,.281,teal).at(s*.868,4.914,f*.868).name('belfry post');
    m.box(.396,.229,.396,brass).at(s*.868,5.413,f*.868).name('capital');
  }
  m.lathe([[1.076,3.917],[1.365,4.121],[1.372,4.318],[1.19,4.362]],patina,8)
    .at(0,4.14,0).name('lower cornice');
  m.prism(1.403,.086,brass,8).at(0,4.245,0).name('drip rail');
  m.prism(.143,.43,brass,8).at(0,5.417,0).name('bell hanger');
  m.lathe([[.611,0],[.587,.103],[.433,.226],[.294,.635],[.197,.73]],0xd6893b,12)
    .at(0,4.94,0).material('metal').name('fog bell');
  m.prism(.613,.08,brass,12).at(0,4.622,0).name('bell lip');
  m.prism(.115,.324,dark,6).at(0,4.505,0).name('clapper');
  m.box(2.535,.193,2.535,patina,{bevel:.071}).at(0,5.601,0).name('dial floor');
  m.box(1.763,1.941,1.763,dark,{bevel:.134}).at(0,6.598,0).name('clock chamber');
  m.box(2.533,.16,2.533,brass,{bevel:.049}).at(0,7.545,0).name('lit eave');
  m.box(2.686,.116,2.686,patina,{bevel:.041}).at(0,7.673,0).name('copper flashing');

  for(let q=0;q<4;q++){
    const deg=90*q,sx=Math.sin(q*Math.PI/2),cz=Math.cos(q*Math.PI/2);
    const radial=(x:number,y:number,r:number):Vec3=>[cz*x+sx*r,y,cz*r-sx*x];
    for(const s of [-1,1]){
      const pane:[number,number][]=[[-.154,-1.12],[.154,-1.12],[.154,.901],[0,1.13],[-.154,.901]];
      m.extrude(pane,.082,0xffc774).turn(-5,deg,0).at(...radial(s*.254,2.475,1.101)).glow().name('lantern window');
      m.box(.346,.107,.113,slate).turn(-5,deg,0).at(...radial(s*.254,2.678,1.115)).name('mullion');
    }
    // 钟面独立于雾中金属明暗。四根长刻、八根短刻，双针留开约九十度。
    const a=.229,c=Math.cos(a),s=Math.sin(a),tilt= -a*180/Math.PI;
    const dial=(x:number,y:number,d:number)=>radial(x,6.592+y*c+d*s,1.136+d*c-y*s);
    const disc=(name:string,r:number,d:number,thick:number,color:number)=>
      m.prism(r,thick,color,16).scale(1,1,.842).turn(90+tilt,deg,0).at(...dial(0,0,d)).name(name);
    disc('dial hood',1.239,-.054,.285,slate);
    disc('bronze bezel',1.168,.097,.077,brass);
    disc('inner shadow',1.084,.144,.043,dark);
    disc('illuminated enamel',1.006,.172,.039,pale).glow();
    for(let j=0;j<12;j++){
      const t=j*Math.PI/6,major=j%3===0,r=major?.778:.853;
      m.box(major?.107:.058,major?.216:.104,.036,dark).turn(0,0,-30*j).scale(1,.842,1)
        .turn(tilt,deg,0).at(...dial(Math.sin(t)*r,Math.cos(t)*r*.842,.21)).name('baton');
    }
    m.limb(dial(-.093,-.125,.248),dial(.407,.584,.248),.071,dark,{sides:5,end:.045}).name('minute');
    m.limb(dial(0,0,.247),dial(-.514,.173,.247),.096,dark,{sides:5,end:.054}).name('hour');
    m.prism(.129,.106,patina,8).turn(90+tilt,deg,0).at(...dial(0,0,.291)).name('pin');
  }
  m.lathe([[1.883,0],[1.104,.441],[.681,.952],[.147,1.624]],blue,4).at(0,8.532,0).name('blue tile spire');
  m.prism(.148,.306,brass,8).at(0,9.403,0).name('lantern crown');
  for(const x of [-1,1])for(const z of [-1,1]){
    m.limb([x*1.297,7.724,z*1.297],[x*.768,8.165,z*.768],.055,teal,{sides:4}).name('roof rib');
    m.prism(.177,.302,brass,6).at(x*1.08,7.784,z*1.08).name('acorn');
    m.cone(.216,.529,teal,6).at(x*1.08,8.178,z*1.08).name('pinnacle');
  }
},{budget:3800,shade:.21});
