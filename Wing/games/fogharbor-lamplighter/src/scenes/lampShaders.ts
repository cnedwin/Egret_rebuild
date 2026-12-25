import type { PlayGame } from '@egret/2d';
import { createShaderFilter2D, createShaderMaterial2D, prepareShaders2D, type ShaderFilter2D, type ShaderMaterial2D } from '@egret/engine/shader2d';
import { hitFlash } from '../shaders/hitFlash.ts';
import { lampRim } from '../shaders/lampRim.ts';
import { mistFade } from '../shaders/mistFade.ts';
import { seaRipple } from '../shaders/seaRipple.ts';

/** The shaders of a voyage. One material serves every enemy of the sea; each enemy has its own values of it. */
export interface LampShaders {
  readonly flash:ShaderMaterial2D;
  readonly mist:ShaderMaterial2D;
  readonly ripple:ShaderMaterial2D;
  /** A rim for one figure: figures that glow at the same time each have a color and a strength of their own. */
  rim(tone:number):ShaderFilter2D;
}

const made=new WeakMap<object,{shaders?:LampShaders;ready:Promise<unknown>}>();

/**
 * Compiles the shaders while the voyage loads. A host that has no custom shaders, or whose driver refuses one, gives none
 * here for good: the views then keep the plain light, the sparks and the still sea they have without them.
 */
export function loadLampShaders(game:PlayGame):Promise<unknown> {
  const scope=game.scope;
  let entry=made.get(scope);
  if(!entry) {
    const flash=createShaderMaterial2D(scope,{shader:hitFlash});
    const mist=createShaderMaterial2D(scope,{shader:mistFade});
    const ripple=createShaderMaterial2D(scope,{shader:seaRipple});
    const rim=(tone:number)=>createShaderFilter2D(scope,{shader:lampRim,padding:9,uniforms:{tone}});
    const own:{shaders?:LampShaders;ready:Promise<unknown>}={ready:prepareShaders2D(game.browser,[flash,mist,ripple,rim(0xffffff)])
      .then(reports=>{if(reports.every(r=>r.state==='ready'))own.shaders={flash,mist,ripple,rim};},()=>{})};
    made.set(scope,entry=own);
  }
  return entry.ready;
}

/** The shaders of this voyage, once they are compiled. */
export const lampShaders=(game:PlayGame)=>made.get(game.scope)?.shaders;
