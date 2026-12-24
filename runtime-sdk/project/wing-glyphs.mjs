// SPDX-License-Identifier: Apache-2.0
import {copyImageData2DPixels, EgretError, Scope} from '@egret/engine';
import {parseBitmapFont} from '@egret/engine/bitmapfont';

const integer = (x,low,high)=>Number.isSafeInteger(x) && x>=low && x<=high;
const invalid = ()=>new EgretError('BROWSER_GAME_OPTIONS_INVALID');

// Fixed counters reuse one bitmap page. Native raster ports draw from the top
// of each run, so translate the shared alphabetic baseline by its own ascent.
export async function wingGlyphFont({scope,raster,views}, media, options) {
  if (!options || typeof options!=='object') throw invalid();
  const {scope:owner=views.scope, characters, fontSize:size=32, fontWeight:weight=400, italic=false,
    strokeWidth=0,strokeColor=0,fontFamily,fontFamilies} = options;
  const families = fontFamily===undefined ? (fontFamilies??['sans-serif']) : [fontFamily];
  if (!(owner instanceof Scope) || owner.state!=='open' || scope.state!=='open' ||
      typeof characters!=='string' || !integer(characters.length,1,128) ||
      !integer(size,1,128) || !integer(weight,1,1000) || typeof italic!=='boolean' ||
      !Number.isFinite(strokeWidth) || strokeWidth<0 || strokeWidth>16 || !integer(strokeColor,0,0xffffff) ||
      (fontFamily!==undefined && fontFamilies!==undefined) ||
      !Array.isArray(families) || !integer(families.length,1,16)) throw invalid();
  for (const family of families) {
    if (typeof family!=='string' || !integer(family.length,1,256) || /[\x00-\x1f\x7f]/.test(family)) throw invalid();
  }
  const chars=[...characters];
  if (chars.length>64 || new Set(chars).size!==chars.length ||
      /[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]/u.test(characters)) throw invalid();
  const face=families[0];
  const runs=chars.map(text=>({text,fontFamily:face,size,weight,italic}));
  const ink=raster.measureTextInk(runs);
  const half=Math.max(...ink.map(m=>Math.max(m.width/2,m.width/2-m.left,m.right-m.width/2)));
  const pad=strokeWidth+2;
  const cellW=Math.ceil(2*(half+pad));
  const base=Math.ceil(Math.max(size*.75,...ink.map(m=>-m.top))+pad);
  const cellH=base+Math.ceil(Math.max(size*.25,...ink.map(m=>m.bottom))+pad);
  const min=Math.ceil(chars.length/Math.floor(4096/cellH));
  const max=Math.min(chars.length,Math.floor(4096/cellW));
  if (min>max || max<1 || !Number.isFinite(min+max)) throw invalid();
  const columns=Math.min(max,Math.max(min,Math.ceil(Math.sqrt(chars.length*cellH/cellW))));
  const width=columns*cellW, height=Math.ceil(chars.length/columns)*cellH;
  // No picture of the engine is larger. A player with little room refuses its page by itself.
  if (width>4096 || height>4096) throw invalid();
  const glyphs=chars.map((c,i)=>({id:c.codePointAt(0),x:i%columns*cellW,y:Math.floor(i/columns)*cellH,
    width:cellW,height:cellH,xoffset:0,yoffset:0,xadvance:cellW,page:0}));
  const font=parseBitmapFont({info:{face,size},common:{lineHeight:cellH,base,scaleW:width,scaleH:height},
    pages:['wing-glyphs'],chars:glyphs,kernings:[]});
  const stroke='#'+strokeColor.toString(16).padStart(6,'0');
  // Keep each native call within the portable raster budget of one megapixel.
  const pixels=new Uint8Array(width*height*4);
  const rows=Math.floor(1048576/(width*cellH));
  if (!rows) throw invalid();
  for (let first=0;first<chars.length;first+=rows*columns) {
    const top=glyphs[first].y;
    const batch=runs.slice(first,first+rows*columns).map((run,j)=>{
      const i=first+j, m=ink[i];
      return {...run,x:glyphs[i].x+(cellW-m.width)/2,y:glyphs[i].y-top+base-m.ascent,
        maxWidth:Math.max(1,m.width),color:'#ffffff',strokeWidth,strokeColor:stroke};
    });
    const image=raster.drawText(width, Math.min(height-top,rows*cellH),batch);
    pixels.set(copyImageData2DPixels(image),top*width*4);
  }
  const lease=await media.textureFromPixels(width,height,pixels,owner);
  try {
    if (owner.state!=='open' || scope.state!=='open') throw new EgretError('SCOPE_CLOSED');
    return Object.freeze({font,pages:Object.freeze([lease]),dispose(){lease.release();}});
  } catch (error) {
    lease.release();
    throw error;
  }
}
