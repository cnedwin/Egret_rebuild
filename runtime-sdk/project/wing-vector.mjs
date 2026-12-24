// SPDX-License-Identifier: Apache-2.0
import {createImageData2D} from '@egret/engine';

// A radial gradient used by several sprites can consume the entire native
// packet even though capture has interned its geometry. Bake small local,
// monochromatic alpha meshes into reusable pages, retaining each transform,
// clip, opacity and z position. Textured and colored meshes are never baked.
const MIN_TRIANGLES = 512, MAX_EDGE = 512, MAX_PAGES = 8;
function byte(linear) {
  return Math.round(255 * (linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055));
}

function bake({positions:p,indices,lightColors:c,vertexCount,darkColors}) {
  if (darkColors?.some(value=>value !== 0) || !c || c.length !== 4 * vertexCount) return;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < vertexCount; i++) {
    if (c[i*4] !== c[0] || c[i*4+1] !== c[1] || c[i*4+2] !== c[2]) return;
    left = Math.min(left, p[i*2]);
    top = Math.min(top, p[i*2+1]);
    right = Math.max(right, p[i*2]);
    bottom = Math.max(bottom, p[i*2+1]);
  }
  const rect = {x:Math.floor(left)-1, y:Math.floor(top)-1};
  rect.width = Math.ceil(right) - rect.x + 1;
  rect.height = Math.ceil(bottom) - rect.y + 1;
  const width = rect.width * 2, height = rect.height * 2;
  if (!(width <= MAX_EDGE && height <= MAX_EDGE)) return;
  const pixels = new Uint8Array(width*height*4);
  const red = byte(c[0]), green = byte(c[1]), blue = byte(c[2]);
  let remaining = width*height*32;
  for (let i = 0; i < indices.length; i+=3) {
    const a = indices[i], b = indices[i+1], d = indices[i+2];
    const ax = 2*(p[a*2]-rect.x), ay = 2*(p[a*2+1]-rect.y);
    const bx = 2*(p[b*2]-rect.x), by = 2*(p[b*2+1]-rect.y);
    const dx = 2*(p[d*2]-rect.x), dy = 2*(p[d*2+1]-rect.y);
    const area = (by-dy)*(ax-dx)+(dx-bx)*(ay-dy);
    if (area === 0) continue;
    const x0 = Math.ceil(Math.min(ax,bx,dx)-.5), x1 = Math.max(ax,bx,dx)-.5;
    const y0 = Math.ceil(Math.min(ay,by,dy)-.5), y1 = Math.max(ay,by,dy)-.5;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (--remaining < 0) return;
      const u = ((by-dy)*(x+.5-dx)+(dx-bx)*(y+.5-dy))/area;
      const v = ((dy-ay)*(x+.5-dx)+(ax-dx)*(y+.5-dy))/area;
      const w = 1-u-v;
      if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue;
      const at = (y*width+x)*4;
      const alpha = Math.round(255*(u*c[a*4+3]+v*c[b*4+3]+w*c[d*4+3]));
      // A filled gradient covers each point once. Never flatten overlapping
      // translucent shapes with distinct alpha into a single coverage value.
      if (pixels[at+3] && pixels[at+3] !== alpha) return;
      pixels[at] = red;
      pixels[at+1] = green;
      pixels[at+2] = blue;
      pixels[at+3] = alpha;
    }
  }
  return {rect,source:createImageData2D({width,height,pixels})};
}

export function wingVectors(services) {
  const cache = new Map();
  let last, result;
  function dispose() {
    for (const entry of cache.values()) entry.page.release();
    cache.clear();
    last = result = undefined;
  }
  services.scope.use({dispose});
  return frame => {
    if (frame === last) return result;
    const count = new Map();
    for (const cmd of frame.commands) {
      if (cmd.kind !== 'mesh') continue;
      const mesh = frame.geometries[cmd.geometryIndex];
      if (mesh.triangleCount < MIN_TRIANGLES || frame.materials[cmd.materialIndex].blend !== 'normal' ||
          frame.pages[frame.regions[cmd.regionIndex].pageIndex].builtin !== 'solid-white') continue;
      count.set(mesh,(count.get(mesh) ?? 0)+1);
    }
    for (const [mesh,entry] of cache) {
      if (count.get(mesh) > 1) continue;
      entry.page.release();
      cache.delete(mesh);
    }
    for (const [mesh,uses] of count) {
      if (uses < 2 || cache.has(mesh) || cache.size >= MAX_PAGES) continue;
      const stamp = bake(mesh);
      if (stamp) cache.set(mesh,{...stamp,page:services.publishTransientPage(stamp.source)});
    }
    last = frame;
    if (!cache.size) return result = frame;
    const pages = [...frame.pages], regions = [...frame.regions], materials = [...frame.materials];
    const table = new Map();
    for (const [mesh,{source,rect}] of cache) {
      const pageIndex = pages.push({source}) - 1;
      const {width,height} = source;
      const regionIndex = regions.push({pageIndex,packed:{x:0,y:0,width,height},logicalWidth:width,
        logicalHeight:height,quarterTurn:0,trimX:0,trimY:0}) - 1;
      table.set(mesh,{regionIndex,rect});
    }
    const commands = frame.commands.map(cmd => {
      if (cmd.kind !== 'mesh' || cmd.shader !== undefined) return cmd;
      const stamp = table.get(frame.geometries[cmd.geometryIndex]);
      if (!stamp || frame.pages[frame.regions[cmd.regionIndex].pageIndex].builtin !== 'solid-white' ||
          frame.materials[cmd.materialIndex].blend !== 'normal') return cmd;
      const materialIndex = materials.push({...frame.materials[cmd.materialIndex],
        filter:'linear',magFilter:'linear',minFilter:'linear'})-1;
      const {geometryIndex,...draw} = cmd;
      return {...draw,...stamp,kind:'image',materialIndex};
    });
    return result = {...frame,commands,pages,regions,materials};
  };
}
