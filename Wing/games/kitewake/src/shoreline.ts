import {sampleCourse,type Course} from './course.ts';
import type {RaceData} from './defaults.ts';
import {featuresFor,sampleBranch,sampleLake} from './course-features.ts';

export const lakeLevelY=-1.38;

function smoothstep(a:number,b:number,v:number){
  const t=Math.max(0,Math.min(1,(v-a)/Math.max(1e-6,b-a)));
  return t*t*(3-2*t);
}

/** Landscape uses mirrored world X. Carve the channel wider than a terrain cell
 * on both sides so even the highest hairpin leaves open water under the wings. */
export function shoreHeightSampler(course:Course){
  const {ramp,landingStart}=featuresFor(course);
  const channel=[];
  for(let s=ramp-2;s<=landingStart+3;s+=1)channel.push(sampleLake(course,s));
  const halfRoad=course.widthM*.5+2.1;
  return (x:number,z:number)=>{
    let near=course.points[0]!,best=Infinity;
    for(let i=0;i<course.points.length;i+=2){
      const p=course.points[i]!,d=(x+p.x)**2+(z-p.z)**2;
      if(d<best){near=p;best=d;}
    }
    const dist=Math.sqrt(best),outer=(-x-near.x)*near.rx+(z-near.z)*near.rz;
    const sideMix=smoothstep(-halfRoad*.85,halfRoad*.95,outer);
    const away=Math.max(0,dist-halfRoad);
    const waves=.46*Math.sin(x*.078+.3*Math.cos(z*.06))*Math.cos(z*.072)+.22*Math.sin((x-z)*.045);
    const hillRise=smoothstep(1.2,22,away)*(4.8+3.1*Math.sin(z*.052+.8)+1.9*Math.cos(x*.048-.4));
    const seaDrop=smoothstep(26,64,away)*12.5;
    const innerBank=near.y-.52-smoothstep(0,18,Math.max(0,dist-halfRoad*.72))*8.2;
    const outerBank=near.y-.46+hillRise-seaDrop+waves*smoothstep(1.5,14,away);
    const bank=innerBank*(1-sideMix)+outerBank*sideMix;
    let nearest=Infinity;
    for(const p of channel)nearest=Math.min(nearest,(x+p.x)**2+(z-p.z)**2);
    const channelFloor=lakeLevelY-.92+smoothstep(13.4,28,Math.sqrt(nearest))*14.5;
    return Math.min(bank,channelFloor);
  };
}

type Point=[number,number,number];
type Mark=(x:number,z:number,radius:number)=>void;
type Bed=(along:number,across:number,h:number)=>Point;
type Height=(x:number,z:number)=>number;
interface BankMesh {
  triangle(a:Point,b:Point,c:Point,color:number):void;
  quad(a:Point,b:Point,c:Point,d:Point,color:number,end?:number):void;
}

/** Match createRaceWorld's two sets of sites. Stone landings belong to
 * the slope, so replacement buildings still stand at local y=0. */
function landings(mesh:BankMesh,course:Course,height:Height,data:RaceData,room:ReturnType<typeof plantingRoom>,mark:Mark){
  const {id,theme}=course.track;
  function build(station:number,offset:number,angle:number,size:number,kind:string){
    const p=sampleCourse(course,station*course.lengthM,offset);
    room.sites.push({x:-p.x,z:p.z,r:4.12*size});
    mark(-p.x,p.z,3.6*size);
    if(kind!=='dock-house'&&kind!=='shed-silk')return;
    const y=height(-p.x,p.z),yaw=-(p.yaw+angle);
    const u=Math.cos(yaw)*size,v=Math.sin(yaw)*size;
    const at=(x:number,z:number,h:number):Point=>[-p.x+x*u+z*v,y+h*size,p.z+z*u-x*v];
    // A level coping bites into the base. Darker courses below it reach
    // past the lowest corner on the downhill side of each bend.
    function footing(left:number,right:number,back:number,front:number,h:number,step=false){
      const rim=[at(left,front,h),at(right,front,h),at(right,back,h),at(left,back,h)];
      const lip:Point[]=step?rim:rim.map(([x,y,z])=>[x,y-.10*size,z]);
      const bottom=Math.min(rim[0][1],...rim.map(([x,,z])=>height(x,z)))-.48;
      const foot:Point[]=rim.map(([x,,z])=>[x,bottom,z]);
      mesh.quad(rim[0],rim[1],rim[2],rim[3],0xb69873,0x80695d);
      for(let i=0;i<4;i++){
        if(step&&i===2)continue;
        const j=(i+1)%4;
        if(!step)mesh.quad(lip[i],lip[j],rim[j],rim[i],0x70534d,0xbc9165);
        mesh.quad(foot[i],foot[j],lip[j],lip[i],0x233f48,step?0x746052:0x555664);
      }
    }
    const dock=kind==='dock-house',start=dock?2.23:1.79;
    if(dock)footing(-3.47,3.47,-2.23,start,.036);
    else footing(-3.18,3.18,-1.79,start,.036);
    // Follow the existing workshop stair. Stop at grade or before the rail.
    for(let i=0;i<6;i++){
      const run=.39,z=start+run*(i+1),h=.028-.165*i;
      const center=dock?0:.35,w=1.30+.11*i;
      const [x,top,depth]=at(center,z,h);
      const ends=[at(center-w,z,h),at(center+w,z,h)];
      const sill=!dock&&i===0;
      if(!sill&&height(x,depth)>top+.05)break;
      if(ends.some(([a,,b])=>!room.offRoad(a,b,0,sill ? .12 : .55)))break;
      mark(x,depth,w*size);
      footing(center-w,center+w,z-run,z,h,true);
    }
  }
  const landmarks=data.duskSites.filter(site=>site.track===id);
  if(landmarks.length){
    for(const q of landmarks)build(q.station,q.offset,q.angle,q.size,q.site);
    return;
  }
  data.shoreScenery.forEach((q,i)=>{
    if(theme==='hill'&&i%3!==0)return;
    const kind=q.site==='dock'?'dock-house':'shed-silk';
    build(q.station,q.side*q.offset,q.angle,q.size,kind);
    if(theme==='town')build((q.station+.034)%1,q.side*(q.offset+2.3),q.angle,q.size,kind);
  });
}

/** Exclude the whole footprint, even where another reach of the road bends
 * back towards a bank. Keep the wider reflection corridor under the kites. */
function plantingRoom(course:Course){
  const f=featuresFor(course);
  const sites:{x:number;z:number;r:number}[]=[];
  const lanes=course.points.map(p=>({x:-p.x,z:p.z,r:course.widthM*.5+2.3}));
  for(let s=f.branchStart;s<=f.branchEnd;s++){
    const p=sampleBranch(course,s);
    lanes.push({x:-p.x,z:p.z,r:2.3});
  }
  for(let s=f.ramp-28;s<=f.ramp+f.gap+25;s++){
    const p=sampleLake(course,s);
    lanes.push({x:-p.x,z:p.z,r:s>=f.ramp-3&&s<=f.landingStart+4?13.4:5.4});
  }
  const offRoad=(x:number,z:number,r:number,margin=.55)=>Math.max(Math.abs(x),Math.abs(z))+r<165&&
    lanes.every(p=>(p.x-x)**2+(p.z-z)**2>(p.r+r+margin)**2);
  return {offRoad,sites};
}

/** Reed beds and low rows of tea follow the sampled ground. All faces go
 * into the existing static, lit batch once at course construction. */
export function paintShore(mesh:BankMesh,course:Course,height:Height,mark:Mark,data?:RaceData){
  const room=plantingRoom(course);
  if(data)landings(mesh,course,height,data,room,mark);
  const half=course.widthM*.5;
  // Round clusters use a single radius. Contours supply two half-extents.
  function patch(s:number,offset:number,along:number,across=along):Bed|undefined{
    const radius=across===along?along:Math.hypot(along,across);
    const p=sampleCourse(course,s,offset);
    if(!room.offRoad(-p.x,p.z,radius)||height(-p.x,p.z)<lakeLevelY-.32)return;
    // A long tea row can sit behind a shed but must clear its eaves.
    for(const site of room.sites){
      const x=site.x+p.x,z=site.z-p.z;
      const u=Math.max(0,Math.abs(-p.tx*x+p.tz*z)-along);
      const v=Math.max(0,Math.abs(-p.rx*x+p.rz*z)-across);
      if(u*u+v*v<site.r*site.r)return;
    }
    return (u,v,h)=>{
      const x=-p.x-p.tx*u-p.rx*v,z=p.z+p.tz*u+p.rz*v;
      return [x,height(x,z)+h,z];
    };
  }
  // Broad blue-grey faces, a moss cap and a broken ochre lip. Sink the
  // corners individually to meet the bank even on a steep cross-slope.
  function stone(at:Bed,u:number,v:number,r:number,tall:number){
    const base=[at(u-r,v,-.38),at(u-.45*r,v-.72*r,-.42),at(u+r,v-.32*r,-.43),at(u+.38*r,v+.71*r,-.36)];
    const cap=at(u+.03*r,v-.12*r,tall);
    mark(cap[0],cap[2],r);
    if(r<1){
      for(let j=0;j<4;j++)mesh.triangle(base[j],base[(j+1)%4],cap,j%2?0x67816a:0x88785f);
      return;
    }
    const rim=[at(u-.71*r,v,tall*.43),at(u-.36*r,v-.5*r,tall*.84),
      at(u+.61*r,v-.23*r,tall*.60),at(u+.26*r,v+.51*r,tall*.76)];
    for(let j=0;j<4;j++){
      const k=(j+1)%4;
      mesh.quad(base[j],base[k],rim[k],rim[j],0x1d4146,j%2?0x677373:0xa4805f);
      mesh.triangle(rim[j],rim[k],cap,j%2?0x658048:0x95a653);
    }
  }
  for(let i=0;i<28;i++){
    const s=course.lengthM*(i+.39+.29*Math.sin(i*1.7))/28;
    const at=patch(s,half+9.6+(i*7%9),4.45);
    if(!at)continue;
    const h=1.04+.31*(i%4);
    const side=i%2?1:-1;
    stone(at,-1.31*side,.25,2.58,h);
    stone(at,1.81*side,-.66,1.83,h*.63);
    if(i%3)stone(at,-.33,-1.46,.89,h*.45);
  }

  // Offset the windward tips. Keep the ochre seed heads in small groups
  // with long gaps between them, away from the bright directional marks.
  for(let i=0;i<52;i++){
    const inner=i%2===0;
    const s=course.lengthM*(i+.15+.19*Math.sin(7.9*i))/52;
    const at=patch(s,(inner?-1:1)*(half+5.7+(i*7%6)*.52),2.24);
    if(!at)continue;
    const scale=.92+.10*(i%5);
    for(let j=0;j<13;j++){
      const u=(j-6)*.24,v=.38*Math.sin(j*2.4);
      const h=scale*(.55+.12*((j*5+i)%6));
      const bend=.28+Math.sin(j*1.74)*.43;
      const tip=at(u,v,h);
      tip[0]+=bend;
      const base=at(u-.19,v-.08,-.24),edge=at(u+.19,v+.08,-.24);
      mesh.triangle(base,edge,tip,[0x55754b,0x819247,0x416b53,0xae9547][(i+j)%4]!);
      if(j%4===2){
        const [x,y,z]=tip;
        mesh.quad([x-.055,y-.17,z],[x+.06,y-.17,z],[x+.15,y+.21,z-.06],
          [x+.09,y+.31,z-.06],0xb78542,0xffda88);
      }
    }
    stone(at,-1.22,-.24,.89,.55);
    stone(at,1.26,.08,.63,.43);
  }
  // Short, staggered contours give the hills a middle distance. Their ends
  // tuck underground rather than forming a continuous line beside the road.
  for(let i=0;i<18;i++){
    const s=course.lengthM*(i+.88+.055*Math.sin(i*4.5))/18;
    for(let row=0;row<3;row++){
      const length=6+(i*3+row*7)%4;
      const at=patch(s+1.68*row,half+8.76+(i%3)*1.28+row*3.28,length,1.14);
      if(!at)continue;
      const light=[0x9bab53,0xc9af52,0x789c59][(row+i)%3]!;
      const cross=(k:number)=>{
        const u=(k-2)*length*.5,w=Math.sin(k*Math.PI/4);
        const h=w*(1.38+.23*Math.sin(k+i))-.23;
        return [at(u,-1.12,-.38),at(u,-w*.75,h*.73),at(u,.09,h),at(u,w*.90,-.23)];
      };
      let last=cross(0);
      for(let k=1;k<=4;k++){
        const next=cross(k);
        for(let j=0;j<3;j++){
          mesh.quad(last[j],next[j],next[j+1],last[j+1],
            j===0?0x1c4642:j===1?0x477049:light,j===0?0x385d43:j===1?light:0x2a514a);
        }
        last=next;
      }
    }
  }
}
