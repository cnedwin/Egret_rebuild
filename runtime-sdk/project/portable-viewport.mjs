// SPDX-License-Identifier: Apache-2.0
const finitePositive=value=>Number.isFinite(value)&&value>0;
const bound=value=>Number.isInteger(value)&&value>0&&value<=16384;

/**
 * Checks what a host measured of the surface that its game fills, and freezes it. Every player tells it in the same way:
 * `{revision, width, height, pixelWidth, pixelHeight, pixelRatio, insets: {left, top, right, bottom}}`, with a revision
 * that grows by each change, sizes and insets in units of the screen, and the size of the surface in pixels.
 */
export function checkViewport(value,platform='Native') {
  if(!value||!Number.isSafeInteger(value.revision)||value.revision<1||
    !bound(value.pixelWidth)||!bound(value.pixelHeight)||
    !finitePositive(value.width)||!finitePositive(value.height)||!finitePositive(value.pixelRatio)||
    value.pixelRatio>16||Math.abs(value.width*value.pixelRatio-value.pixelWidth)>.05||
    Math.abs(value.height*value.pixelRatio-value.pixelHeight)>.05||
    !value.insets||!['left','top','right','bottom'].every(key=>Number.isFinite(value.insets[key])&&value.insets[key]>=0)||
    value.insets.left+value.insets.right>value.width+.05||value.insets.top+value.insets.bottom>value.height+.05)
    throw Error('Invalid '+platform+' measured viewport');
  return Object.freeze({revision:value.revision,width:value.width,height:value.height,pixelWidth:value.pixelWidth,pixelHeight:value.pixelHeight,
    pixelRatio:value.pixelRatio,insets:Object.freeze({left:value.insets.left,top:value.insets.top,right:value.insets.right,bottom:value.insets.bottom})});
}

/** The UI thread of a player publishes one immutable measured surface snapshot, or `null` before the first. */
export function readNativeViewport(native,platform,{allowPending=false}={}) {
  if(typeof native?.projectViewportVersion!=='function'||native.projectViewportVersion()!==1||
      typeof native.projectViewport!=='function')
    throw Error(platform+' dynamic viewport profile is not available');
  const raw=native.projectViewport();
  if(raw==='null'&&allowPending)return undefined;
  if(typeof raw!=='string'||raw.length>1024)throw Error('Invalid '+platform+' measured viewport');
  return checkViewport(JSON.parse(raw),platform);
}
export const readAndroidViewport=(native,options)=>readNativeViewport(native,'Android',options);

function wait(signal) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},16);
    signal.addEventListener('abort',stop,{once:true});
  });
}
export async function waitNativeViewport(native,signal,platform) {
  for(let attempt=0;attempt<1875;attempt++) {
    if(signal.aborted)throw signal.reason;
    const snapshot=readNativeViewport(native,platform,{allowPending:true});
    if(snapshot)return snapshot;
    await wait(signal);
  }
  throw Error(platform+' measured viewport was not published');
}
export const waitAndroidViewport=(native,signal)=>waitNativeViewport(native,signal,'Android');
