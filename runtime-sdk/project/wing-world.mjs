// SPDX-License-Identifier: Apache-2.0
import {TextureStreamingSettings3D, createPostProcessSettings3D, createPortableWorld3D} from '@egret/native-world3d';
import {createNativeWorldPageRegistry} from '@egret/native-world-pages';
import {Attribute3D, createPlainMass3D, createUnlitMaterial3D, CubeTexture3D, frustumIntersectsSphere, Geometry3D,
  GpuParticles3D, HdrCubeTexture3D, InstancedMesh3D, isBuiltinWaterMaterial3D, isTexturePixels3D, Light3D, Lod3D,
  MassInstances3D, mat4Invert, Mesh3D, RenderTarget3D, SkinnedInstancedMesh3D, Terrain3D, Texture3D, Trail3D,
  VolumetricFog3D, Water3D,
  srgbToLinear} from '@egret/engine/world3d';

import {wingWorldOptions} from './wing-profile.mjs';
import {createWingPalette} from './wing-palette.mjs';
import {createWingTextures} from './wing-textures.mjs';
import {createWingParticles} from './wing-particles.mjs';

// The encoder refuses a whole frame when one value, material or object lies outside its packet. On a phone that is a
// dead game, while a browser draws the same scene. Everything below brings ordinary scene content inside those bounds
// for one encoding: the closest look the packet can carry, or nothing in place of that one object. Each substitution
// that changes the picture is told once through report(). The encoder itself stays strict.

// These bounds repeat the encoder's own. Exported games copy the Wing modules without the encoder's source, so this
// module cannot import them.
const MIB = 1024*1024, GEOMETRY_BYTES = 16*MIB, SEGMENT_BYTES = 2*MIB-32;
const JOINTS = 56, GROUP_ROWS = 16384, DIRECT_POINTS = 8, TILED_POINTS = 256, WATERS = 8, THIN_GLASS = 256;
const FRAME = {bytes:64*MIB, geometries:128, segments:128, draws:4096, groups:64, rows:24576, billboards:2048,
  placedImages:1024};
const PAGES = 95;

// NaN, or a value that is not a number at all, takes the fallback.
const clamp = (value,low,high,fallback=low) =>
  typeof value !== 'number' || Number.isNaN(value) ? fallback : Math.max(low,Math.min(high,value));
const within = (values,low,high) => values.every(value=>value>=low && value<=high);
const bounded = (values,low,high) => Float32Array.from(values,value=>clamp(value,low,high));
const finite = values => values.every(Number.isFinite);
// Asked for every object on every frame, so it is one sum. A value that is not finite leaves NaN as the difference.
function placed({matrixWorld:m}) {
  const sum = m[0]+m[1]+m[2]+m[3]+m[4]+m[5]+m[6]+m[7]+m[8]+m[9]+m[10]+m[11]+m[12]+m[13]+m[14]+m[15];
  return sum-sum===0;
}
// The packet carries the place of every bone times its inverse bind matrix. Numbers this large are broken as well,
// since their product may not be finite.
function moderate(values) {
  let sum = 0;
  for (let i=0; i<values.length; i++) sum+=values[i]*values[i];
  return sum<1e36;
}
// The meshes of one figure share a skeleton, and it is looked at once.
function posed({skeleton,bindMatrix},poses) {
  if (!poses.has(skeleton)) poses.set(skeleton,moderate(skeleton.inverseBindMatrices) &&
    skeleton.bones.every(bone=>moderate(bone.matrixWorld)));
  return poses.get(skeleton) && moderate(bindMatrix);
}
const slotsOf = node => Array.isArray(node.material) ? node.material : [node.material];

// The chain of the browser draws these from its own buffers. Here the picture is shown without them.
const SCREEN_EFFECTS = ['reflections','autoExposure','lut','motionBlur'];
function postSettings(renderer, automaticBloom, report) {
  const p = renderer.postProcess;
  const without = (feature,name) => {
    report(name);
    renderer.info.features[feature] = 'unavailable';
  };
  for (const name of SCREEN_EFFECTS) if (p[name]?.enabled) without(name,'screen-effect-left-out');
  if (p.enabled) for (const pass of p.passes) if (pass.enabled) without('pass:'+pass.key,'screen-effect-left-out');
  // The browser gathers frames in buffers of its own. Here each frame is shown by itself.
  if (p.temporal?.enabled) without('temporal','temporal-as-single-frames');
  // The player sizes the picture of the world by itself.
  if (p.enabled && p.renderScale < 1) without('renderScale','render-scale-as-full');
  const limit = (value,low,high,fallback) => {
    const result = clamp(value,low,high,fallback);
    if (result !== value) report('normalized-post-settings');
    return result;
  };
  const effects = p.enabled ? {
    brightness:limit(p.brightness,0,4,1), contrast:limit(p.contrast,0,2,1), saturation:limit(p.saturation,0,2,1),
    vignette:limit(p.vignette,0,1,0), fxaa: Boolean(p.fxaa),
    ...(p.bloom && {bloom: {
      threshold:limit(p.bloomThreshold,0,16,1), knee:limit(p.bloomKnee,0,1,.5),
      intensity:limit(p.bloomIntensity,0,4,.2),
      ...(!automaticBloom && {levels:Math.round(clamp(p.bloomLevels,1,6,4))})
    }}),
    ...(p.ssao && {ssao: {radius:limit(p.ssaoRadius,.001,64,.5), intensity:limit(p.ssaoIntensity,0,4,1),
      bias:limit(p.ssaoBias,0,1,.025)}})
  } : {};
  return {exposure:limit(renderer.exposure,.25,4,1), ...effects};
}

// Work with borrowed authoring resources only for the duration of synchronous
// encoding. Game updates, restarts, retained geometry replay and failed frames
// never observe a rewritten shader, shadow setting or animation source.
function borrowed(callback) {
  const changes = [], cleanup = [];
  const set = (item,key,value) => {
    if (item[key] === value) return;
    changes.push([item,key,item[key],Object.hasOwn(item,key)]);
    item[key] = value;
  };
  try { return callback(set,cleanup); }
  finally {
    for (const release of cleanup) release();
    for (let i = changes.length-1; i >= 0; i--) {
      const [item,key,value,own] = changes[i];
      // A method or accessor of the class goes back to the class, not onto the object.
      if (own || !Object.hasOwn(item,key)) item[key] = value; else delete item[key];
    }
  }
}

// An object the packet cannot carry wears a material that is never drawn. It keeps its place in the scene, and its
// children are drawn.
const nothing = createUnlitMaterial3D({name:'native-left-out'});
nothing.visible = false;
// The renderer counts the corners of every shape in the scene, drawn or not. One with damaged data throws there until
// it is mended, so an empty shape stands in for it while the frame is encoded.
const hollow = new Geometry3D();
function standIn(node,set) {
  try { void node.geometry.drawCount; }
  catch (error) {
    if (error?.code !== 'WORLD3D_INPUT_INVALID') throw error;
    set(node,'geometry',hollow);
  }
}
function leaveOut(node,set) {
  set(node,'material',nothing);
  set(node,'castShadow',false);
  // Building the vertices of an object with a broken place fails as the drawing does.
  if (node.beforeRender) set(node,'beforeRender',undefined);
  // The encoder checks the rows of every instance group in the scene, drawn or not.
  if (node instanceof InstancedMesh3D) set(node,'count',0);
  standIn(node,set);
}

// Ribbons and particles turn to the camera in their own space. Without depth, or with a broken place, there is none.
const flattened = node => !placed(node) || !mat4Invert(new Float32Array(16),node.matrixWorld);

// What the encoder draws of a scene for one camera.
function inView(mesh,camera) {
  if (!(mesh.layers&camera.layerMask)) return false;
  const sphere = mesh.worldBoundingSphere;
  return !mesh.frustumCulled || sphere[3]<0 || frustumIntersectsSphere(camera.frustum,sphere);
}

// The rows a browser draws: count read as a whole number from 0 to the capacity, and no more than both streams hold.
function activeRows({count,capacity,instanceMatrices:matrices,instanceColors:colors,instanceColorSize:size}) {
  const held = Math.min(Math.floor(matrices.length/16),colors ? Math.floor(colors.length/size) : Infinity);
  return count>0 ? Math.min(Math.trunc(count),capacity,held) : 0;
}

// One authored material may dress objects that need different substitutions: a map on a mesh without texture
// coordinates, or glass on an instance group. Each need gets a private copy, refreshed from the authored material on
// every frame, so an edit by the game reaches it and its identity stays stable for batching.
function createVariants() {
  const copies = new WeakMap();
  return (material,need) => {
    let needs = copies.get(material);
    if (!needs) copies.set(material,needs=new Map());
    let copy = needs.get(need);
    if (!copy) needs.set(need,copy=material.clone());
    for (const key of Object.keys(material)) {
      if (key === 'id') continue;
      const value = material[key];
      if (value instanceof Float32Array && copy[key] instanceof Float32Array && copy[key] !== value) copy[key].set(value);
      else copy[key] = value;
    }
    return copy;
  };
}

// Native triangle packets require indices, normals and plain 32-bit streams. Keep the geometry ID stable between
// frames, sharing authored buffers wherever the packet can read them as they are.
const streams = [['position',3],['normal',3],['uv',2],['color',0],['joints',4],['weights',4]];
const packetBytes = geometry => 12+68*geometry.vertexCount+4*(geometry.index?.count ?? 0);

function geometryAdapter(report) {
  const plans = new WeakMap(), morphs = new WeakMap(), flips = new WeakMap(), splits = new WeakMap();
  const poses = new WeakMap(), colors = new WeakMap(), plain = new WeakMap(), rigs = new WeakMap(), bare = new WeakMap();
  const sides = new WeakMap();
  // Copies whose normals were computed here, because the authored geometry has none.
  const derived = new WeakSet();

  function colorAttribute(source,gain) {
    const attr = source.getAttribute('color');
    if (!attr || attr.itemSize<3 || attr.count !== source.vertexCount) return;
    const old = colors.get(attr);
    if (old?.version === attr.version && old.gain===gain) return old.result;
    let result = attr;
    if (gain>1 || attr.data.some(n => !(n >= 0 && n <= 1))) {
      report('normalized-vertex-color');
      const scale = attr.normalized && attr.data instanceof Uint8Array ? 255 :
        attr.normalized && attr.data instanceof Uint16Array ? 65535 : 1;
      result = old && old.result!==attr && old.result.data.length===attr.data.length
        ? old.result : new Attribute3D(new Float32Array(attr.data.length),attr.itemSize);
      for (let i=0; i<attr.data.length; i++) {
        const divisor=scale*(i%attr.itemSize===3 ? 1 : gain);
        result.data[i]=clamp(attr.data[i]/divisor,0,1);
      }
      result.touch();
    }
    colors.set(attr,{version:attr.version,gain,result});
    return result;
  }

  // Quantized exports store small integers. Undefined means the stream cannot be used: absent, of another width or of
  // another length than the positions.
  function numbers(source,name,size) {
    const attr = source.getAttribute(name);
    if (!attr || attr.itemSize !== size || attr.count !== source.vertexCount) return;
    let held = plain.get(attr);
    if (held?.version === attr.version) return held;
    const {data} = attr, high = name==='weights' ? 1 : Infinity, low = name==='weights' ? 0 : -Infinity;
    const divisor = !attr.normalized ? 1 : data instanceof Int8Array ? 127 : data instanceof Uint8Array ? 255 :
      data instanceof Int16Array ? 32767 : data instanceof Uint16Array ? 65535 : 1;
    let broken = false, usable = data instanceof Float32Array;
    for (let i=0; i<data.length; i++) {
      if (!Number.isFinite(data[i])) {broken=true;usable=false;}
      else if (data[i]<low || data[i]>high) usable=false;
    }
    let result = attr;
    if (!usable) {
      result = held && held.result!==attr && held.result.data.length===data.length
        ? held.result : new Attribute3D(new Float32Array(data.length),size);
      for (let i=0; i<data.length; i++)
        result.data[i] = Number.isFinite(data[i]) ? clamp(data[i]/divisor,low,high) : 0;
      // A triangle without area often divides its normal by zero. Any direction serves it.
      if (name==='normal' && broken) for (let i=0; i<data.length; i+=3)
        if (!finite(data.subarray(i,i+3))) result.data.set([0,1,0],i);
      result.touch();
    }
    plain.set(attr,held={version:attr.version,result,broken});
    return held;
  }

  // Joint numbers are bytes on the wire. A vertex may name any joint for a weight of zero.
  function jointAttributes(source) {
    const weights = numbers(source,'weights',4)?.result, joints = source.getAttribute('joints');
    if (!weights || joints?.itemSize !== 4 || joints.count !== source.vertexCount) return;
    let held = rigs.get(joints);
    if (held?.version === joints.version && held.weights === weights && held.revision === weights.version) return held;
    const used = new Set(), data = new Uint16Array(joints.data.length);
    let same = true;
    for (let i=0; i<data.length; i++) {
      const joint = joints.data[i];
      if (weights.data[i] && Number.isInteger(joint) && joint>=0 && joint<65536) used.add(data[i]=joint);
      else if (joint !== 0) same = false;
    }
    held = {version:joints.version,weights,revision:weights.version,joints:same ? joints : new Attribute3D(data,4),
      active:used.size,highest:Math.max(-1,...used)};
    rigs.set(joints,held);
    return held;
  }

  function sync(copy,name,attr) {
    if (copy.getAttribute(name) === attr) return;
    if (attr) copy.setAttribute(name,attr); else copy.removeAttribute(name);
  }

  // A replaced index starts again at the first version, so the stream itself counts as well.
  const sameIndex = (held,index) => held && held.index === index && held.revision === index?.version;
  const unchanged = (held,source,gain) => held && held.gain===gain && held.layout===source.layoutVersion &&
    sameIndex(held,source.index) && held.streams.every(([attr,version])=>attr.version===version);

  // Whether authored tangents point the green of a normal map against the texture coordinates, as those of a glTF file
  // do. The native shader knows only the coordinates, so the material has to say it. Most of up to 2000 triangles decide.
  function against(source) {
    const tangent = source.getAttribute('tangent'), normal = source.getAttribute('normal');
    const position = source.getAttribute('position'), uv = source.getAttribute('uv');
    if (tangent?.itemSize !== 4 || !position || !uv) return false;
    const held = sides.get(source);
    if (held?.layout === source.layoutVersion && held.version === tangent.version && held.revision === uv.version &&
        held.lit === normal?.version && held.dealt === source.index?.version && (held.votes || held.moved === position.version)) return held.votes<0;
    const p = position.data, n = normal?.data, t = tangent.data, c = uv.data, index = source.index?.data;
    const corners = index ? index.length : position.count, step = 3*Math.max(1,Math.ceil(corners/6000));
    let votes = 0;
    for (let at=0; at+2<corners; at+=step) {
      const [i,j,k] = index ? index.subarray(at,at+3) : [at,at+1,at+2];
      const u1 = c[2*j]-c[2*i], v1 = c[2*j+1]-c[2*i+1], u2 = c[2*k]-c[2*i], v2 = c[2*k+1]-c[2*i+1];
      const area = u1*v2-u2*v1;
      if (!area) continue;
      // The direction of growing v along the triangle, and the bitangent at its first corner. Without normals the
      // face has its own.
      const [ax,ay,az] = [0,1,2].map(a=>p[3*j+a]-p[3*i+a]), [bx,by,bz] = [0,1,2].map(a=>p[3*k+a]-p[3*i+a]);
      const down = [bx*u1-ax*u2,by*u1-ay*u2,bz*u1-az*u2].map(value=>value*Math.sign(area));
      const [nx,ny,nz] = n ? n.subarray(3*i,3*i+3) : [ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx];
      const [tx,ty,tz,w] = t.subarray(4*i,4*i+4);
      const along = (ny*tz-nz*ty)*down[0]+(nz*tx-nx*tz)*down[1]+(nx*ty-ny*tx)*down[2];
      votes += Math.sign(along)*(w<0 ? -1 : 1) || 0;
    }
    // Positions that move keep the answer. One that no triangle gave is asked for again when they do.
    sides.set(source,{layout:source.layoutVersion,version:tangent.version,revision:uv.version,lit:normal?.version,
      dealt:source.index?.version,moved:position.version,votes});
    return votes<0;
  }

  // The authored geometry itself when the packet can read it, otherwise a private view of it. Undefined when its
  // positions or indices cannot be drawn anywhere.
  function plan(source,gain) {
    const held = plans.get(source);
    if (unchanged(held,source,gain)) return held.geometry;
    const next = {gain,layout:source.layoutVersion,index:source.index,revision:source.index?.version,own:held?.own,
      streams:[...source.attributes.values()].map(attr=>[attr,attr.version])};
    plans.set(source,next);
    return next.geometry=view(source,gain,held,next);
  }

  function view(source,gain,held,next) {
    const count = source.vertexCount, position = numbers(source,'position',3);
    const wanted = {position:position?.broken ? undefined : position?.result};
    const index = source.index?.data;
    let highest = sameIndex(held,source.index) ? held.highest ?? -1 : -1;
    if (index && highest<0) for (const value of index) if (value>highest) highest=value;
    next.highest = highest;
    const length = index ? index.length : count, whole = length-length%3;
    if (!wanted.position || highest>=count || count<3 || !whole) return;
    wanted.normal = numbers(source,'normal',3)?.result;
    wanted.uv = numbers(source,'uv',2)?.result;
    wanted.color = colorAttribute(source,gain);
    const rig = jointAttributes(source);
    if (rig) {wanted.joints=rig.joints;wanted.weights=rig.weights;}
    // Tangents never cross the wire: the native shader takes the direction of the texture coordinates instead.
    if (index && whole===length && wanted.normal && !source.getAttribute('tangent') &&
        streams.every(([name])=>source.getAttribute(name) === wanted[name])) return source;
    // One copy serves for good, since a phone holds a limited count of numbers. It notes what it wears once it is whole:
    // the engine can refuse it half way, and the authored geometry can be drawn in between with another index.
    const own = next.own ??= {copy:new Geometry3D()}, {copy} = own;
    const moved = own.position !== wanted.position || own.moved !== wanted.position.version;
    const reindexed = !sameIndex(own,source.index);
    if (copy.index && copy.vertexCount !== count) copy.setIndex(undefined);
    for (const [name] of streams) if (name !== 'normal') sync(copy,name,wanted[name]);
    if (reindexed || copy.index?.count !== whole) {
      copy.setIndex(index ? whole===length ? index : index.subarray(0,whole) :
        (count>65535 ? new Uint32Array(whole) : new Uint16Array(whole)).map((_,i)=>i));
    }
    if (moved) copy.invalidateBounds();
    if (wanted.normal) {sync(copy,'normal',wanted.normal);derived.delete(copy);}
    else if (moved || reindexed || !derived.has(copy)) {copy.computeNormals();derived.add(copy);}
    Object.assign(own,{index:source.index,revision:source.index?.version,position:wanted.position,moved:wanted.position.version});
    return copy;
  }

  // Each mesh of a morphing geometry has its own weights, so its shape belongs to the mesh.
  function morph(mesh,base,targets) {
    let held = morphs.get(mesh);
    if (!held || held.base !== base || held.targets !== targets || held.geometry.vertexCount !== base.vertexCount)
      morphs.set(mesh,held={base,targets,geometry:new Geometry3D(),weights:[],versions:[]});
    const {geometry} = held, position = base.getAttribute('position'), normal = base.getAttribute('normal');
    for (const [name] of streams) if (name !== 'position' && name !== 'normal') sync(geometry,name,base.getAttribute(name));
    const weights = targets.map((_,i)=>Number.isFinite(mesh.morphWeights[i]) ? mesh.morphWeights[i] : 0);
    const versions = [position.version,normal.version,base.index.version,base.layoutVersion];
    if (versions.every((value,i)=>value===held.versions[i]) && weights.every((value,i)=>value===held.weights[i]))
      return geometry;
    const fresh = held.versions[2] !== versions[2] || held.versions[3] !== versions[3];
    // A shape that the engine refuses on the way is not done, and is tried again in the next frame.
    held.versions=[];
    for (const [name,rest] of [['position',position],['normal',normal]]) {
      const attr = held[name] ??= new Attribute3D(new Float32Array(rest.data.length),3);
      sync(geometry,name,attr);
      attr.data.set(rest.data);
      for (let i=0; i<targets.length; i++) {
        const delta = targets[i][name], weight = weights[i];
        if (weight && delta) for (let j=0; j<delta.length; j++) attr.data[j] += weight * delta[j];
      }
      attr.touch();
    }
    if (fresh || !geometry.index) geometry.setIndex(base.index.data);
    geometry.invalidateBounds();
    if (derived.has(base)) {
      geometry.computeNormals();
      derived.add(geometry);
    } else derived.delete(geometry);
    held.versions=versions;held.weights=weights;
    return geometry;
  }

  // The far faces of a solid, as an outline shell or a sky dome shows them. Turning every triangle over makes them
  // front faces, and authored normals keep the direction the browser shades them with. Derived normals face the viewer.
  function flip(source) {
    let held = flips.get(source);
    if (!held) flips.set(source,held={geometry:new Geometry3D()});
    const {geometry} = held, {index} = source, position = source.getAttribute('position');
    if (geometry.index && geometry.vertexCount !== position.count) geometry.setIndex(undefined);
    for (const [name] of streams) if (name !== 'normal') sync(geometry,name,source.getAttribute(name));
    let normal = source.getAttribute('normal');
    if (derived.has(source)) {
      let turned = held.turned;
      if (turned?.source !== normal || turned.version !== normal.version)
        held.turned = turned = {source:normal,version:normal.version,
          result:new Attribute3D(Float32Array.from(normal.data,value=>-value),3)};
      normal = turned.result;
    }
    sync(geometry,'normal',normal);
    if (!sameIndex(held,index) || !geometry.index) {
      const turned = index.data.slice();
      for (let i=0; i<turned.length; i+=3) {turned[i]=index.data[i+1];turned[i+1]=index.data[i];}
      geometry.setIndex(turned);
      held.index=index;held.revision=index.version;
    }
    if (held.moved !== position.version) {geometry.invalidateBounds();held.moved=position.version;}
    return geometry;
  }

  // The packet reads joint numbers on every mesh. Without a skeleton they mean nothing, and large ones do not fit.
  function rigid(source) {
    let held = bare.get(source);
    if (!held) bare.set(source,held={copy:new Geometry3D()});
    const {copy} = held, {index} = source, position = source.getAttribute('position');
    if (copy.index && copy.vertexCount !== position.count) copy.setIndex(undefined);
    for (const name of ['position','normal','uv','color']) sync(copy,name,source.getAttribute(name));
    if (!sameIndex(held,index) || !copy.index) copy.setIndex(index.data);
    if (held.moved !== position.version) copy.invalidateBounds();
    Object.assign(held,{index,revision:index.version,moved:position.version});
    if (derived.has(source)) derived.add(copy); else derived.delete(copy);
    return copy;
  }

  // One packet draw has one material, 56 joints and 16 MiB. Triangles that need more are dealt into pieces, each with
  // only its own vertices. Undefined means the geometry is one piece already.
  function split(geometry,groups,bones) {
    const rig = bones>JOINTS && jointAttributes(geometry), crowded = rig?.active>JOINTS ? rig : undefined;
    const heavy = packetBytes(geometry)>GEOMETRY_BYTES;
    if (!groups.length && !heavy && !crowded) return;
    const {index} = geometry, key = Boolean(crowded)+groups.map(g=>[g.start,g.count,g.slot].join(':')).join();
    // Meshes that share a shape can divide it differently.
    let kinds = splits.get(geometry);
    if (!kinds) splits.set(geometry,kinds=new Map());
    let held = kinds.get(key);
    if (!sameIndex(held,index) || held.count !== geometry.vertexCount || held.crowded !== crowded) {
      // A shape whose groups change all the time keeps only its latest divisions.
      if (kinds.size>=16) kinds.clear();
      held = {index,revision:index.version,count:geometry.vertexCount,crowded,
        pieces:deal(geometry,groups,heavy,crowded)};
      kinds.set(key,held);
    }
    const {pieces} = held;
    if (pieces.length===1 && pieces[0].whole) return pieces;
    for (const piece of pieces) {
      let moved = false;
      for (const [name] of streams) {
        const attr = geometry.getAttribute(name), old = piece.streams[name];
        if (!attr) {sync(piece.geometry,name,undefined);piece.streams[name]=undefined;continue;}
        if (old?.source === attr && old.version === attr.version) continue;
        const size = attr.itemSize, length = piece.vertices.length*size;
        const kept = old?.result.itemSize === size && old.result.data.constructor === attr.data.constructor;
        const result = kept ? old.result : new Attribute3D(new attr.data.constructor(length),size,attr.normalized);
        piece.vertices.forEach((vertex,row)=>{
          for (let i=0; i<size; i++) result.data[row*size+i]=attr.data[vertex*size+i];
        });
        result.touch();
        sync(piece.geometry,name,result);
        piece.streams[name]={source:attr,version:attr.version,result};
        moved ||= name==='position';
      }
      if (!piece.geometry.index) piece.geometry.setIndex(piece.indices);
      if (moved) {
        piece.geometry.invalidateBounds();
        // A posed piece can leave its place at rest by as much as the whole object can.
        if (piece.streams.weights) piece.geometry.boundingSphere.set(geometry.boundingSphere);
      }
      if (derived.has(geometry)) derived.add(piece.geometry); else derived.delete(piece.geometry);
    }
    return pieces;
  }

  function deal(geometry,groups,heavy,rig) {
    const index = geometry.index.data, pieces = [];
    // Three new vertices and three indices are the most a triangle can add.
    const most = heavy ? 3*Math.floor((GEOMETRY_BYTES-12)/(3*68+3*4)) : Infinity;
    const none = [];
    const fits = (piece,slot,used) => {
      if (piece.slot !== slot || piece.corners.length>=most) return false;
      let size = piece.joints.size;
      for (const joint of used) if (!piece.joints.has(joint)) size++;
      return size<=JOINTS;
    };
    for (const {start,count,slot} of groups.length ? groups : [{start:0,count:index.length,slot:0}]) {
      let piece;
      const end = Math.min(index.length,start+count);
      for (let at=Math.max(0,start); at+2<end; at+=3) {
        const used = rig ? new Set() : none;
        if (rig) for (let corner=0; corner<3; corner++) for (let i=0; i<4; i++) {
          const row = 4*index[at+corner]+i;
          if (rig.weights.data[row]) used.add(rig.joints.data[row]);
        }
        if (!piece || !fits(piece,slot,used)) piece = pieces.find(item=>fits(item,slot,used));
        if (!piece) pieces.push(piece={slot,corners:[],joints:new Set(),streams:{},geometry:new Geometry3D()});
        for (const joint of used) piece.joints.add(joint);
        piece.corners.push(index[at],index[at+1],index[at+2]);
      }
    }
    // A crowded rig is never whole: vertices that no triangle has can name the joints that are too many.
    if (!rig && pieces.length===1 && pieces[0].corners.length===index.length) return [{slot:pieces[0].slot,whole:true}];
    const rows = new Uint32Array(geometry.vertexCount);
    for (const piece of pieces) {
      const vertices = [];
      piece.indices = Uint32Array.from(piece.corners,vertex=>rows[vertex] ? rows[vertex]-1 : (rows[vertex]=vertices.push(vertex))-1);
      if (vertices.length<65536) piece.indices = Uint16Array.from(piece.indices);
      for (const vertex of vertices) rows[vertex]=0;
      piece.vertices = Uint32Array.from(vertices);
      delete piece.corners;
      delete piece.joints;
    }
    // A slot can have nothing but triangles without area, and the packet takes no shape with fewer than three vertices.
    return pieces.filter(piece=>piece.vertices.length>2);
  }

  // A crowd plays its clips from a texture the native packet does not have. It stands in the first pose of its first
  // clip, which is nearer to the game than the rest pose with stretched arms.
  function pose({geometry:source,animations}) {
    const base = plan(source,1), rig = base && jointAttributes(source);
    if (!rig) return base;
    if (!poses.has(animations)) poses.set(animations,new WeakMap());
    const held = poses.get(animations).get(source);
    const position = base.getAttribute('position'), normal = base.getAttribute('normal');
    const seen = [base,base.layoutVersion,position,position.version,normal,normal.version,base.index.version,rig,...source.groups];
    if (held?.seen.length === seen.length && held.seen.every((value,i)=>value===seen[i])) return held.geometry;
    // Frame zero holds the turning points of the bones. Poses start at frame one, and every texture has that frame.
    const {data,stride,boneCount,clips} = animations, frame = 16*stride*(clips[0]?.start ?? 1);
    const points = new Float32Array(position.data.length), normals = new Float32Array(normal.data.length);
    for (let v=0; v<position.count; v++) for (let i=0; i<4; i++) {
      const weight = rig.weights.data[4*v+i], joint = rig.joints.data[4*v+i], at = frame+16*joint;
      if (!weight || joint>=boneCount) continue;
      const [x,y,z] = position.data.subarray(3*v,3*v+3), [nx,ny,nz] = normal.data.subarray(3*v,3*v+3);
      for (let k=0; k<3; k++) {
        points[3*v+k] += weight*(data[at+k]*x+data[at+4+k]*y+data[at+8+k]*z+data[at+12+k]);
        normals[3*v+k] += weight*(data[at+k]*nx+data[at+4+k]*ny+data[at+8+k]*nz);
      }
    }
    const geometry = held?.geometry ?? new Geometry3D();
    geometry.setIndex(undefined);
    geometry.setAttribute('position',new Attribute3D(points,3));
    geometry.setAttribute('normal',new Attribute3D(normals,3));
    for (const name of ['uv','color']) sync(geometry,name,base.getAttribute(name));
    geometry.setIndex(base.index.data);
    geometry.clearGroups();
    for (const group of source.groups) geometry.addGroup(group.start,group.count,group.materialIndex);
    poses.get(animations).set(source,{seen,geometry});
    return geometry;
  }

  return {
    flip, rigid, split, pose, against, rig:jointAttributes,
    // Undefined when the mesh has nothing a browser could draw correctly either.
    of(mesh,gain=1) {
      const source = mesh.geometry, targets = source.morphTargets;
      const base = plan(source,gain);
      return base && targets.length ? morph(mesh,base,targets) : base;
    }
  };
}

const imageSlots = ['map','emissiveMap','normalMap','metallicRoughnessMap','occlusionMap'];
const wraps = ['repeat','clamp','mirror'], filters = ['linear','nearest'];

// Images reach the packet as plain upright pixels, sampled through one transform per material. This runs before the
// pages are captured and again before the frame is encoded, so both see the same images.
function textureAdapter(report) {
  const views = new WeakMap(), upright = new WeakMap(), means = new WeakMap();
  const pixels = source => isTexturePixels3D(source) && Number.isInteger(source.width) && Number.isInteger(source.height) &&
    within([source.width,source.height],1,8192) && source.data.byteLength === source.width*source.height*4;
  const readable = texture => texture instanceof Texture3D && !texture.isDisposed && pixels(texture.source);

  // The average of an image in linear light, and of its alpha. A disc leaves out the corners a matcap never shows.
  function mean(texture,disc=false,image=texture.source) {
    const {version,colorSpace} = texture, held = means.get(texture);
    if (held?.version === version && held.disc === disc && held.image === image) return held.value;
    const {width,height,data} = image, value = [0,0,0,0];
    let count = 0;
    for (let y=.5; y<32; y++) for (let x=.5; x<32; x++) {
      if (disc && Math.hypot(x-16,y-16)>16) continue;
      const at = 4*(Math.floor(y*height/32)*width+Math.floor(x*width/32));
      for (let k=0; k<4; k++) {
        const level = data[at+k]/255;
        value[k] += k<3 && colorSpace==='srgb' ? srgbToLinear(level) : level;
      }
      count++;
    }
    for (let k=0; k<4; k++) value[k]/=count;
    means.set(texture,{version,disc,image,value});
    return value;
  }

  function turned(texture) {
    const {source,version} = texture, {width,height,data} = source;
    let held = upright.get(texture);
    if (held?.source === source && held.version === version) return held.image;
    const image = held?.image.width===width && held.image.height===height ? held.image :
      {width,height,data:new Uint8Array(data.length)};
    for (let y=0; y<height; y++) image.data.set(data.subarray(4*width*y,4*width*(y+1)),4*width*(height-1-y));
    upright.set(texture,held={source,version,image});
    return image;
  }

  // The base map places every image of a material, as it does in the browser, so other images carry no place of their
  // own. A texture that is fit already stays itself, and any other gets a view that shares its pixels. A ground layer is
  // placed by its material, which then owns the view.
  function plain(texture,place,owner=texture) {
    const known = (value,values) => values.includes(value) ? value : values[0];
    const wanted = {wrapS:known(texture.wrapS,wraps),wrapT:known(texture.wrapT,wraps),mipmaps:Boolean(texture.mipmaps),
      magFilter:known(texture.magFilter,filters),minFilter:known(texture.minFilter,filters),flipY:false,channel:0};
    const smooth = wanted.mipmaps && wanted.magFilter==='linear' && wanted.minFilter==='linear';
    wanted.anisotropy = smooth ? Math.round(clamp(texture.anisotropy,1,16)) : 1;
    if (place && !finite([place.rotation,...place.offset,...place.repeat])) place = undefined;
    if ((place === texture || !texture.hasTransform) && Object.keys(wanted).every(key=>wanted[key]===texture[key]) &&
        (!place || place === texture)) return texture;
    const source = texture.flipY ? turned(texture) : texture.source;
    const kind = place ? 'base' : 'data';
    let kinds = views.get(owner);
    if (!kinds) views.set(owner,kinds={});
    let held = kinds[kind];
    if (held?.view.source !== source) held=kinds[kind]={view:new Texture3D(source),version:texture.version};
    const {view} = held;
    if (held.version !== texture.version) {view.touch();held.version=texture.version;}
    Object.assign(view,wanted,{name:texture.name,colorSpace:texture.colorSpace,rotation:place?.rotation ?? 0});
    view.offset.set(place?.offset ?? [0,0]);
    view.repeat.set(place?.repeat ?? [1,1]);
    return view;
  }

  function drop(m,key,set) {
    set(m,key,undefined);
    // Without its image an emissive color would light the whole surface.
    if (key==='emissiveMap') set(m,'emissiveIntensity',0);
  }

  function images(m,second,set) {
    const glow = m.emissive.some(value=>value>0) && m.emissiveIntensity>0;
    if (m.shading === 'matcap') {
      // The image holds a painted light. Its average keeps the tone: part as glow, for a scene without lights, and
      // part as a surface the scene's own lights give a shape.
      report('matcap-as-lit-color');
      const tint = readable(m.emissiveMap) ? mean(m.emissiveMap,true) : [1,1,1];
      const color = Float32Array.from(m.color,(value,i)=>clamp(value*tint[i],0,1));
      for (const [key,value] of Object.entries({shading:'standard',color:color.map(value=>.6*value),
        emissive:color.map(value=>.4*value),emissiveIntensity:1,emissiveMap:m.map,roughness:.6,metallic:0,
        occlusionMap:undefined,lightMap:undefined,clearcoat:0,sheen:0,transmission:0})) set(m,key,value);
    } else if (m.shading === 'unlit') {
      // The browser ignores these on an unlit surface.
      for (const key of ['normalMap','occlusionMap','lightMap']) set(m,key,undefined);
      if (!glow) set(m,'emissiveMap',undefined);
      else if (m.emissiveMap && m.color.some(value=>value>0)) {
        // The surface and its glow share one image on the wire. The glow keeps its average.
        if (readable(m.emissiveMap)) {
          const light = mean(m.emissiveMap);
          set(m,'emissive',m.emissive.map((value,i)=>value*light[i]));
          set(m,'emissiveMap',undefined);
        }
      }
    }
    if (m.shading !== 'standard') set(m,'metallicRoughnessMap',undefined);
    if (m.lightMap) {
      // Baked light becomes an even share of the surface color, so a scene lit only by it does not turn black.
      report('light-map-as-glow');
      if (readable(m.lightMap) && !glow) {
        const light = mean(m.lightMap), share = clamp(m.lightMapIntensity,0,64,1)*(1-clamp(m.metallic,0,1));
        set(m,'emissive',Float32Array.from(m.color,(value,i)=>clamp(value*light[i]*share,0,16)));
        set(m,'emissiveIntensity',1);
        set(m,'emissiveMap',m.map);
      }
      set(m,'lightMap',undefined);
    }
    if (m.splat) {
      // One layer keeps its detail: the one that covers the most ground. The color of all of them stays in its tint.
      report('ground-layers-as-one');
      const {weights,layers,repeat} = m.splat, share = readable(weights) ? mean(weights) : [1,0,0,0];
      const known = layers.map((layer,i)=>readable(layer) ? {layer,i,share:share[i],tint:mean(layer)} : undefined)
        .filter(Boolean).sort((a,b)=>b.share-a.share);
      if (known.length) {
        const total = known.reduce((sum,{share})=>sum+share,0) || 1, [{layer,i,tint}] = known;
        const all = [0,1,2].map(k=>known.reduce((sum,item)=>sum+item.share*item.tint[k],0)/total);
        const scale = m.map ? all : all.map((value,k)=>clamp(value/Math.max(.001,tint[k]),0,4));
        set(m,'color',Float32Array.from(m.color,(value,k)=>value*scale[k]));
        if (!m.map) set(m,'map',plain(layer,{rotation:0,offset:[0,0],repeat:[repeat[i] ?? 1,repeat[i] ?? 1]},m));
      }
      set(m,'splat',undefined);
    }
    for (const key of imageSlots) {
      const texture = m[key];
      if (!texture) set(m,key,undefined);
      else if (!readable(texture)) {report('image-left-out');drop(m,key,set);}
      else if (second && texture.channel===1 && (key==='occlusionMap' || key==='emissiveMap')) {
        report('second-uv-image-left-out');
        drop(m,key,set);
      } else set(m,key,plain(texture,key==='map' ? texture : undefined));
    }
  }

  // The sky and the environment light share one cube on the wire.
  function sky(scene,set) {
    const fit = cube => cube instanceof CubeTexture3D && !cube.isDisposed && !cube.flipY &&
      cube.faces.every(face=>pixels(face) && face.width===face.height && face.width===cube.faces[0].width) &&
      cube.faces[0].width<=1024 && Number.isInteger(Math.log2(cube.faces[0].width));
    // The device keeps eight bits a color. A sky with more has such a copy of itself.
    for (const key of ['environment','background']) if (scene[key] instanceof HdrCubeTexture3D && !scene[key].isDisposed) {
      report('bright-sky-in-eight-bits');
      set(scene,key,scene[key].eightBit);
    }
    // Light and reflection probes leave the plain light of the sky, which the scene has in any case.
    const probes = scene.indirectLight;
    if (probes && probes.enabled && (probes.volumes.length || probes.reflectionProbes.length))
      report('light-probes-as-ambient');
    if (scene.environment && !fit(scene.environment)) {
      report('environment-left-out');
      set(scene,'environment',undefined);
    }
    const {background} = scene;
    if (background && !Array.isArray(background) && background !== scene.environment) {
      if (scene.environment) {
        report('one-sky-image');
        set(scene,'background',scene.environment);
      } else if (fit(background)) {
        // The cube is only seen. It must not light the scene as well.
        set(scene,'environment',background);
        set(scene,'environmentIntensity',0);
      } else {
        report('sky-as-flat-color');
        const face = background.faces?.[4];
        set(scene,'background',pixels(face) ? mean(background,false,face).slice(0,3) : undefined);
      }
    }
    if (!scene.environment) set(scene,'environment',undefined);
    if (!scene.background) set(scene,'background',undefined);
    const cube = scene.environment;
    if (cube) for (const [key,value] of [['wrapS','clamp'],['wrapT','clamp'],['anisotropy',1],['channel',0]]) set(cube,key,value);
  }

  // The world owns a fixed number of pages. Past it, images that carry the least of a look go first.
  function budget(materials,limit,set) {
    const pages = [new Map(),new Map()], order = [...imageSlots].reverse();
    for (const material of materials) for (const key of imageSlots) {
      const texture = material[key];
      if (!texture) continue;
      const list = pages[Number(texture.colorSpace==='linear' && (key==='map' || key==='emissiveMap'))];
      let page = list.get(texture.source);
      if (!page) list.set(texture.source,page={worth:0,uses:[]});
      page.worth = Math.max(page.worth,order.indexOf(key));
      page.uses.push([material,key]);
    }
    const all = [...pages[0].values(),...pages[1].values()];
    if (all.length<=limit) return;
    report('image-limit');
    all.sort((a,b)=>b.worth-a.worth);
    for (const {uses} of all.slice(limit)) for (const [material,key] of uses) drop(material,key,set);
  }

  return {plain, prepare(scene,set) {
    const materials = new Set(), second = new Set(), override = scene.overrideMaterial;
    const covers = override && !override.isDisposed;
    scene.traverse(node=>{
      if (!(node instanceof Mesh3D)) return;
      // A disposed material draws nothing in the browser. An override dresses every mesh whose own material shows.
      const shown = m => m.isDisposed ? nothing : covers && m.visible ? override : m;
      let {material} = node;
      if (!Array.isArray(material)) set(node,'material',material=shown(material));
      else if (material.some(m=>shown(m)!==m)) set(node,'material',material=material.map(shown));
      const twice = node.geometry.getAttribute('uv1') !== undefined;
      for (const m of Array.isArray(material) ? material : [material]) {
        materials.add(m);
        if (twice) second.add(m);
      }
    });
    set(scene,'overrideMaterial',undefined);
    for (const material of materials) images(material,second.has(material),set);
    sky(scene,set);
    budget(materials,PAGES-(scene.environment ? 6 : 0),set);
    return materials;
  }};
}

// Glass reads the finished opaque picture through one thin pane. A thicker volume keeps its color and loses the bend
// of its refraction. What the pane cannot carry becomes a tinted, partly transparent surface.
function glass(m,thin,set,report) {
  const travelled = m.attenuationDistance>0 ? clamp(m.thickness,0,1e4)/m.attenuationDistance : 0;
  const tint = Float32Array.from(m.color,(value,i)=>clamp(value*Math.max(.0001,m.attenuationColor[i])**travelled,0,1));
  const through = clamp(m.transmission,0,1)*(1-clamp(m.metallic,0,1)), opacity = m.alphaMode==='blend' ? m.opacity : 1;
  const pane = thin && through>=.0001;
  if (!pane) report('glass-as-opacity');
  else if (m.thickness || travelled || m.metallic || m.normalMap || m.metallicRoughnessMap || m.occlusionMap ||
    m.reflectionMap || m.softness) report('glass-as-thin');
  const light = (tint[0]+tint[1]+tint[2])/3;
  const changes = {color:tint,alphaMode:'blend',depthWrite:false,blending:'normal',softness:0,reflectionMap:undefined,
    thickness:0,attenuationDistance:Infinity,attenuationColor:new Float32Array([1,1,1]),transmission:pane ? through : 0,
    opacity:pane ? opacity : opacity*clamp(1-.8*through*light,.2,1),
    ...(pane && {metallic:0,ior:clamp(m.ior,1,3,1.5),normalMap:undefined,metallicRoughnessMap:undefined,occlusionMap:undefined})};
  for (const key of Object.keys(changes)) set(m,key,changes[key]);
}

const ranges = [['roughness',0,1,1],['metallic',0,1,0],['opacity',0,1,1],['alphaCutoff',0,1e6,.5],
  ['occlusionStrength',0,1,1],['environmentIntensity',0,16,1],['normalScale',-1e4,1e4,1],['emissiveIntensity',0,1e6,1],
  ['shininess',0,1e6,30],['reflectionStrength',0,1,1],['reflectionDistortion',0,.25,.02]];
function adaptRanges(m,set,report) {
  for (const [key,low,high,fallback] of ranges) {
    const value = m[key];
    if (value>=low && value<=high && typeof value === 'number') continue;
    report(key === 'roughness' ? 'normalized-roughness' : 'normalized-material');
    set(m,key,clamp(value,low,high,fallback));
  }
  for (const key of ['color','emissive']) if (!within(m[key],0,1e6)) {
    report('normalized-material');
    set(m,key,bounded(m[key],0,1e6));
  }
}

// Everything of a material that does not depend on the mesh wearing it. The packet has two shadings: a rough or glossy
// standard surface and an unlit one.
function adaptMaterial(m,set,report,{known,plain,thin,afterWater}) {
  const lit = m.shading !== 'unlit', standard = m.shading === 'standard';
  adaptRanges(m,set,report);
  if (isBuiltinWaterMaterial3D(m)) {
    // Opaque metallic surfaces retain the actual reflected view.
    report('opaque-water-as-reflector');
    set(m,'shader',undefined);
    set(m,'softness',0);
  }
  if (m.shader && !known(m)) {
    report('custom-shader-base-material');
    set(m,'shader',undefined);
  }
  if (m.extension) {
    // Skin, ground and the like: what the engine adds in WebGPU, over a standard material that stands for it elsewhere.
    report('engine-shader-base-material');
    set(m,'extension',undefined);
  }
  if (!lit && !m.vertexColors && !m.shader) {
    const glow = m.emissive.map(value=>value*m.emissiveIntensity), glows = glow.some(value=>value>0);
    if (glows || (m.alphaMode!=='blend' && m.color.some(channel=>channel>1))) {
      // Opaque base colors are normalized on the wire. Put the authored
      // radiance in the HDR emission lane so bright accents still bloom.
      report('unlit-hdr-as-emission');
      set(m,'shading','standard');
      set(m,'emissive',m.color.map((value,i)=>value+glow[i]));
      set(m,'emissiveIntensity',1);
      // The base map places every image, so the copy for the glow has no place of its own.
      if (m.map && m.color.some(value=>value>0)) set(m,'emissiveMap',plain(m.map));
      set(m,'color',new Float32Array(3));
      set(m,'metallic',1);
    }
  }
  if (m.shading === 'unlit') {
    // A shared unlit surface with vertex colors has no emission lane. Its glow joins the base color.
    const glow = m.emissive.map(value=>value*m.emissiveIntensity);
    if (glow.some(value=>value>0)) {
      report('unlit-glow-as-color');
      set(m,'color',m.color.map((value,i)=>value+glow[i]));
    }
    if (m.emissive.some(value=>value!==0)) set(m,'emissive',new Float32Array(3));
    set(m,'emissiveMap',undefined);
  }
  if (m.polygonOffset) {
    // Projected decals retain their geometric normal displacement.
    report('geometric-depth-offset');
    set(m,'polygonOffset',undefined);
  }
  // Wing procedural models supply independent face normals on triangle arrays.
  set(m,'flatShading',false);
  if (m.shading === 'lambert' || m.shading === 'phong') {
    const phong = m.shading === 'phong';
    report(phong ? 'phong-as-standard' : 'lambert-as-rough-standard');
    set(m,'shading','standard');
    set(m,'roughness',phong ? Math.sqrt(2 / (2 + m.shininess)) : 1);
    set(m,'metallic',0);
  }
  if (m.shading === 'toon') {
    // The bands become a smooth falloff of the same light and color.
    report('toon-as-rough-standard');
    set(m,'shading','standard');
    set(m,'roughness',1);
    set(m,'metallic',0);
  }
  if (standard && m.clearcoat>0) {
    // The coat is a second, sharp highlight. A dielectric base has a highlight of the same strength, so sharpening it
    // by the strength of the coat gives nearly the same picture. A metal reflects far more than its coat: made as
    // smooth as the coat it would turn into a mirror, so it keeps its own roughness.
    report('clearcoat-as-roughness');
    const coat = clamp(m.clearcoat,0,1)*(1-m.metallic)**3;
    set(m,'roughness',m.roughness+coat*Math.min(0,clamp(m.clearcoatRoughness,.045,1,.1)-m.roughness));
  }
  if (standard && m.sheen>0) {
    // Cloth scatters light toward the viewer at its edges. A tenth of it, spread evenly, comes closest over a whole ball
    // under suns from the front to the side and weak to strong ambient light. A quarter is too pale, most of all for
    // dark cloth. A map multiplies the color, so a mapped surface could not add it evenly.
    report('sheen-as-base');
    const lift = .1*clamp(m.sheen,0,1)*(1-m.metallic);
    if (!m.map && !m.vertexColors) set(m,'color',Float32Array.from(m.color,(value,i)=>
      Math.max(value,Math.min(1,value+lift*clamp(m.sheenColor[i],0,1)))));
  }
  set(m,'clearcoat',0);
  set(m,'sheen',0);
  if (m.wireframe) {
    // A faint surface keeps the shape and what lies behind it, as edges do.
    report('wireframe-as-surface');
    set(m,'wireframe',false);
    set(m,'opacity',.35*(m.alphaMode==='blend' ? m.opacity : 1));
    set(m,'alphaMode','blend');
    set(m,'depthWrite',false);
  }
  if (!m.depthTest) {
    report('depth-always-tested');
    set(m,'depthTest',true);
  }
  if (m.side === 'back') report('back-side-as-front');
  if (m.side !== 'double') set(m,'side','front');
  if (m.billboard) {
    // The browser draws both sides of a billboard. Its angle repeats every turn.
    set(m,'side','double');
    set(m,'rotation',clamp(m.rotation%(2*Math.PI),-7,7,0));
    set(m,'sizeAttenuation',Boolean(m.sizeAttenuation));
    if (m.shader) {report('custom-shader-base-material');set(m,'shader',undefined);}
  }
  set(m,'billboard',Boolean(m.billboard));
  if (m.transmission>0 && standard) {
    glass(m,thin && m.side==='front' && !m.map && !m.emissiveMap && !m.vertexColors && !m.billboard && !m.shader,set,report);
  } else set(m,'transmission',0);
  if (m.softness) {
    report('hard-particle-edges');
    set(m,'softness',0);
  }

  // Blending only takes effect in the blended pass. A shader that multiplies by alpha first gives the same picture as
  // ordinary blending does on the wire.
  if (m.alphaMode !== 'blend' && m.alphaMode !== 'mask') set(m,'alphaMode','opaque');
  if (m.alphaMode === 'opaque' && (!m.depthWrite || m.blending === 'additive')) set(m,'alphaMode','blend');
  if (m.alphaMode === 'mask') {
    // The browser drops a pixel when opacity times the image's alpha is below the cutoff.
    const cutoff = m.opacity>0 ? m.alphaCutoff/m.opacity : m.alphaCutoff>0 ? 2 : 0;
    if (cutoff>1) set(m,'visible',false);
    set(m,'alphaCutoff',Math.min(1,cutoff));
    set(m,'opacity',1);
    if (!m.depthWrite) {report('cutout-writes-depth');set(m,'depthWrite',true);}
  }
  if (afterWater && m.alphaMode !== 'blend' && (m.billboard || m.shader)) {
    // Water reads the depth of the opaque pass, which cannot hold a turned or cut-away surface. Draw it afterwards.
    report('surface-after-water');
    set(m,'alphaMode','blend');
  }
  if (m.alphaMode === 'blend' && m.blending === 'multiply') report('multiply-as-normal');
  if (m.alphaMode !== 'blend' || m.blending !== 'additive') set(m,'blending','normal');
  set(m,'depthWrite',Boolean(m.depthWrite));

  const high = m.alphaMode==='blend' || m.shader ? 16 : 1, peak = Math.max(...m.color);
  if (peak>high) {
    // Scale the three channels together, so the hue stays.
    report('normalized-material');
    set(m,'color',m.color.map(value=>Math.min(high,value*high/peak)));
  }
  unifyTone(m,set,report);
}

function unifyTone(m,set,report) {
  if (m.toneMapped) return;
  report('unified-tone-mapping');
  set(m,'toneMapped',true);
}

function adaptReflection(m,reflection,set,report) {
  if (!m.reflectionMap) return;
  if (reflection && m.shading==='standard' && m.alphaMode==='opaque') {
    if (m.reflectionMap === reflection.mirror.texture) return;
    report('single-planar-reflection');
    set(m,'reflectionMap',reflection.mirror.texture);
  } else if (m.reflectionStrength !== 0 || !(m.reflectionMap.source instanceof RenderTarget3D)) {
    // A strength of zero keeps its map: it still tells the surface not to reflect the environment.
    report('reflection-left-out');
    set(m,'reflectionMap',undefined);
  }
}

// The built-in water has a lane of its own, for that exact material on an opaque-ordered, rigid surface.
function adaptWater(m,set,report) {
  adaptRanges(m,set,report);
  const changes = {shading:'standard',side:'double',alphaMode:'opaque',opacity:1,depthTest:true,depthWrite:true,
    blending:'normal',billboard:false,metallic:0,wireframe:false,flatShading:false,polygonOffset:undefined,clearcoat:0,
    sheen:0,vertexColors:false,transmission:clamp(m.transmission,.0001,1),
    ior:clamp(m.ior,1,3,1.33),thickness:clamp(m.thickness,0,128,.5),softness:clamp(m.softness,.0001,128,1),
    attenuationDistance:clamp(m.attenuationDistance,.0001,1e5,6),
    ...(!within(m.attenuationColor,0,1) && {attenuationColor:bounded(m.attenuationColor,0,1)}),
    ...(!within(m.color,0,1) && {color:bounded(m.color,0,1)})};
  for (const key of imageSlots) changes[key]=undefined;
  if (Object.keys(changes).some(key=>m[key] !== changes[key])) report('normalized-material');
  for (const key of Object.keys(changes)) set(m,key,changes[key]);
  unifyTone(m,set,report);
}

// Everything that can take part in the frame. A level of detail is chosen while the frame is built, so each level counts.
// The encoder also checks the rows of hidden groups, which show none.
function shownNodes(scene,set) {
  const nodes = {meshes:[],lights:[],idle:new Set()};
  const visit = (node,shown,idle) => {
    if (node instanceof Mesh3D && !(node instanceof MassInstances3D)) {
      if (shown) {
        nodes.meshes.push(node);
        if (idle) nodes.idle.add(node);
      } else if (node instanceof InstancedMesh3D) set(node,'count',0);
    } else if (shown && node instanceof Light3D) nodes.lights.push(node);
    const levels = node instanceof Lod3D;
    // The encoder chooses the level. One that is hidden was not chosen in the last frame, and at first none was.
    for (const child of node.children) visit(child,shown && (levels || child.visible),
      idle || (levels && (node.currentLevel<0 || !child.visible)));
  };
  visit(scene,scene.visible,false);
  return nodes;
}

// The packet has no masses of instances. What the camera sees of one is drawn by ordinary instance groups, which are
// there while the pages of its images are chosen too. `rows` fills them for the frame that is being encoded.
function createWingMasses(report) {
  const plain = new WeakMap(), most = 4096;
  return (scene,camera,set,cleanup,rows) => {
    const masses = [];
    scene.traverse(node=>{ if (node instanceof MassInstances3D) masses.push(node); });
    for (const mass of masses) {
      report('mass-as-plain-instances');
      let batch = plain.get(mass);
      if (!batch) plain.set(mass,batch=createPlainMass3D(mass,most));
      if (rows && mass.visible) {
        if (flattened(mass)) for (const mesh of batch.meshes) mesh.count=0;
        else {
          batch.update(camera);
          if (!batch.complete) report('mass-in-part');
        }
      }
      for (const mesh of batch.meshes) {
        for (const key of ['layers','renderOrder','receiveShadow','frustumCulled','cullDistance']) mesh[key]=mass[key];
        mesh.castShadow=mass.castShadow && mass.shadowDistance>0;
        mass.addChild(mesh);
        mesh.updateWorldMatrix();
        cleanup.push(()=>mesh.removeFromParent());
      }
      // The list passes over what is too far away, and what hangs from it is still drawn.
      set(mass,'cullDistance',-Infinity);
    }
  };
}

// Brings each object to one or more plain draws: whole indexed triangles, one material, at most 56 joints.
function objectAdapter(report) {
  const geometry = geometryAdapter(report), palette = createWingPalette(), variant = createVariants();
  const parts = new WeakMap(), cleaned = new WeakMap(), tints = new WeakMap();

  // The packet takes finite rows, and colors up to 16 with an alpha only where the group is blended.
  function rows(mesh,blended,set) {
    const count = activeRows(mesh);
    if (count>GROUP_ROWS) {
      report('instance-limit');
      set(mesh,'count',GROUP_ROWS);
    }
    const {instanceMatrices:matrices,instanceColors:colors,instanceColorSize:size,instanceVersion:version} = mesh;
    const drawn = Math.min(count,GROUP_ROWS);
    let held = cleaned.get(mesh);
    if (held?.version !== version || held.drawn !== drawn || held.matrices !== matrices || held.colors !== colors ||
        held.blended !== blended) {
      const channel = (value,i) => i%size===3 ? blended ? clamp(value,0,1,1) : 1 : clamp(value,0,16);
      held = {version,drawn,matrices,colors,blended};
      if (!finite(matrices.subarray(0,16*drawn))) {
        report('broken-instance-left-out');
        held.fixedMatrices = matrices.slice();
        for (let i=0; i<drawn; i++) if (!finite(matrices.subarray(16*i,16*i+16))) held.fixedMatrices.fill(0,16*i,16*i+16);
      }
      if (colors && colors.subarray(0,size*drawn).some((value,i)=>value !== channel(value,i))) {
        report('normalized-instance-color');
        held.fixedColors = colors.map(channel);
      }
      cleaned.set(mesh,held);
    }
    if (held.fixedMatrices) set(mesh,'instanceMatrices',held.fixedMatrices);
    if (held.fixedColors) set(mesh,'instanceColors',held.fixedColors);
  }

  // A private child draws one piece in the place of its object. The object's own transform, layers and rows apply.
  function piece(node,slot,shape,material,cleanup) {
    const grouped = node instanceof InstancedMesh3D;
    let list = parts.get(node);
    if (!list) parts.set(node,list=[]);
    const child = list[slot] ??= grouped ? new InstancedMesh3D(shape,material,1,node.instanceColorSize) :
      new Mesh3D(shape,material);
    for (const key of ['layers','renderOrder','castShadow','receiveShadow','frustumCulled','cullDistance'])
      child[key]=node[key];
    if (grouped) for (const key of ['instanceMatrices','instanceColors','capacity','count','instanceVersion','boundsScale'])
      child[key]=node[key];
    else {
      child.skeleton=node.skeleton;
      child.bindMatrix.set(node.bindMatrix);
    }
    child.geometry=shape;
    child.material=material;
    child.lastDrawnBuild=0;
    node.addChild(child);
    child.updateWorldMatrix();
    cleanup.push(()=>{
      child.removeFromParent();
      // Animation rests for an object that was not drawn, so the object learns that its piece was.
      node.lastDrawnBuild=Math.max(node.lastDrawnBuild,child.lastDrawnBuild);
    });
    return child;
  }

  // The last step for one plain draw: what this object, its shape and its material cannot have together. `frame` is how
  // tangents left out of the shape point the green of a normal map: 'along' its texture coordinates or 'against' them.
  function finish(mesh,shape,authored,state,set,frame) {
    if (!authored.visible) return leaveOut(mesh,set);
    let material = authored;
    const single = !mesh.skeleton && !(mesh instanceof InstancedMesh3D), needs = [];
    if (!shape.getAttribute('uv') && imageSlots.some(key=>material[key])) needs.push('image');
    if (material.vertexColors && !shape.getAttribute('color')) needs.push('color');
    if (material.billboard && mesh.skeleton) needs.push('billboard');
    let water = false;
    // Only what is drawn takes one of the places for ponds and panes. A mirror draws panes from another side.
    if (isBuiltinWaterMaterial3D(material)) {
      water = single && material.transmission>0 && (!inView(mesh,state.camera) || ++state.waters<=WATERS);
      if (!water && material.transmission>0) needs.push('glass');
    } else if (material.transmission>0 && material.shading==='standard' && (!single ||
        ((state.mirrored || inView(mesh,state.camera)) && ++state.panes>THIN_GLASS))) needs.push('glass');
    // Eight like meshes fold into one instance group, which cannot carry the mirror. Every seven get a copy of the material.
    if (material.reflectionMap) {
      if (!single) needs.push('mirror');
      else {
        const key = shape.id+':'+material.id, before = state.mirrors.get(key) ?? 0;
        state.mirrors.set(key,before+1);
        if (before>=7) needs.push('copy '+Math.floor(before/7));
      }
    }
    const behind = material.side==='back' && !material.billboard && !water;
    if (material.normalMap && !needs.includes('image')) {
      // The host follows the coordinates as the base map moves them. Tangents do not move with it.
      const map = frame && material.map?.hasTransform ? material.map : undefined, turn = map ? Math.cos(map.rotation) : 1;
      // It takes a face turned over for a front, on which the slopes lie the other way.
      const across = behind !== (turn*(map?.repeat[0] ?? 1)<0);
      const up = (behind !== (frame==='against')) !== (turn*(map?.repeat[1] ?? 1)<0);
      if (across) needs.push('mirrored relief');
      if (across !== up) needs.push('relief');
    }
    if (needs.length) {
      material = variant(authored,needs.join());
      if (needs.includes('mirrored relief')) material.normalScale=-material.normalScale;
      if (needs.includes('relief')) material.invertNormalMapY=!material.invertNormalMapY;
      if (needs.includes('image')) {
        report('image-without-uv-left-out');
        if (material.emissiveMap) material.emissiveIntensity=0;
        for (const key of imageSlots) material[key]=undefined;
      }
      if (needs.includes('color')) material.vertexColors=false;
      if (needs.includes('billboard')) material.billboard=false;
      if (needs.includes('glass')) {material.shader=undefined;state.solid.add(material);}
      if (needs.includes('mirror')) {
        if (material.reflectionStrength) report('reflection-left-out');
        material.reflectionMap=undefined;
      }
    }
    if (water) state.water.add(material);
    if (behind) shape=geometry.flip(shape);
    set(mesh,'geometry',shape);
    set(mesh,'material',material);
    if (mesh instanceof InstancedMesh3D) rows(mesh,material.alphaMode==='blend',set);
    else {
      palette(mesh,set);
      if (state.poses && mesh.skeleton && !posed(mesh,state.poses)) {
        state.maimed=true;
        report('broken-object-left-out');
        return leaveOut(mesh,set);
      }
    }
    state.materials.add(material);
    state.draws.push(mesh);
  }

  function object(node,camera,state,set,cleanup) {
    const grouped = node instanceof InstancedMesh3D, crowd = node instanceof SkinnedInstancedMesh3D;
    // The hooks of crowds and emitters are the engine's own, and the encoder runs them. It also runs the hook of an
    // instance group whose level of detail was not shown in the last frame, if it chooses that level now.
    const hooked = Boolean(node.beforeRender) && !crowd && !(node instanceof GpuParticles3D) &&
      !(grouped && state.idle.has(node));
    if (grouped && !hooked && !activeRows(node)) return standIn(node,set);
    if (!placed(node) || (hooked && !grouped && flattened(node))) {
      report('broken-object-left-out');
      return leaveOut(node,set);
    }
    // Ground chooses the detail of each chunk while the frame is built. Every level is a plain shape already. A decal
    // or a house that stands on the ground is an object like any other.
    if (node.parent instanceof Terrain3D && node.name === 'terrain-chunk')
      return finish(node,node.geometry,node.material,state,set);
    let gain = 1, built = false;
    if (hooked && !node.geometry.isDisposed) {
      // Ribbons, fat lines and batches build their vertices lazily. Build once before taking normals and colors,
      // including on the first active frame. What they compute can be refused as well.
      const worn = node.material;
      try { node.beforeRender(camera); }
      catch (error) {
        if (error?.code !== 'WORLD3D_INPUT_INVALID') throw error;
        report('broken-geometry-left-out');
        return leaveOut(node,set);
      }
      built=true;
      set(node,'beforeRender',undefined);
      if (grouped && !activeRows(node)) return standIn(node,set);
      // The materials of this frame were prepared, and their images have pages. Another one is worn from the next frame on.
      if (node.material !== worn && slotsOf(node).some(material=>!state.prepared.has(material))) set(node,'material',worn);
      if (node instanceof Trail3D) {
        gain=Math.max(1,...node.color,...node.endColor);
        if (gain>1) {
          report('trail-hdr-as-tint');
          // Trails can share a material and still differ in brightness.
          let own = tints.get(node);
          if (!own) tints.set(node,own=createVariants());
          const tint = material => {
            const copy = own(material,'tint');
            copy.color.forEach((value,i)=>{copy.color[i]=Math.min(16,value*gain);});
            return copy;
          };
          set(node,'material',Array.isArray(node.material) ? node.material.map(tint) : tint(node.material));
        }
      }
    }
    const source = node.geometry;
    let shown = false, overlay = false, bumps = false;
    for (const material of slotsOf(node)) {
      shown ||= material.visible;
      overlay ||= material.screenSpace;
      bumps ||= material.visible && material.normalMap !== undefined;
    }
    if (source.isDisposed || !shown) return leaveOut(node,set);
    if (source.topology !== 'triangles') {
      report('lines-and-points-left-out');
      return leaveOut(node,set);
    }
    if (overlay) {
      report('screen-layer-left-out');
      return leaveOut(node,set);
    }
    let shape, corners;
    try {
      if (crowd) shape=geometry.pose(node);
      else if (built || source.morphTargets.length) shape=geometry.of(node,gain);
      else {
        // Many objects wear one shape, and it is checked once a frame.
        if (!state.shapes.has(source)) state.shapes.set(source,geometry.of(node));
        shape=state.shapes.get(source);
      }
      // After an edit that the engine refused, the count throws until the shape is mended.
      corners=(shape ?? source).drawCount;
    } catch (error) {
      if (error?.code !== 'WORLD3D_INPUT_INVALID') throw error;
      shape=undefined;
    }
    if (!shape) {
      if (corners !== 0) report('broken-geometry-left-out');
      return leaveOut(node,set);
    }
    if (crowd) report('crowd-as-posed-instances');
    // The direction of a normal map follows its texture coordinates. Tangents authored in another direction are lost,
    // but not the side they give its green.
    const authored = bumps && source.getAttribute('tangent') !== undefined;
    const frame = authored ? (geometry.against(source) ? 'against' : 'along') : undefined;
    if (authored) report('tangents-from-uv');
    // An instance group has no bones, and a rig without weights or with missing bones moves nothing.
    const bones = node.skeleton?.bones.length ?? 0, rig = geometry.rig(shape);
    const skinned = !grouped && bones>0 && rig?.active>0 && rig.highest<bones;
    if (node.skeleton && !skinned) {
      report('broken-rig-as-rigid');
      set(node,'skeleton',undefined);
    }
    if (!skinned && rig?.highest>=JOINTS) shape=geometry.rigid(shape);
    // A group that names no slot, or a slot with the same material, belongs to the first such slot.
    const groups = !Array.isArray(node.material) ? [] : source.groups.map(({start,count,materialIndex})=>
      ({start,count,slot:node.material.indexOf(node.materialAt(materialIndex))}));
    const pieces = geometry.split(shape,groups,skinned ? bones : 0);
    const list = pieces ?? [{slot:0,whole:true}];
    if (!crowd && list.length===1 && list[0].whole)
      return finish(node,shape,node.materialAt(list[0].slot),state,set,frame);
    if (list.length>1 && !groups.length) report('geometry-in-pieces');
    const made = list.map((item,i)=>{
      const material = node.materialAt(item.slot), own = item.whole ? shape : item.geometry;
      return [piece(node,i,own,material,cleanup),own,material];
    });
    for (const item of made) finish(...item,state,set,frame);
    if (crowd) set(node,'beforeRender',undefined);
    leaveOut(node,set);
  }

  return object;
}

// The packet lights with two suns, eight direct points, 256 more within their range, and one shadow.
function adaptLights(scene,lights,camera,mirror,shadows,set,cleanup,report) {
  const suns = [], points = [];
  for (const light of lights) {
    if (!(light.intensity>0)) continue;
    const bound = Math.max(...light.color,...light.groundColor,light.intensity,light.range);
    if (!within([...light.color,...light.groundColor,light.range],0,1e6) || bound>1e6 || !placed(light)) {
      report('normalized-light');
      if (!placed(light)) {
        set(light,'intensity',0);
        continue;
      }
      set(light,'intensity',Math.min(1e6,light.intensity));
      for (const key of ['color','groundColor']) set(light,key,bounded(light[key],0,1e6));
      set(light,'range',clamp(light.range,0,1e6));
    }
    if (light.lightType === 'spot') {
      report('spot-light-as-point');
      // The packet carries points. Preserve the cone's integrated power.
      set(light,'lightType','point');
      set(light,'castShadow',false);
      set(light,'intensity',light.intensity*(1-Math.cos(light.angle))/2);
    }
    if (light.lightType === 'directional') suns.push(light);
    if (light.lightType === 'point') points.push(light);
  }
  const scoreFrom = ({matrixWorld:eye}) => light => {
    const m = light.matrixWorld, distance = (m[12]-eye[12])**2+(m[13]-eye[13])**2+(m[14]-eye[14])**2;
    const strength = light.intensity*Math.max(...light.color);
    return Number(light.castShadow || light.range<=0 || distance<=light.range**2)+
      Math.min(.999999,strength/(1+distance)/(1+strength));
  };
  const score = scoreFrom(camera);
  if (points.length>DIRECT_POINTS) for (const view of mirror ? [camera,mirror] : [camera]) {
    const rank = scoreFrom(view);
    for (const light of points.slice().sort((a,b)=>rank(b)-rank(a)).slice(DIRECT_POINTS)) if (light.range===0) {
      // Past the direct lights of a view every point needs an end. Here a light without one is a hundredth of a candela.
      report('point-light-with-range');
      set(light,'range',Math.min(1e6,10*Math.sqrt(light.intensity*Math.max(...light.color))) || 1);
    }
  }
  if (shadows) {
    const lead = suns.find(light=>light.castShadow) ?? points.filter(light=>light.castShadow &&
      points.filter(other=>score(other)>score(light)).length<DIRECT_POINTS).sort((a,b)=>score(b)-score(a))[0];
    for (const light of [...suns,...points]) if (light.castShadow && light !== lead) {
      report('one-shadow-light');
      set(light,'castShadow',false);
    }
    if (suns.includes(lead)) suns.unshift(...suns.splice(suns.indexOf(lead),1));
    if (lead) {
      const {shadow} = lead, size = shadows.mapSize, reach = lead.range>0 && !suns.includes(lead) ? lead.range : Infinity;
      // A lamp must reach past the start of its shadow, and cascades must reach past the start of the view.
      const from = clamp(shadow.near,1e-4,1e5,.1), near = from<reach ? from : reach/2;
      const split = clamp(shadow.cascadeDistance,.01,1e6,100);
      const wanted = {near,far:Math.max(1.001*near+.001,clamp(shadow.far,0,1e6,100)),extent:clamp(shadow.extent,1e-3,1e6,10),
        radius:clamp(shadow.radius,0,size/4,1),bias:clamp(shadow.bias,-1e3,1e3,0),
        normalBias:clamp(shadow.normalBias,0,1e3,0),cascades:Math.round(clamp(shadow.cascades,1,4)),
        cascadeDistance:split>camera.near ? split : 2*camera.near,cascadeLambda:clamp(shadow.cascadeLambda,0,1,.7)};
      for (const key of Object.keys(wanted)) if (shadow[key] !== wanted[key]) {
        report('normalized-shadow');
        set(shadow,key,wanted[key]);
      }
    }
  }
  // The first sun of the frame owns the shadow. A light that would come before it moves behind it.
  const [lead,fill,...rest] = suns;
  if (fill && lights.indexOf(fill)<lights.indexOf(lead)) {
    const copy = new Light3D('directional'), m = fill.matrixWorld;
    copy.color.set(fill.color);
    copy.intensity=fill.intensity;
    copy.lookAt(-m[8],-m[9],-m[10],Math.abs(m[9])>.99*Math.hypot(m[8],m[9],m[10]) ? [0,0,1] : [0,1,0]);
    scene.addChild(copy);
    cleanup.push(()=>copy.removeFromParent());
    set(fill,'intensity',0);
  }
  for (const light of rest) {
    // A surface turned at random faces a sun with a quarter of its light.
    report('extra-suns-as-ambient');
    set(light,'lightType','ambient');
    set(light,'intensity',light.intensity/4);
  }
  if (points.length>DIRECT_POINTS+TILED_POINTS) {
    report('point-light-limit');
    points.sort((a,b)=>score(b)-score(a));
    for (const light of points.slice(DIRECT_POINTS+TILED_POINTS)) set(light,'intensity',0);
  }
  return lead?.castShadow ? lead : undefined;
}

function adaptScene(scene,set,report) {
  const fit = (item,key,value) => {
    if (item[key] === value) return;
    report('normalized-scene');
    set(item,key,value);
  };
  const {fog,background} = scene;
  if (fog) {
    const near = clamp(fog.near,0,1e6), wanted = fog.kind==='linear' ?
      {kind:'linear',near,far:Math.max(1.001*near+.001,clamp(fog.far,0,1e7,1e7))} :
      {kind:'exponential',density:clamp(fog.density,0,1e6)};
    if (!within(fog.color,0,1e6) || Object.keys(wanted).some(key=>fog[key] !== wanted[key]))
      fit(scene,'fog',{...wanted,color:[...bounded(fog.color,0,1e6)]});
  }
  if (Array.isArray(background) && !within(background,0,1)) fit(scene,'background',[...bounded(background,0,1)]);
  for (const key of ['environmentIntensity','backgroundIntensity'])
    if (scene[key] !== undefined) fit(scene,key,clamp(scene[key],0,16,1));
  if (scene.clippingPlanes.length) {
    report('clipping-planes-left-out');
    set(scene,'clippingPlanes',[]);
  }
}

// A frame has a bounded number of geometries, bytes, draws and instances. When a scene shows more, the objects that
// cover the least of the screen wait. Returns how many were left out.
function trim(draws,camera,mirrored,share,set) {
  const spent = Object.fromEntries(Object.keys(FRAME).map(key=>[key,0]));
  const shapes = new Set(), repeats = new Map(), eye = camera.matrixWorld;
  const list = draws.map(mesh=>{
    const [x,y,z,radius] = mesh.worldBoundingSphere, seen = inView(mesh,camera);
    const size = radius/Math.max(1e-3,Math.hypot(x-eye[12],y-eye[13],z-eye[14])-radius);
    return {mesh,seen,worth:seen ? 1e6+Math.min(1e6,size) : Math.min(1e6,size)};
  }).filter(({mesh,seen})=>seen || mirrored || mesh.castShadow).sort((a,b)=>b.worth-a.worth);
  let left = 0;
  for (const {mesh} of list) {
    const {geometry:shape,material} = mesh, cost = {bytes:0,geometries:0,segments:0,draws:1,groups:0,rows:0,
      billboards:Number(material.billboard),placedImages:Number(Boolean(material.map?.hasTransform))};
    if (!shapes.has(shape)) {
      cost.bytes=packetBytes(shape);
      cost.geometries=1;
      cost.segments=Math.ceil(cost.bytes/SEGMENT_BYTES);
    }
    if (mesh instanceof InstancedMesh3D) {
      const free = Math.floor(FRAME.rows*share)-spent.rows, count = activeRows(mesh);
      if (count>free && free>0) {
        set(mesh,'count',free);
        left++;
      }
      cost.groups=1;
      cost.rows=activeRows(mesh);
    } else {
      // Eight like meshes become one instance group, and their shadows another.
      const key = shape.id+':'+material.id, like = (repeats.get(key) ?? 0)+1, passes = mesh.castShadow ? 2 : 1;
      repeats.set(key,like);
      if (like>=8) {
        cost.draws=0;
        cost.rows=(like===8 ? 8 : 1)*passes;
        cost.groups=like===8 ? passes : 0;
      }
    }
    if (Object.keys(cost).some(key=>spent[key]+cost[key]>FRAME[key]*share)) {
      leaveOut(mesh,set);
      left++;
      continue;
    }
    shapes.add(shape);
    for (const key of Object.keys(cost)) spent[key]+=cost[key];
  }
  return left;
}

/** A Play3D surface submits scene resources on the same player tick as the HUD. */
export function wingWorld(services, width, height, report, hooks, adaptiveAnisotropy, exclusiveWorld=false) {
  // Only this adapter separates all HUD uploads from the world range.
  const pages = createNativeWorldPageRegistry({signal:services.signal, lastSlot:PAGES, exclusiveWorld});
  let view, fitEye, quality = 'high';
  const textures = createWingTextures(report), images = textureAdapter(report);
  const particles = createWingParticles(report), masses = createWingMasses(report), emitters = createVariants();
  const adaptObject = objectAdapter(report), hidden = new WeakMap(), shaderKeys = new Set();
  const renderer = {
    // The player sizes the physical drawable. The game can measure and
    // observe the same logical surface as Play, without reallocating it.
    resizeToDisplaySize() { return false; },
    shadowsEnabled:true, exposure:1, toneMapping:'aces', postProcess:createPostProcessSettings3D(),
    // What a browser's renderer has, so that a game need not ask where it runs. The counters belong to the player's own
    // renderer, which does not hand them out, so they stay 0; `features` names what this frame is drawn without.
    info:{frame:0,drawCalls:0,triangles:0,visited:0,culled:0,lightsDropped:0,lightsTiled:0,shadowMaps:0,programs:0,
      geometries:0,textures:0,features:{}},
    // Kept and without effect: a player loads no streamed textures.
    textureStreaming:new TextureStreamingSettings3D(),
    // The player makes its pipelines when it starts. False says that none was made for this call.
    async preparePipelines() { return false; },
    async preparePrograms() {},
    renderReflectionPass(scene, camera, pass) {
      if (scene !== view?.scene) throw Error('Expected the active Wing world for reflection');
      hidden.set(pass.target, pass.hidden);
      return true;
    }
  };
  // Only the renderer's original settings belong to automatic quality. A
  // game writing even the initial number explicitly owns the level count.
  const defaults = renderer.postProcess;
  let bloomLevels = defaults.bloomLevels, automaticBloom = true;
  Object.defineProperty(defaults,'bloomLevels',{
    configurable:true, enumerable:true,
    get:()=>bloomLevels,
    set(value){ automaticBloom=false; bloomLevels=value; }
  });
  const app = {
    renderer, engine:services.engine,
    get quality() { return quality; },
    setQuality(value) {
      if (!['low','medium','high'].includes(value)) throw TypeError('Invalid Wing world quality');
      quality = value;
    },
    show(scene, camera, options) {
      camera.aspect = width / height;
      fitEye = options?.onUpdate;
      fitEye?.();
      view = {scene,camera};
    },
    dispose() { pages.dispose(); fitEye = view = undefined; }
  };
  const known = material => shaderKeys.has(material.shader.key);
  // One mirror per frame, seen from its front. A level of detail has no single level for two views.
  function mirrorOf({scene,camera,reflection}) {
    if (!reflection) return;
    let levels = false;
    scene.traverse(node=>{levels ||= node instanceof Lod3D;});
    const {width:w,height:h} = reflection.mirror.target;
    if (!levels && Math.max(w,h)<=2048 && finite(reflection.plane) && reflection.mirror.update(camera,reflection.plane)) return reflection;
    report('reflection-left-out');
  }
  function adapt(snapshot,set,cleanup,{wary,eager}) {
    const {scene,camera,shadows} = snapshot, {features} = renderer.info;
    const probes = scene.indirectLight;
    if (probes?.enabled && (probes.volumes.length || probes.reflectionProbes.length)) features.indirectLight = 'unavailable';
    scene.updateWorldMatrices();
    camera.updateViewMatrices();
    masses(scene,camera,set,cleanup,true);
    const prepared = images.prepare(scene,set);
    textures.apply(set);
    let nodes = shownNodes(scene,set), changed = false;
    const used = new Set();
    for (const node of nodes.meshes) {
      if (node instanceof VolumetricFog3D) {
        report('volume-as-distance-fog');
        if (!scene.fog) set(scene,'fog',{kind:'exponential',
          color:[...node.material.shader.uniforms.subarray(0,3)],density:node.density});
        set(node,'visible',false);
        changed=true;
      } else if (node instanceof GpuParticles3D && activeRows(node)) {
        changed=true;
        const {material} = node, {shader} = material;
        if (flattened(node)) {
          report('broken-object-left-out');
          leaveOut(node,set);
        } else if (shader?.key !== 'world3d-gpu-particles' || shader.uniforms.length !== 16 || !node.instanceColors) {
          report('custom-particles-left-out');
          leaveOut(node,set);
        } else {
          if (activeRows(node)>GROUP_ROWS) {
            report('instance-limit');
            set(node,'count',GROUP_ROWS);
          }
          // The simulation reads the shader that drawing an emitter puts aside, so each emitter needs its own.
          if (used.has(material)) set(node,'material',emitters(material,'emitter '+used.size));
          used.add(node.material);
        }
      }
    }
    particles(scene,camera,set,cleanup);
    adaptScene(scene,set,report);
    if (changed) nodes = shownNodes(scene,set);
    const reflection = mirrorOf(snapshot);
    if (!reflection) snapshot.reflection=undefined;
    const lead = adaptLights(scene,nodes.lights,camera,reflection?.mirror.camera,shadows,set,cleanup,report);
    if (reflection && lead?.shadow.cascades > 1) {
      // Main-view cascades do not cover the reflected view.
      set(reflection.mirror,'shadows',false);
    }
    const state = {shapes:new Map(),draws:[],materials:new Set(),solid:new Set(),water:new Set(),mirrors:new Map(),waters:0,panes:0,
      camera,mirrored:Boolean(reflection),idle:eager ? new Set() : nodes.idle,poses:wary ? new Map() : undefined,maimed:false,prepared};
    for (const node of nodes.meshes) adaptObject(node,camera,state,set,cleanup);
    for (const material of state.materials) {
      const program = material.extension?.program;
      if (program) features[program.feature ?? program.key] = 'unavailable';
      if (state.water.has(material)) adaptWater(material,set,report);
      else adaptMaterial(material,set,report,{known,plain:images.plain,thin:!state.solid.has(material),afterWater:state.water.size>0});
      adaptReflection(material,reflection,set,report);
    }
    for (const mesh of state.draws) if (mesh.material.alphaMode === 'blend' || state.water.has(mesh.material))
      set(mesh,'castShadow',false);
    if (reflection) {
      // The packet draws no second water inside a mirror.
      const water = state.draws.filter(mesh=>state.water.has(mesh.material) && !mesh.material.reflectionMap);
      reflection.hidden=[...new Set([...reflection.hidden,...water])];
    }
    return state;
  }
  return {
    attach({canvas}) {
      renderer.canvas = canvas;
      return {ready:Promise.resolve(app)};
    },
    resize(stage) {
      ({width,height} = stage);
      if (view) view.camera.aspect = width / height;
    },
    worldPages() {
      return borrowed((set,cleanup) => {
        masses(view.scene,view.camera,set,cleanup,false);
        images.prepare(view.scene,set);
        textures.plan(view.scene,set);
        return pages.capture(view.scene);
      });
    },
    compose(current) {
      let snapshot, crowded = 0, frames = 0, wary = false;
      const options = wingWorldOptions(adaptiveAnisotropy);
      if (hooks) {
        options[hooks.flag] = hooks.declarations;
        for (const {shader} of hooks.declarations) shaderKeys.add(shader.key);
      }
      const native = createPortableWorld3D(()=>snapshot,options);
      const encode = (share,args,eager) => {
        snapshot = {...current()};
        try {
          return borrowed((set,cleanup) => {
            const {draws,maimed} = adapt(snapshot,set,cleanup,{wary,eager});
            const left = share ? trim(draws,snapshot.camera,Boolean(snapshot.reflection),share,set) : 0;
            return {bytes:native.encode(...args),left,maimed};
          });
        } finally { snapshot = undefined; }
      };
      return {...native,encode(...args){
        // Only a frame that is refused, or that follows a crowded one, is measured. The packet's own sum is finer than
        // the measure, so a frame it still refuses is tried with less, and the next frame starts from what passed. Every
        // two seconds or so a crowded scene is tried whole again.
        // The packet looks at every bone as it writes it. So damaged ones are looked for here only once it has refused a
        // frame, and then in every frame until none is left. A hook that the encoder runs can refuse the frame as well.
        // The frame is then built once more, with every hook run first. Any other refusal ends the game.
        const shares = [0,1,.7,.4];
        let step = ++frames%120 ? shares.indexOf(crowded) : 0, again = false, refusal;
        while (step<shares.length) {
          try {
            const {bytes,left,maimed} = encode(shares[step],args,again);
            crowded = left ? shares[step] : 0;
            wary = maimed;
            if (left) report('frame-limit');
            return bytes;
          } catch (error) {
            refusal ??= error;
            if (error instanceof RangeError) {
              // The bones may be the reason, so the same share is tried once more with an eye on them.
              if (wary || !step) step++;
              wary = true;
            } else if (again || error?.code !== 'WORLD3D_INPUT_INVALID') break;
            again = true;
          }
        }
        throw refusal;
      }};
    },
    world3D(sun) {
      renderer.info.frame++;
      for (const name in renderer.info.features) delete renderer.info.features[name];
      fitEye?.();
      const {scene} = view;
      const size = 2**Math.round(Math.log2(clamp(sun?.shadow.mapSize || 1024,128,2048,1024)));
      const shadows = renderer.shadowsEnabled && sun?.castShadow ? {mapSize:size} : undefined;
      if (shadows && sun.shadow.mapSize && sun.shadow.mapSize !== size) report('normalized-shadow');
      let reflection;
      const receivers = new Set();
      scene.traverse(node => {
        if (node instanceof Mesh3D && slotsOf(node).some(material=>material.reflectionMap)) receivers.add(node);
        if (reflection || !(node instanceof Water3D) || !node.reflection || !node.visible) return;
        node.updateWorldMatrix();
        reflection = {mirror:node.reflection, plane:[0,1,0,-node.matrixWorld[13]]};
      });
      if (reflection) {
        for (const node of hidden.get(reflection.mirror.target) ?? []) receivers.add(node);
        reflection.hidden = [...receivers];
      }
      const automatic = automaticBloom && renderer.postProcess === defaults;
      return {...view,sun,shadows,reflection,post:postSettings(renderer,automatic,report),
        ...(automatic && {defaultBloomLevels:bloomLevels})};
    },
    dispose:app.dispose
  };
}
