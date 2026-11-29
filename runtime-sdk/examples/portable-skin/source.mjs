// SPDX-License-Identifier: Apache-2.0
import { PNG } from 'pngjs';

/** An original two-bone signal pennant. Its middle column blends both bones. */
export function makePennantGlb() {
  const bufferViews = [], accessors = [], parts = [];
  let binaryLength = 0;
  function bufferView(bytes) {
    binaryLength = Math.ceil(binaryLength / 4) * 4;
    const index = bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:bytes.length}) - 1;
    parts.push(bytes);
    binaryLength += bytes.length;
    return index;
  }
  function accessor(values, type, componentType, count, extra = {}) {
    const bytes = Buffer.from(values.buffer,values.byteOffset,values.byteLength);
    return accessors.push({bufferView:bufferView(bytes),componentType,count,type,...extra})-1;
  }
  const positions = [], normals = [], uv = [], joints = [], weights = [];
  for (const [column, x] of [-0.85,-0.2,0.8].entries()) {
    for (const [row, y] of [-0.39,0.04].entries()) {
      positions.push(x,y,0);
      normals.push(0,0,1);
      uv.push((column + 0.25)/2.5,1-row);
      joints.push(0,1,0,0);
      const influence = [0,0.2,1][column];
      weights.push(1-influence,influence,0,0);
    }
  }
  const position = accessor(new Float32Array(positions),'VEC3',5126,6,{min:[-0.85,-0.39,0],max:[0.8,0.04,0]});
  const normal = accessor(new Float32Array(normals),'VEC3',5126,6);
  const texcoord = accessor(new Float32Array(uv),'VEC2',5126,6);
  const joint = accessor(new Uint8Array(joints),'VEC4',5121,6);
  const weight = accessor(new Float32Array(weights),'VEC4',5126,6);
  const indices = accessor(new Uint16Array([0,2,3,0,3,1,2,4,5,2,5,3]),'SCALAR',5123,12);
  const times = accessor(new Float32Array([0,1]),'SCALAR',5126,2,{min:[0],max:[1]});
  const translations = accessor(new Float32Array([0,0,0,0,0.6,0]),'VEC3',5126,2);
  const image = new PNG({width:8,height:8});
  for (let y=0;y<8;y++) for(let x=0;x<8;x++)
    image.data.set(x<4?[232,40,24,255]:[24,220,45,255],4*(y*8+x));
  const imageView = bufferView(PNG.sync.write(image));
  const doc = {
    asset:{version:'2.0',generator:'Egret portable pennant'},scene:0,scenes:[{nodes:[0,1]}],
    nodes:[{name:'Pennant',mesh:0,skin:0},{name:'Anchor',children:[2]},{name:'Tip'}],
    meshes:[{primitives:[{attributes:{POSITION:position,NORMAL:normal,TEXCOORD_0:texcoord,JOINTS_0:joint,WEIGHTS_0:weight},indices,material:0}]}],
    skins:[{name:'Pennant rig',skeleton:1,joints:[1,2]}],
    animations:[{name:'Raise pennant',samplers:[{input:times,output:translations,interpolation:'LINEAR'}],
      channels:[{sampler:0,target:{node:2,path:'translation'}}]}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1}}],
    textures:[{source:0}],images:[{mimeType:'image/png',bufferView:imageView}],
    buffers:[{byteLength:binaryLength}],bufferViews,accessors
  };
  const json = Buffer.from(JSON.stringify(doc));
  const paddedJson = Math.ceil(json.length/4)*4, paddedBin = Math.ceil(binaryLength/4)*4;
  const start = 28+paddedJson, glb = Buffer.alloc(start+paddedBin);
  glb.write('glTF'); glb.writeUInt32LE(2,4); glb.writeUInt32LE(glb.length,8);
  glb.writeUInt32LE(paddedJson,12); glb.write('JSON',16); glb.fill(32,20,20+paddedJson); glb.set(json,20);
  glb.writeUInt32LE(paddedBin,20+paddedJson); glb.write('BIN\0',24+paddedJson);
  parts.forEach((part,index)=>glb.set(part,start+bufferViews[index].byteOffset));
  return glb;
}
