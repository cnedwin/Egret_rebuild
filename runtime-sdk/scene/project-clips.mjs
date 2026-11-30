// SPDX-License-Identifier: Apache-2.0
// EGR7 carries exact logical-stage inverse rectangles. Clip identities are
// frame-local, never texture/resource IDs or external scene handles.
export const AFFINE_MAGIC=0x37524745;
export const AFFINE_DRAW=256;
export const MAX_CLIP_SETS=128;
export const MAX_AFFINE_RECTS=8;
const LIMIT=16777216;
const empty=()=>({clip:[0,0,0,0],id:0});
const valid=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=LIMIT;

export function nonAxisClip({matrix:m}){
  return !(m.b===0&&m.c===0)&&!(m.a===0&&m.d===0);
}

/** Supply the old axis-only intersection, which remains the exact scissor.
 * A rotated rectangle is not reduced to its bounding box: the native shader
 * tests every inverse rectangle at the logical-stage pixel center.
 */
export function createProjectClipTable(){
  const keys=new Map(),sets=[];
  let byteLength=8;
  function plan(clips,axisBounds){
    if(!Array.isArray(clips))throw TypeError('Invalid project clip stack');
    const rows=[];
    let emptyArea=false,affineCount=0;
    for(const {matrix:m,rect:r} of clips){
      if(!nonAxisClip({matrix:m}))continue;
      if(++affineCount>MAX_AFFINE_RECTS)throw RangeError('Project affine clip rectangle limit exceeded');
      if(!r||![m.a,m.b,m.c,m.d,m.tx,m.ty,r.x,r.y,r.width,r.height].every(valid))
        throw RangeError('Invalid project affine clip transform or bounds');
      if(r.width<0||r.height<0)throw RangeError('Invalid project affine clip bounds');
      for(const x of [r.x,r.x+r.width])for(const y of [r.y,r.y+r.height]){
        if(![m.a*x+m.c*y+m.tx,m.b*x+m.d*y+m.ty].every(valid))
          throw RangeError('Invalid project affine clip corners');
      }
      const determinant=m.a*m.d-m.b*m.c;
      // No local area or rank means there is no interactive or visible
      // interior. Keep the ordinary empty scissor without allocating a set.
      if(r.width===0||r.height===0||determinant===0){emptyArea=true;continue;}
      if(!Number.isFinite(determinant)||Math.abs(determinant)<1e-12)
        throw RangeError('Unrepresentable project affine clip inverse');
      const a=m.d/determinant,b=-m.b/determinant,c=-m.c/determinant,d=m.a/determinant;
      const row=[a,b,c,d,-a*m.tx-c*m.ty,-b*m.tx-d*m.ty,r.x,r.y,r.width,r.height]
        .map(value=>{const rounded=Math.fround(value);return rounded===0?0:rounded;});
      if(!row.every(valid)||row[8]<=0||row[9]<=0||row[0]*row[3]-row[1]*row[2]===0||
          (row[1]===0&&row[2]===0)||(row[0]===0&&row[3]===0)||
          ![row[6]+row[8],row[7]+row[9]].every(valid))
        throw RangeError('Unrepresentable project affine clip inverse or bounds');
      rows.push(row);
    }
    if(emptyArea||axisBounds[0]===axisBounds[2]||axisBounds[1]===axisBounds[3])return empty();
    // Use the axis-only prefilter. The rotated stack is independent of the
    // drawable's geometry, so effects and meshes share these exact values.
    if(rows.length===0)return {clip:axisBounds,id:0};
    const key=rows.flat().join(',');
    let id=keys.get(key);
    if(id===undefined){
      if(sets.length>=MAX_CLIP_SETS)throw RangeError('Project affine clip set limit exceeded');
      id=sets.length+1;keys.set(key,id);sets.push(rows);
      byteLength+=4+40*rows.length;
    }
    return {clip:axisBounds,id};
  }
  return {
    plan,get length(){return sets.length;},get byteLength(){return sets.length?byteLength:0;},
    write(view,offset){
      if(!sets.length)return offset;
      view.setUint32(offset,sets.length,true);view.setUint32(offset+4,byteLength,true);
      let at=offset+8;
      for(const rows of sets){
        view.setUint32(at,rows.length,true);at+=4;
        for(const row of rows)for(const value of row){view.setFloat32(at,value,true);at+=4;}
      }
      return at;
    }
  };
}
