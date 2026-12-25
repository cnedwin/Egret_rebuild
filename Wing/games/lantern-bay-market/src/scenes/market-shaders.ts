import type { PlayGame } from '@egret/2d';
import { createShaderFilter2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { bayRipple } from '../shaders/bayRipple.ts';
import { lanternShine } from '../shaders/lanternShine.ts';
import { steamRise } from '../shaders/steamRise.ts';
import { underglaze } from '../shaders/underglaze.ts';
import { shelve } from './shader-shelf.ts';

let owner:unknown;

/** Compiles the shaders while the title shows. Nothing waits for them, and nothing is missing when a device refuses them. */
export async function prepareMarketShaders(game:PlayGame) {
  const {scope}=game;
  // Each page of the market sets the game up again. Its scope stays the same, and the shaders last as long.
  if(owner===scope)return;
  owner=scope;
  const made={
    ripple:createShaderMaterial2D(scope,{shader:bayRipple}),
    shine:createShaderMaterial2D(scope,{shader:lanternShine}),
    steam:createShaderMaterial2D(scope,{shader:steamRise}),
    closed:createShaderFilter2D(scope,{shader:underglaze}),
    opening:createShaderFilter2D(scope,{shader:underglaze}),
  };
  try {
    const reports=await prepareShaders2D(game.browser,Object.values(made));
    if(reports.every(report=>report.state==='ready'))shelve(scope,made);
  } catch {
    // A host without custom shaders draws the market as it is painted.
  }
}
