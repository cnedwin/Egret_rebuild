import { Attribute3D, Bone3D, Mesh3D, Skeleton3D, createGeometry3D, createSdfGeometry3D, sdfSweep, setColor3D, type Geometry3D, type Material3D, type Object3D } from '@egret/3d';
import type { Vec3 } from './kit/model3d.ts';

export type StrandKind = 'silk'|'hair';
/** A loose part of a figure: a band of silk, a cord or a lock of hair. */
export interface Strand {
  kind: StrandKind;
  /** The joint it hangs from. */
  bone: string;
  /** The curve its middle runs along, from the root to the tip. */
  path: Vec3[];
  /** Half its width at each point of the path; 0 ends in a point. */
  width: number[];
  /** Its colours along the path. */
  colors: number[];
  /** Which way its flat side looks at the root. */
  facing: Vec3;
  /** How freely it hangs: 1 flies in the wind, 0 lies still on the body. */
  loose: number;
}
/** A cloth over the shoulders: pleats side by side, each a line of points from the collar to the hem. */
export interface Cape {
  bone: string;
  pleats: Vec3[][];
  /** One colour for the cloth between each pleat and the next. */
  colors: number[];
  /** The colour of the last stretch, the turned hem, between each pleat and the next. */
  hem: number[];
}
/** What each figure wears, written down as its model is carved, and the parts of the model that stand for it there. */
export const strands: Partial<Record<string,{list:Strand[];standIns:Set<string>;cape?:Cape}>> = {};

/**
 * One straight strand of each kind, shaped once with `sdfSweep` and then drawn out along every curve, which takes a
 * few milliseconds where shaping each curve takes a tenth of a second. `thick` is its depth as a share of its width,
 * `cup` how far its middle stands out, `twist` how far it turns over on its way, `links` how many joints bend it.
 */
const KIND = {
  silk:{half:.06,aspect:.5,resolution:30,thick:.075,cup:.13,twist:.95,links:6},
  hair:{half:.1,aspect:.6,resolution:13,thick:.38,cup:.2,twist:0,links:3}
};
const bodies:Partial<Record<StrandKind,Geometry3D>> = {};
function body(kind:StrandKind){
  const {half,aspect,resolution}=KIND[kind];
  return bodies[kind]??=createSdfGeometry3D(sdfSweep([[0,0,0],[0,.5,0],[0,1,0]],half,{aspect,facing:[0,0,1]}),{resolution,occlusion:0});
}

// Read once, since these run for every vertex.
const {abs,cos,exp,floor,hypot,max,min,sin,sqrt}=Math;

/** The wind over the lake, in the world. */
const WIND:Vec3=[.86,.1,-.5];

const minus=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=(v:Vec3):Vec3=>{const k=1/(hypot(v[0],v[1],v[2])||1);return [v[0]*k,v[1]*k,v[2]*k];};
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const smooth=(a:number,b:number,x:number)=>{const t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t);};

const STEPS=10;
type Place={at:Vec3;along:Vec3;out:Vec3;width:number;color:Vec3};
/** The smooth curve through a strand's path as places at equal distances, each with the way its flat side looks. */
function course({path,width,colors,facing}:Strand,count:number):Place[] {
  const tint=colors.map(c=>[...setColor3D(new Float32Array(3),c)] as unknown as Vec3);
  const last=path.length-1,dense:{at:Vec3;step:number}[]=[];
  for(let i=0;i<=last*STEPS;i++){
    const n=min(last-1,floor(i/STEPS)),t=i/STEPS-n;
    const [a,b,c,d]=[path[max(0,n-1)],path[n],path[n+1],path[min(last,n+2)]];
    dense.push({step:n+t,at:[0,1,2].map(k=>.5*(2*b[k]+(c[k]-a[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(3*b[k]-a[k]-3*c[k]+d[k])*t*t*t)) as unknown as Vec3});
  }
  const far=[0];
  for(let i=1;i<dense.length;i++)far.push(far[i-1]+hypot(...minus(dense[i].at,dense[i-1].at)));
  const out:Place[]=[];
  let side=facing;
  for(let n=0,i=1;n<=count;n++){
    const goal=far[far.length-1]*n/count;
    while(i<dense.length-1&&far[i]<goal)i++;
    const t=(goal-far[i-1])/(far[i]-far[i-1]||1),a=dense[i-1],b=dense[i],step=a.step+(b.step-a.step)*t;
    const along=unit(minus(b.at,a.at)),k=min(last-1,floor(step)),f=smooth(0,1,step-k);
    // Carry the flat side along the curve without turning it, so the twist below is the only one.
    side=unit(minus(side,along.map(v=>v*dot(side,along)) as unknown as Vec3));
    const c=step/last*(tint.length-1),j=min(max(0,tint.length-2),floor(c));
    out.push({at:mix(a.at,b.at,t),along,out:side,width:width[k]+(width[k+1]-width[k])*f,color:tint.length>1?mix(tint[j],tint[j+1],c-j):tint[0]});
  }
  return out;
}

const ROWS=48;
/** Every strand of one kind in one skinned geometry, so that they cost one draw. Made once for each kind of figure. */
const woven:Record<string,Geometry3D>={};
function weave(kind:StrandKind,list:Strand[],firstBone:number[]):Geometry3D {
  const {half,aspect,thick,cup,twist,links}=KIND[kind],cloth=body(kind),place=cloth.getAttribute('position')!.data;
  const positions:number[]=[],colors:number[]=[],uvs:number[]=[],indices:number[]=[],joints:number[]=[],weights:number[]=[];
  for(const [n,strand] of list.entries()){
    const rows=course(strand,ROWS),first=positions.length/3,lap=n*2.4,free=strand.loose>0;
    let length=0;
    for(let i=1;i<rows.length;i++)length+=hypot(...minus(rows[i].at,rows[i-1].at));
    for(let v=0;v<place.length;v+=3){
      const y=place[v+1],over=max(0,-y,y-1),rim=max(.4*half,sqrt(max(0,half*half-over*over)));
      const u=max(-1,min(1,place[v]/rim)),deep=place[v+2]/(half*aspect);
      // A band of silk is cut to a swallow tail; a lock of hair ends in a point. The cut starts well before the tip, so
      // that the cloth is drawn back into it without folding over itself.
      const t=max(0,min(1,(y+half)/(1+2*half)))*(kind==='silk'?1-.2*(1-abs(u))*smooth(.5,1+half,y):1);
      const f=t*ROWS,i=min(ROWS-1,floor(f)),a=rows[i],b=rows[i+1],k=f-i;
      const along=unit(mix(a.along,b.along,k)),turn=twist*smooth(0,.35,t)*sin(t*6.6+lap);
      const flat=unit(mix(a.out,b.out,k)),wide=cross(along,flat),w=a.width+(b.width-a.width)*k;
      const out=mix([0,0,0],flat,cos(turn)).map((c,j)=>c+wide[j]*sin(turn)) as unknown as Vec3;
      const across=cross(along,out),lift=w*(deep*thick+cup*(1-u*u)*2-cup),middle=mix(a.at,b.at,k);
      for(let c=0;c<3;c++)positions.push(middle[c]+across[c]*u*w+out[c]*lift);
      // The edges and the underside are darker, so that each band and lock reads on its own.
      // A band is flat, with a crease on each side of its middle.
      const crease=exp(-(((abs(u)-.42)/.1)**2));
      const shade=(kind==='silk'?1-.26*smooth(.84,1,abs(u))-.2*crease:1-.55*smooth(.3,1,abs(u)))*(deep<-.2?.74:1);
      const tint=mix(a.color,b.color,k);
      colors.push(tint[0]*shade,tint[1]*shade,tint[2]*shade);
      uvs.push(n*.37+(u*.5+.5)*(kind==='silk'?.14:.2),t*length*1.4);
      // Each stretch follows its own link and shares its ends with the links beside it.
      const q=t*links,link=min(links-1,floor(q)),share=q-link;
      joints.push(firstBone[n]+(free?link:0),firstBone[n]+(free?max(0,link-1):0),firstBone[n]+(free?min(links-1,link+1):0),0);
      const before=max(0,.5-share),after=max(0,share-.5);
      weights.push(1-before-after,before,after,0);
    }
    for(const i of cloth.index!.data)indices.push(first+i);
  }
  const geometry=createGeometry3D({positions,uvs,colors,indices}).computeNormals();
  geometry.setAttribute('joints',new Attribute3D(new Uint16Array(joints),4));
  geometry.setAttribute('weights',new Attribute3D(new Float32Array(weights),4));
  return geometry;
}

/** The pleats that carry a chain of joints, and the joints of a chain. */
const CAPE={chains:[1,6,10,14,19],links:4,across:3,down:15};
const spline=(p:Vec3[],at:number):Vec3=>{
  const last=p.length-1,n=min(last-1,max(0,floor(at))),t=at-n;
  const a=p[max(0,n-1)],b=p[n],c=p[n+1],d=p[min(last,n+2)];
  return [0,1,2].map(k=>.5*(2*b[k]+(c[k]-a[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(3*b[k]-a[k]-3*c[k]+d[k])*t*t*t)) as unknown as Vec3;
};
/** The cape as rows of places from the collar to the hem, `across` columns to each stretch between two pleats. */
function lay({pleats}:Cape,rows:number[],across:number):Vec3[][] {
  const last=pleats[0].length-1,spans=pleats.length-1;
  return rows.map(v=>{
    const line=pleats.map(p=>spline(p,v*last)),cut=smooth(.72,1,v),shoulder=smooth(.12,.5,v),close=.94+.06*shoulder;
    return Array.from({length:spans*across+1},(_,c)=>{
      const u=c/across,n=min(spans-1,floor(u));
      // The pleats are soft, and the hem keeps its cut points. The collar lies close, under the rolled hood.
      const at=mix(spline(line,u),mix(line[n],line[n+1],u-n),cut);
      return [at[0]*close,at[1]-.012*(1-shoulder),at[2]*close];
    });
  });
}
function drape(cape:Cape):Geometry3D {
  const {chains,links,across,down}=CAPE,positions:number[]=[],normals:number[]=[],colors:number[]=[],uvs:number[]=[],indices:number[]=[],joints:number[]=[],weights:number[]=[];
  const spans=cape.pleats.length-1,edge=1-1/(cape.pleats[0].length-1),paint=new Float32Array(3);
  const rows=Array.from({length:down+3},(_,r)=>r<=down?edge*r/down:edge+(1-edge)*(r-down)/2),places=lay(cape,rows,across);
  const columns=spans*across,lap=places.map(row=>row.map(p=>hypot(p[0],p[2])));
  // Each place once: its face, and how deep it lies between the folds beside it, which shade it.
  const faces=places.map((row,r)=>row.map((_,c)=>unit(cross(minus(row[min(columns,c+1)],row[max(0,c-1)]),
    minus(places[min(rows.length-1,r+1)][c],places[max(0,r-1)][c])))));
  const deep=lap.map(row=>row.map((own,c)=>1-.58*smooth(.002,.05,max(row[max(0,c-across)],row[min(columns,c+across)])-own)));
  // The face, then the lining a finger's width beneath it.
  for(const inside of [0,1])for(let n=0;n<spans;n++)for(const turned of [0,1]){
    const [from,to]=turned?[down,down+2]:[0,down],first=positions.length/3;
    setColor3D(paint,inside||turned?cape.hem[n]:cape.colors[n]);
    for(let r=from;r<=to;r++)for(let c=0;c<=across;c++){
      const column=n*across+c,u=column/across,v=rows[r],at=places[r][column],face=faces[r][column],side=inside?-1:1;
      for(let k=0;k<3;k++){positions.push(at[k]-(inside?.012*face[k]:0));normals.push(side*face[k]);}
      const shade=deep[r][column]*(inside?.6:1);
      colors.push(paint[0]*shade,paint[1]*shade,paint[2]*shade);
      uvs.push(u*.16,v*1.1);
      let i=0;
      while(i<chains.length-2&&u>chains[i+1])i++;
      const a=smooth(0,1,(u-chains[i])/(chains[i+1]-chains[i])),q=v*links,link=min(links-1,floor(q)),share=q-link;
      const next=max(0,min(links-1,share<.5?link-1:link+1)),s=abs(share-.5)*(next===link?0:1);
      joints.push(i*links+link,i*links+next,(i+1)*links+link,(i+1)*links+next);
      weights.push((1-a)*(1-s),(1-a)*s,a*(1-s),a*s);
    }
    for(let r=0;r<to-from;r++)for(let c=0;c<across;c++){
      const a=first+r*(across+1)+c,b=a+1,d=a+across+1,e=d+1;
      indices.push(...(inside?[a,d,b,b,d,e]:[a,b,d,b,e,d]));
    }
  }
  const geometry=createGeometry3D({positions,normals,uvs,colors,indices});
  geometry.setAttribute('joints',new Attribute3D(new Uint16Array(joints),4));
  geometry.setAttribute('weights',new Attribute3D(new Float32Array(weights),4));
  return geometry;
}

type Link={bone:Bone3D;along:Vec3;flat:Vec3;out:Vec3;share:number;pace:number;turn:[number,number,number];speed:[number,number,number]};
export interface HungStrands { meshes:Mesh3D[]; update(dt:number,quiet:boolean):void }

/**
 * Hangs a figure's strands on its joints. `hinge` gives a joint and `at` its place in the model. Each link follows the
 * air that passes it, a little later than the link before, so a turn of the head runs down a band as a wave.
 */
export function hangStrands(figure:string,root:Object3D,hinge:(bone:string)=>Object3D,at:(bone:string)=>readonly number[],
  materials:Record<StrandKind|'cape',Material3D>):HungStrands {
  const chains:{knot:Object3D;links:Link[];phase:number;loose:number;last?:Vec3;moving:[number,number,number]}[]=[],meshes:Mesh3D[]=[];
  const hang=(name:string,bone:string,places:{at:Vec3;out:Vec3}[],loose:number,phase=chains.length*2.1)=>{
    const knot=hinge(bone),count=places.length-1,links:Link[]=[];
    let parent=knot,from=at(bone);
    for(let i=0;i<count;i++){
      const {at:p,out:flat}=places[i],joint=new Bone3D();
      joint.name=figure+'-'+name+'.'+i;
      joint.setPosition(p[0]-from[0],p[1]-from[1],p[2]-from[2]);
      parent.addChild(joint);
      parent=joint;from=p;
      links.push({bone:joint,along:unit(minus(places[i+1].at,p)),flat,out:unit([p[0],0,p[2]]),share:.26+.12*i*6/count,pace:17-9*i/count,turn:[0,0,0],speed:[0,0,0]});
    }
    chains.push({knot,links,phase,loose,moving:[0,0,0]});
    return links.map(link=>link.bone);
  };
  const wear=(name:string,geometry:()=>Geometry3D,material:Material3D,bones:Object3D[])=>{
    const mesh=new Mesh3D(woven[figure+name]??=geometry(),material);
    mesh.name=figure+'-'+name;
    mesh.castShadow=true;mesh.receiveShadow=true;
    root.addChild(mesh);
    root.updateWorldMatrix();
    mesh.bind(new Skeleton3D(bones));
    meshes.push(mesh);
  };
  root.updateWorldMatrix();
  for(const kind of ['silk','hair'] as const){
    const list=(strands[figure]?.list??[]).filter(s=>s.kind===kind),bones:Object3D[]=[],first:number[]=[];
    for(const [n,strand] of list.entries()){
      first.push(bones.length);
      bones.push(...strand.loose?hang(kind+n,strand.bone,course(strand,KIND[kind].links),strand.loose):[hinge(strand.bone)]);
    }
    if(list.length)wear(kind,()=>weave(kind,list,first),materials[kind],bones);
  }
  const cape=strands[figure]?.cape;
  if(cape){
    // Neighbouring chains wave a little after one another, so a gust crosses the cloth.
    const rows=lay(cape,Array.from({length:CAPE.links+1},(_,i)=>i/CAPE.links),1);
    const bones=CAPE.chains.flatMap((u,n)=>hang('cape'+n,cape.bone,rows.map(row=>({at:row[u],out:unit([row[u][0],0,row[u][2]])})),.62,n*.7));
    wear('cape',()=>drape(cape),materials.cape,bones);
  }
  let clock=0;
  return {meshes,update(dt,quiet){
    if(dt<=0)return;
    clock+=dt;
    const calm=quiet?.35:1,span=min(dt,.1),steps=Math.ceil(span*90),h=span/steps,blend=1-exp(-dt*16);
    for(const chain of chains){
      const {knot,links,phase,loose,moving}=chain;
      knot.updateWorldMatrix();
      const m=knot.matrixWorld,now:Vec3=[m[12],m[13],m[14]],before=chain.last??now;
      chain.last=now;
      // A fighter put down somewhere else has not flown there.
      const jumped=hypot(...minus(now,before))>1.1;
      for(let k=0;k<3;k++)moving[k]+=((jumped?0:max(-7,min(7,(now[k]-before[k])/dt)))-moving[k])*blend;
      const scale=1/(hypot(m[0],m[1],m[2])||1);
      const local=(v:Vec3):Vec3=>[(v[0]*m[0]+v[1]*m[1]+v[2]*m[2])*scale,(v[0]*m[4]+v[1]*m[5]+v[2]*m[6])*scale,(v[0]*m[8]+v[1]*m[9]+v[2]*m[10])*scale];
      const gust=1.1*(sin(clock*1.23+phase)+.6*sin(clock*2.71+1));
      const down=local([0,-1,0]),pace=hypot(...moving);
      let air=local([calm*(WIND[0]*gust-moving[0]),calm*(WIND[1]*gust-moving[1]),calm*(WIND[2]*gust-moving[2])]);
      // A band falls as the body leans: only the change of its own weight counts, the rest is in its curve already.
      air=[air[0]+2.6*down[0],air[1]+2.6*(down[1]+1),air[2]+2.6*down[2]];
      const flutter=calm*(1.05+.42*min(4,pace));
      for(const [i,link] of links.entries()){
        const wave=flutter*(.35+.16*i)*sin(clock*(7.4+.5*pace)-i*1.05+phase);
        let felt:Vec3=[air[0]+link.flat[0]*wave,air[1]+link.flat[1]*wave,air[2]+link.flat[2]*wave];
        // The body stops what the wind would press into it.
        const inward=min(0,dot(felt,link.out));
        felt=[felt[0]-.85*inward*link.out[0],felt[1]-.85*inward*link.out[1],felt[2]-.85*inward*link.out[2]];
        const push=cross(link.along,felt),gain=loose*link.share*.34/(1+hypot(...felt)/3.4);
        for(let n=0;n<steps;n++)for(let k=0;k<3;k++){
          link.speed[k]+=h*((push[k]*gain-link.turn[k])*link.pace*link.pace-.72*link.pace*link.speed[k]);
          link.turn[k]+=h*link.speed[k];
        }
        const angle=hypot(...link.turn),turned=min(.42,angle*.5),s=angle>1e-6?sin(turned)/angle:0;
        link.bone.setQuaternion(link.turn[0]*s,link.turn[1]*s,link.turn[2]*s,cos(turned));
      }
    }
  }};
}
