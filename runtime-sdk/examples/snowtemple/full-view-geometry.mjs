// SPDX-License-Identifier: Apache-2.0
import { createGeometry3D } from '@egret/engine/world3d';

export function readBakedScenery(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vertices = data.getUint32(0, true), count = data.getUint32(4, true);
  if (!vertices || !count || count % 3 || bytes.length !== 8 + vertices * 36 + count * 4)
    throw new RangeError('Invalid yard scenery geometry');
  const positions = new Float32Array(vertices * 3), normals = new Float32Array(vertices * 3);
  const colors = new Float32Array(vertices * 3), indices = new Uint32Array(count);
  let at = 8;
  for (let i = 0; i < vertices; i++) for (const attr of [positions, normals, colors])
    for (let axis = 0; axis < 3; axis++, at += 4) attr[i * 3 + axis] = data.getFloat32(at, true);
  for (let i = 0; i < count; i++, at += 4) indices[i] = data.getUint32(at, true);
  return createGeometry3D({ positions, normals, colors, indices });
}

// Scenery shares the 16 MiB resident budget with five original animated characters. Cluster
// nearby vertices of dense static props; the frozen source and the actors' skinning are untouched.
export function compactScenery(original) {
  const pos = original.getAttribute('position'), normal = original.getAttribute('normal');
  const color = original.getAttribute('color'), indices = original.index.data;
  if (pos.count <= 6000 && indices.length <= 33000) return original;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], pos.data[i * 3 + a]); max[a] = Math.max(max[a], pos.data[i * 3 + a]);
  }
  const extent = Math.max(...max.map((x, a) => x - min[a]));
  for (let resolution = 72; resolution >= 2; resolution = Math.floor(resolution * 0.78)) {
    const ids = new Map(), points = [], remap = new Uint32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const base = i * 3;
      let key = 0;
      for (let a = 0; a < 3; a++)
        key = key * (resolution + 1) + Math.min(resolution, Math.floor((pos.data[base+a]-min[a]) * resolution / extent));
      let id = ids.get(key);
      if (id === undefined) { id = points.length; ids.set(key, id); points.push(new Float64Array(10)); }
      remap[i] = id;
      const point = points[id];
      for (let a = 0; a < 3; a++) {
        point[a] += pos.data[base+a]; point[3+a] += normal.data[base+a]; point[6+a] += color.data[i*color.itemSize+a];
      }
      point[9]++;
    }
    if (points.length > 6000) continue;
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = remap[indices[i]], b = remap[indices[i+1]], c = remap[indices[i+2]];
      if (a !== b && b !== c && a !== c) faces.push(a, b, c);
    }
    if (!faces.length || faces.length > 33000) continue;
    const positions = new Float32Array(points.length * 3), normals = new Float32Array(positions.length);
    const colors = new Float32Array(positions.length);
    points.forEach((p, i) => {
      const len = Math.hypot(p[3], p[4], p[5]);
      for (let a = 0; a < 3; a++) {
        positions[3*i+a] = p[a]/p[9]; normals[3*i+a] = len ? p[3+a]/len : Number(a === 1);
        colors[3*i+a] = p[6+a]/p[9];
      }
    });
    return createGeometry3D({ positions, normals, colors, indices: Uint32Array.from(faces) });
  }
  throw new RangeError('Static SnowTemple prop exceeds its native geometry budget');
}

// Map the original attack's collision dimensions and lock-on to the mobile ground markings.
// The second wheel strike has its own negative preparation clock before contact.
export function attackFootprints(foe,heroRadius) {
  if(!foe.move || (foe.state!=='windup' && foe.state!=='strike')) return [];
  const move=foe.move, margin=heroRadius*0.6;
  const second=foe.state==='strike' && foe.repeat>0;
  const preparation=second?0.45:move.windup*(foe.haste??1);
  const contact=preparation+move.active*0.5;
  const t=foe.state==='windup'?foe.t*(foe.haste??1):preparation+foe.t;
  const progress=Math.max(0,Math.min(1,t/contact)), hard=Boolean(move.unblockable);
  if(move.shape==='disc') return [{kind:'disc',x:foe.aim.x,z:foe.aim.z,yaw:0,
    radius:move.range+margin,arc:Math.PI*2,hard,progress}];
  if(move.shape==='arc') return [{kind:'sector',x:foe.x,z:foe.z,yaw:foe.face,
    radius:move.range+margin,arc:move.arc+0.24,hard,progress}];
  const tail=0.4,length=move.range+tail;
  return (move.shape==='lines'?[-0.42,0,0.42]:[0]).map(offset=>{
    const yaw=foe.face+offset;
    return {kind:'strip',yaw,x:foe.x-tail*Math.sin(yaw),z:foe.z-tail*Math.cos(yaw),
      width:move.width+margin*2,length,hard,progress};
  });
}

const ease = t => t*t*(3-2*t);
const mix = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t);

// The four staged paths in the original main use the same 78% handoff to play.
export function shotCamera(id,k,hero,boss,follow) {
  if(k>=1 || !id) return follow;
  k=Math.max(0,k);
  const at=(a,x,y,z)=>[a.x+x,y,a.z+z];
  let eye,look;
  if(id==='open') {
    const shoulder=at(hero,-3.95,2.68,1.45);
    eye=k<0.58?mix(at(hero,-1.9,2.04,-3.25),shoulder,ease(Math.max(0,(k-0.12)/0.46))):
      mix(shoulder,at(hero,-2.5,4.1,7),ease((k-0.58)/0.42));
    look=mix(at(hero,0,1.53,0),at(hero,0,1.25,-3.5),ease(k));
  } else if(id==='meet') {
    eye=mix(at(boss,4.5,2.9,7.7),at(boss,2.4,2.15,4.3),ease(Math.min(1,k*1.24)));
    look=at(boss,0,1.67,0.15);
  } else if(id==='rage') {
    eye=at(boss,-3+k*2,2.2+k,6.5);look=at(boss,0,1.6,0);
  } else if(id==='end') {
    eye=mix(at(hero,4,3,7),at(hero,10,16,20),ease(k));look=at(hero,0,1.2,-k*6);
  } else return follow;
  const handoff=ease(Math.max(0,(k-0.78)/0.22));
  return {eye:mix(eye,follow.eye,handoff),look:mix(look,follow.look,handoff)};
}

function indexed(positions,indices) {
  const normals=new Float32Array(positions.length);
  for(let i=1;i<normals.length;i+=3)normals[i]=1;
  return createGeometry3D({positions:Float32Array.from(positions),normals,indices:Uint32Array.from(indices)});
}

// Sector edges and strip rails leave snow visible inside the actual hit region.
export function attackOutline(kind,arc=Math.PI*2) {
  const positions=[],indices=[];
  function edge(x,z,xx,zz,thickness) {
    const dx=xx-x,dz=zz-z,len=Math.hypot(dx,dz);
    if(len===0)return;
    const nx=-dz/len*thickness/2,nz=dx/len*thickness/2,base=positions.length/3;
    positions.push(x+nx,0,z+nz,x-nx,0,z-nz,xx+nx,0,zz+nz,xx-nx,0,zz-nz);
    indices.push(base,base+1,base+2,base+1,base+3,base+2);
  }
  if(kind==='strip') {
    // Separate normalized widths keep both rails narrow even on the longest arrow lane.
    edge(-0.46,0,-0.46,1,0.08);edge(0.46,0,0.46,1,0.08);
    edge(-0.50,1,0.50,1,0.009);
  } else {
    const count=Math.ceil(arc*7);
    for(let i=0;i<count;i++){
      const a=(i/count-0.5)*arc,b=((i+1)/count-0.5)*arc;
      edge(Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b),0.044);
    }
    if(kind==='sector')for(const side of [-1,1]){
      const angle=side*arc/2;edge(0,0,Math.sin(angle),Math.cos(angle),0.038);
    }
  }
  return indexed(positions,indices);
}

// Several periodic cells of small indexed flakes share one immutable GPU geometry.
export function snowCell() {
  const positions=[],indices=[];
  const hash=n=>{const value=Math.sin(n*127.1+311.7)*43758.5453;return value-Math.floor(value);};
  for(let i=0;i<90;i++) {
    const x=hash(i*3)*14,y=hash(i*3+1)*8,z=hash(i*3+2)*14,r=0.017+0.008*(i%4);
    const n=positions.length/3;
    positions.push(x-r,y,z,x+r,y,z,x,y+r*1.9,z+r*0.3,x,y-r*1.9,z-r*0.3,x,y,z+r);
    indices.push(n,n+1,n+2,n,n+3,n+1,n,n+4,n+3,n+1,n+3,n+4,n,n+2,n+4,n+1,n+4,n+2);
  }
  return indexed(positions,indices);
}

export function rainSpearShape() {
  const positions=[],indices=[];
  function shaft(y0,y1,r0,r1,sides,depth) {
    const base=positions.length/3;
    for(let i=0;i<sides;i++) {
      const a=i*2*Math.PI/sides,c=Math.cos(a),s=Math.sin(a);
      positions.push(c*r0,y0,s*r0*depth,c*r1,y1,s*r1*depth);
      const j=base+i*2,k=base+(i+1)%sides*2;
      indices.push(j,k,j+1,k,k+1,j+1);
    }
  }
  shaft(0.25,2.4,0.03,0.03,5,1);
  shaft(-0.3,0.25,0.004,0.09,4,0.3);
  return indexed(positions,indices);
}

// A solid opaque landmark may be suppressed only between the lens and the subject's torso.
export function obscuresSubject(prop,subject,eye) {
  const dx=eye[0]-subject.x,dz=eye[2]-subject.z,length2=dx*dx+dz*dz;
  if(length2<0.01)return false;
  const x=prop.x-subject.x,z=prop.z-subject.z,t=(x*dx+z*dz)/length2;
  return t>0 && t<1 && 1.35+(eye[1]-1.35)*t<prop.top &&
    Math.hypot(x-t*dx,z-t*dz)<prop.radius;
}
