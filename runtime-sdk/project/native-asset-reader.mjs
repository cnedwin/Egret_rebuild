// SPDX-License-Identifier: Apache-2.0
import {copyImageData2DPixels} from '@egret/engine';

const MAX_READ=64*1024*1024;
const MAX_OFFSET=0x7fffffff;
const canonical=name=>typeof name==='string'&&name.length<=1024&&name.length>0&&
  !/[\\\x00-\x1f\x7f]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');

function utf8(bytes){
  if(typeof TextDecoder==='function')return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  // Trimmed V8 and JSVM need not provide the WHATWG decoder.
  const parts=[];let part='';
  for(let i=0;i<bytes.length;){
    const first=bytes[i++];let count=0,code=first;
    if(first>=0xc2&&first<=0xdf){count=1;code=first&31;}
    else if(first>=0xe0&&first<=0xef){count=2;code=first&15;}
    else if(first>=0xf0&&first<=0xf4){count=3;code=first&7;}
    else if(first>=0x80)throw new TypeError('Invalid UTF-8');
    const initialCount=count;
    if(i+count>bytes.length)throw new TypeError('Truncated UTF-8');
    while(count--){const next=bytes[i++];if((next&0xc0)!==0x80)throw new TypeError('Invalid UTF-8');code=code*64+(next&63);}
    if((initialCount===2&&code<0x800)||(initialCount===3&&code<0x10000)||(code>=0xd800&&code<=0xdfff)||code>0x10ffff)
      throw new TypeError('Invalid UTF-8 code point');
    part+=String.fromCodePoint(code);
    if(part.length>=8192){parts.push(part);part='';}
  }
  return parts.join('')+part;
}

/** A host-neutral packaged counterpart to an HTTP asset reader. Its trusted
 * index contains artifact lengths, not remote URLs or a filesystem escape. */
export function createNativeAssetReader(host,{index,prefix='assets/'}={}){
  if(!host?.assets||!index||typeof index!=='object'||Array.isArray(index)||
     typeof prefix!=='string'||(prefix!==''&&(!prefix.endsWith('/')||!canonical(prefix.slice(0,-1)))))
    throw new TypeError('Expected native packaged asset index');
  const records=new Map();
  for(const [key,size] of Object.entries(index)){
    if(!canonical(key)||!Number.isSafeInteger(size)||size<0||size>MAX_OFFSET)throw new RangeError('Invalid packaged asset length');
    records.set(key,size);
  }
  const path=name=>canonical(name)?prefix+name:undefined;
  const check=signal=>{if(host.signal?.aborted)throw host.signal.reason;if(signal?.aborted)throw signal.reason;};
  async function readBytes(name,{signal,range,version}={}){
    check(signal);
    const key=path(name),total=records.get(key);
    if(total===undefined)return {status:404};
    // A package is immutable; a string version hint is not a URL query or new resource identity.
    if(version!==undefined&&typeof version!=='string')throw new TypeError('Invalid packaged asset version hint');
    let start=0,length=total;
    if(range!==undefined){
      if(!range||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||
         range.total!==total||range.start<0||range.end<range.start||range.end>=total)return {status:416};
      start=range.start;length=range.end-start+1;
    }
    if(length>MAX_READ)throw new RangeError('Packaged asset read exceeds 64 MiB');
    if(!length)return {status:200,offset:0,bytes:new ArrayBuffer(0)};
    let cursor=0,outputAt=0;
    const direct=range!==undefined&&typeof host.assets.readRangeChunks==='function';
    const chunks=direct?host.assets.readRangeChunks(key,start,length,signal):host.assets.readChunks(key,signal);
    // Exact-sized output, with at most one additional owned native chunk.
    // Legacy hosts discard prefix chunks without assembling the whole file.
    const output=new Uint8Array(length);
    for await(const chunk of chunks){
      check(signal);
      if(!(chunk instanceof Uint8Array)||chunk.length===0||chunk.length>65536)throw new Error('Invalid packaged asset chunk');
      if((direct||range===undefined)&&chunk.length>length-outputAt)throw new Error('Native packaged read exceeded requested length');
      const from=direct?0:Math.max(0,start-cursor);
      const count=Math.min(Math.max(0,chunk.length-from),length-outputAt);
      if(count){output.set(chunk.subarray(from,from+count),outputAt);outputAt+=count;}
      cursor+=chunk.length;
      // A legacy partial range may end inside a chunk. Whole-file reads
      // instead continue to EOF so an inconsistent manifest cannot hide bytes.
      if(outputAt===length&&range!==undefined)break;
    }
    check(signal);
    if(outputAt!==length)throw new Error('Packaged asset truncated: '+key);
    return {status:range===undefined?200:206,offset:start,bytes:output.buffer};
  }
  return Object.freeze({
    readBytes,
    async readJson(name,{signal,version}={}){
      check(signal);const key=path(name),size=records.get(key);
      if(size===undefined)return {status:404};
      let text;
      if(size<=256*1024&&typeof host.assets.readText==='function')text=await host.assets.readText(key,signal);
      else{const answer=await readBytes(name,{signal,version});text=utf8(new Uint8Array(answer.bytes));}
      check(signal);return {status:200,value:JSON.parse(text.charCodeAt(0)===0xfeff?text.slice(1):text)};
    },
    async decodeImage(encoded,{mimeType,signal}={}){
      check(signal);
      if(!host.images?.decode)throw Object.assign(new Error('Native image decoding unavailable'),{name:'NotSupportedError'});
      if(mimeType!==undefined&&!['image/png','image/jpeg','image/webp'].includes(mimeType))throw new TypeError('Unsupported native image hint');
      const bytes=encoded instanceof Uint8Array?encoded:new Uint8Array(encoded);
      const image=await host.images.decode(bytes,signal);check(signal);
      let data=copyImageData2DPixels(image);
      host.images.release?.(image);
      // A typed RGBA texture source retains the original decoded pixels. Owners
      // call close only after releasing the Texture3D (or failed candidate).
      return Object.freeze({width:image.width,height:image.height,get data(){if(!data)throw new Error('Native image closed');return data;},close(){data=undefined;}});
    }
  });
}
