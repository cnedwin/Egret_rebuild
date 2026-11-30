// SPDX-License-Identifier: Apache-2.0
// A browser reference adapter with the same declared-file and owned chunk contract.
const blockSize=65536, directLimit=256*1024;
function assetName(name) {
  return typeof name==='string' && name.length>0 && name.split('/').every(part=>part && part!=='.' && part!=='..' && !/[\\%?#:]/.test(part));
}
const missing=name=>Object.assign(new Error('Undeclared or missing game asset: '+name),{name:'NotFoundError'});
function check(signal){if(signal?.aborted)throw signal.reason??new DOMException('Canceled','AbortError');}
export function createBrowserProjectAssets(base,files,lifetime,fetchFile=globalThis.fetch.bind(globalThis)) {
  const declared=new Set(files);
  if(declared.size!==files.length||files.some(name=>!assetName(name)))throw new TypeError('Invalid declared browser project assets');
  async function* readChunks(name,signal) {
    check(lifetime);check(signal);
    if(!declared.has(name))throw missing(name);
    // Engine CancellationSignal is DOM-free. Bridge its listener to a real
    // AbortController and detach both listeners on completion or early return.
    const controller=new AbortController(),abortLife=()=>controller.abort(lifetime.reason),
      abortRead=()=>controller.abort(signal.reason);
    lifetime.addEventListener('abort',abortLife,{once:true});
    signal?.addEventListener('abort',abortRead,{once:true});
    let reader;
    try {
      check(lifetime);check(signal);
      const target=new URL(name.split('/').map(encodeURIComponent).join('/'),base);
      const request=await fetchFile(target,{signal:controller.signal,redirect:'error'});
      if(!request.ok){
        await request.body?.cancel();
        if(request.status===404)throw missing(name);
        throw Error('Game asset HTTP '+request.status+': '+name);
      }
      reader=request.body?.getReader();
      if(!reader)throw Error('Browser asset stream unavailable');
      while(true) {
        const {done,value}=await reader.read();
        if(done)break;
        check(lifetime);check(signal);
        for(let offset=0;offset<value.length;offset+=blockSize) {
          check(lifetime);check(signal);
          yield value.slice(offset,offset+blockSize);
        }
      }
    } finally {
      lifetime.removeEventListener('abort',abortLife);
      signal?.removeEventListener('abort',abortRead);
      if(reader)try {await reader.cancel();} finally {reader.releaseLock();}
    }
  }
  async function readLimited(name,limit,signal) {
    const rows=[];let length=0;
    for await(const chunk of readChunks(name,signal)) {
      length+=chunk.length;
      if(length>limit)throw new RangeError('Browser game asset exceeds direct read limit: '+name);
      rows.push(chunk);
    }
    const bytes=new Uint8Array(length);
    let offset=0;
    for(const row of rows){bytes.set(row,offset);offset+=row.length;}
    return bytes;
  }
  return Object.freeze({readChunks,
    readBytes:(name,signal)=>readLimited(name,directLimit,signal),
    async readText(name,signal){return new TextDecoder('utf-8',{fatal:true}).decode(await readLimited(name,1024*1024,signal));}
  });
}
