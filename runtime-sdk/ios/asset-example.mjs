// SPDX-License-Identifier: Apache-2.0
// Same shared reader exercise is used by the asset-driven customer entry and native QA.
export async function readExampleLevel(assets) {
  const source=await assets.readText('level.json');
  const level=JSON.parse(source);
  const textBytes=await assets.readBytes('level.json');
  const uri=encodeURIComponent(source);
  let byteIndex=0;
  for(let at=0;at<uri.length;at++) {
    let value=uri.charCodeAt(at);
    if(uri[at]==='%') {value=Number.parseInt(uri.slice(at+1,at+3),16);at+=2;}
    if(textBytes[byteIndex++]!==value) throw Error('UTF-8 and binary asset reads differ');
  }
  if(byteIndex!==textBytes.length)throw Error('UTF-8 asset byte count differs');
  if(level.label!=='白鹭😀' || !Number.isInteger(level.color) || !Number.isInteger(level.x) ||
    textBytes.length<level.label.length) throw Error('Invalid packaged example level');
  let missing=false, oversize=false, canceled=false, interrupted=false;
  try { await assets.readText('unknown.json'); } catch(error) { if(error.name!=='NotFoundError') throw error; missing=true; }
  try { await assets.readBytes('map.bin'); } catch(error) { if(error.name!=='RangeError') throw error; oversize=true; }
  const abort=new AbortController();
  const canceledRead=assets.readChunks('map.bin',abort.signal).next();
  abort.abort();
  try {await canceledRead;} catch(error) {if(error.name!=='AbortError') throw error;canceled=true;}
  const controller=new AbortController();
  const partial=assets.readChunks('map.bin',controller.signal);
  if((await partial.next()).value.length!==65536) throw Error('Invalid first chunk');
  const pending=partial.next();
  controller.abort();
  try {await pending;} catch(error) {if(error.name!=='AbortError') throw error;interrupted=true;}
  let bytes=0,chunks=0;
  for await (const data of assets.readChunks('map.bin')){
    for(let index=0;index<data.length;index++) {
      if(data[index]!==((bytes+index)*17)%251) throw Error('Packaged binary content differs');
    }
    bytes+=data.length; chunks++;
  }
  let nativeRange=false;
  if(typeof assets.readRangeChunks==='function'){
    const start=65530,length=70000;let at=0;
    for await(const data of assets.readRangeChunks('map.bin',start,length)){
      for(let index=0;index<data.length;index++)if(data[index]!==((start+at+index)*17)%251)throw Error('Native range differs');
      at+=data.length;
    }
    if(at!==length)throw Error('Native range length differs');nativeRange=true;
  }
  const retried=bytes===262147&&chunks===5;
  if(!missing||!oversize||!canceled||!interrupted||!retried) throw Error('Incomplete packaged asset exercise');
  return {level,receipt:{label:level.label,bytes,chunks,missing,oversize,canceled,interrupted,retried,...(nativeRange&&{nativeRange:true})}};
}
