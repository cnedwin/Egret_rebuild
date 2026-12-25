import type { DisplayObject, Scope } from '@egret/2d';
import type { ShaderFilter2D, ShaderMaterial2D } from '@egret/engine/shader2d';

/**
 * Where the views find the shaders of the market. It holds types only: the counter is tested without an engine, and on a
 * device that takes no custom shader the shelf stays empty and every view looks as it does without them.
 */
export interface MarketShaders {
  readonly ripple:ShaderMaterial2D;
  readonly shine:ShaderMaterial2D;
  readonly steam:ShaderMaterial2D;
  /** The drawing of a stall that is still closed, and the one that is just opening. */
  readonly closed:ShaderFilter2D;
  readonly opening:ShaderFilter2D;
}

let shelf:{readonly scope:Scope;readonly made:MarketShaders}|undefined;

export function shelve(scope:Scope,made:MarketShaders) {shelf={scope,made};}
/** The compiled shaders, or none. Asked again in every frame: they arrive while the title stands. */
export const shaders=()=>shelf?.scope.state==='open'?shelf.made:undefined;

/** Puts a material on an object, or takes it away. The values it was given for the one before go first. */
export function wear(node:DisplayObject,material:ShaderMaterial2D|null,values:Parameters<typeof give>[1]={}) {
  if(node.material===material)return;
  if(node.material)for(const name of Object.keys(node.material.uniforms))node.setShaderParameter(name,undefined);
  node.material=material;
  if(material)give(node,values);
}
/** The values of one object. Every other object with the same material keeps its own. */
export function give(node:DisplayObject,values:Readonly<Record<string,number|readonly number[]>>) {
  for(const [name,value] of Object.entries(values))node.setShaderParameter(name,value);
}

/** A band of lantern light over the one thing that is to do next. `area` is left, top, width and height. */
export function shine(node:DisplayObject,on:boolean,area:readonly number[],values:Readonly<Record<string,number>>={}) {
  const material=on?shaders()?.shine:undefined;
  if(material || node.material)wear(node,material??null,{area,...values});
}
