// The cut lines belong to the bundled moth, even if another 90 × 75 image
// replaces it under the same filename. Never fetch a foreign URL to check it.
export async function originalMoth(url:string,signal:AbortSignal):Promise<boolean>{
  try{
    if(!url.startsWith('data:') && new URL(url,document.baseURI).origin!==location.origin)return false;
    const bytes=new Uint8Array(await (await fetch(url,{signal})).arrayBuffer());
    return bytes.length===8340 &&
      (bytes.reduce((hash,b)=>Math.imul(hash^b,16777619),2166136261)>>>0)===3570004618;
  }catch{return false;}
}
