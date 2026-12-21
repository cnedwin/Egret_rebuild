// SPDX-License-Identifier: Apache-2.0
import {createImageData2D} from '@egret/engine';

const MAX_PIXELS=1024*1024, MAX_FILE=8*1024*1024;
const PNG_SIGNATURE=[137,80,78,71,13,10,26,10];
const base64Alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// JSCore and JSVM need not ship the modern String.isWellFormed or byte codecs.
function wellFormed(text) {
  for(let i=0;i<text.length;i++){
    const code=text.charCodeAt(i);
    if(code>=0xd800&&code<=0xdbff){
      const low=text.charCodeAt(++i);
      if(!(low>=0xdc00&&low<=0xdfff))return false;
    }else if(code>=0xdc00&&code<=0xdfff)return false;
  }
  return true;
}
function rgb(value) {
  if(typeof value!=='string'||!/^#[0-9a-fA-F]{6}$/.test(value))throw TypeError('Expected #RRGGBB');
  return 0xff000000+Number.parseInt(value.slice(1),16);
}
function png(bytes) {return PNG_SIGNATURE.every((value,i)=>bytes[i]===value);}
function decodeBase64(value) {
  if(typeof value!=='string'||value.length>87384||value.length%4||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw TypeError('Invalid BitmapData PNG Base64');
  const padding=value.endsWith('==')?2:value.endsWith('=')?1:0;
  const bytes=new Uint8Array(value.length/4*3-padding);
  let target=0;
  for(let offset=0;offset<value.length;offset+=4){
    let bits=0;
    for(let i=0;i<4;i++)bits=(bits<<6)|Math.max(0,base64Alphabet.indexOf(value[offset+i]));
    for(let shift=16;shift>=0&&target<bytes.length;shift-=8)bytes[target++]=(bits>>>shift)&255;
  }
  return bytes;
}

/** A bounded, owned whole-run raster adapter. Only platform font shaping,
 * drawing and grapheme segmentation are native; the game still owns layout.
 * `maxRunSize` is the largest run size in raster pixels, a font size times the
 * density it is drawn at: 256 unless a host that draws text denser asks for up to 1,024. */
export function createPortableRunRaster(native,host,images,platform,graphemeEnds,{maxRunSize=256}={}) {
  if(!images||!['measureText','measureTextInk','drawText'].every(method=>typeof native?.[method]==='function')||
    typeof graphemeEnds!=='function')return undefined;
  if(!Number.isInteger(maxRunSize)||maxRunSize<256||maxRunSize>1024)throw RangeError('Invalid '+platform+' run size limit');
  const invalid=message=>{throw new RangeError(message);};
  const check=signal=>{
    if(host.signal.aborted)throw host.signal.reason;
    if(signal?.aborted)throw signal.reason;
  };
  function dimensions(width,height){
    if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=4096)||width*height>MAX_PIXELS)
      invalid('Invalid '+platform+' raster dimensions');
  }
  function number(value,min,max){
    if(!Number.isFinite(value)||value<min||value>max)invalid('Invalid '+platform+' raster number');
    return value;
  }
  function normalize(runs,painted) {
    if(!Array.isArray(runs)||runs.length>256)invalid('Too many '+platform+' text runs');
    let units=0;
    return Array.from(runs,run=>{
      const {text,size,weight=400,fontFamily='sans-serif',italic=false}=run;
      if(typeof text!=='string'||text.length>4096||text.includes('\0')||!wellFormed(text)||
        typeof fontFamily!=='string'||!fontFamily||fontFamily.length>256||fontFamily.includes('\0')||!wellFormed(fontFamily)||
        !Number.isInteger(weight)||typeof italic!=='boolean')throw TypeError('Invalid '+platform+' text run');
      if((units+=text.length+fontFamily.length)>43690)invalid(platform+' text run budget exceeded');
      const result={text,fontFamily,italic,size:number(size,1,maxRunSize),weight:number(weight,1,1000)};
      return painted?{...result,x:number(run.x,-4096,4096),y:number(run.y,-4096,4096),
        maxWidth:number(run.maxWidth,0,4096),color:rgb(run.color),strokeWidth:number(run.strokeWidth??0,0,512),
        strokeColor:rgb(run.strokeColor??'#000000')}:result;
    });
  }
  function decodePng(bytes,signal){
    check(signal);
    if(!png(bytes))throw Error(platform+' raster requires encoded PNG');
    const image=images.decode(bytes,signal);
    dimensions(image.width,image.height);
    return image;
  }
  async function loadPng(path,width,height,signal){
    dimensions(width,height);
    check(signal);
    const parts=[];
    let count=0;
    // The existing manifest reader owns the request and its abort/close path.
    for await(const part of host.assets.readChunks(path,signal)){
      check(signal);
      count+=part.length;
      if(count>MAX_FILE)invalid(platform+' encoded PNG exceeds 8 MiB');
      parts.push(part);
    }
    const bytes=new Uint8Array(count);
    let at=0;
    for(const part of parts){bytes.set(part,at);at+=part.length;}
    const image=decodePng(bytes,signal);
    if(image.width!==width||image.height!==height)throw Error(platform+' PNG dimensions differ from the request');
    return image;
  }
  function measureText(runs){
    check();
    const normalized=normalize(runs,false);
    check();
    const values=native.measureText(normalized);
    check();
    if(!Array.isArray(values)||values.length!==normalized.length||!Array.from(values).every(v=>Number.isFinite(v)&&v>=0))
      throw Error('Invalid '+platform+' text widths');
    return values;
  }
  function measureTextInk(runs){
    check();
    const normalized=normalize(runs,false);
    check();
    const values=native.measureTextInk(normalized);
    check();
    if(!Array.isArray(values)||values.length!==normalized.length||!Array.from(values).every(v=>v&&
      ['width','ascent','descent','left','top','right','bottom'].every(key=>Number.isFinite(v[key]))&&
      v.width>=0&&v.ascent>=0&&v.descent>=0&&v.left<=v.right&&v.top<=v.bottom))
      throw Error('Invalid '+platform+' text metrics');
    return values;
  }
  return Object.freeze({
    loadPng,
    decodeBitmapPng(data){
      check();
      const bytes=decodeBase64(data);
      if(bytes.length<24||bytes.length>65536)invalid('BitmapData PNG exceeds 64 KiB or is truncated');
      return decodePng(bytes);
    },
    measureText,
    measureTextInk,
    graphemes(text){
      check();
      if(typeof text!=='string'||text.length>8192||!wellFormed(text))invalid('Invalid '+platform+' grapheme input');
      const ends=graphemeEnds(text);
      check();
      if(!Array.isArray(ends)||(ends.at(-1)??0)!==text.length||!Array.from(ends).every((end,i)=>{
        const next=text.charCodeAt(end);
        return Number.isInteger(end)&&end>(ends[i-1]??0)&&end<=text.length&&!(next>=0xdc00&&next<=0xdfff);
      }))throw Error('Invalid '+platform+' grapheme boundaries');
      return ends.map((end,i)=>text.slice(ends[i-1]??0,end));
    },
    drawText(width,height,runs){
      check();
      dimensions(width,height);
      const normalized=normalize(runs,true);
      check();
      const result=native.drawText(width,height,normalized);
      check();
      if(!result||result.width!==width||result.height!==height)throw Error('Invalid '+platform+' text bitmap dimensions');
      return createImageData2D(result);
    }
  });
}
