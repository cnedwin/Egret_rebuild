import { Mesh3D, type PlayThing3D } from '@egret/3d';
import type { Content } from './content.ts';
import type { Game, Wing } from './data.ts';
import { mobilePresentation } from './stage.ts';
import { adaptiveTier } from './combatFeel.ts';

type Tier = Content['qualityTiers'][number];
type Reflection = { update(dt:number,x?:number,z?:number):void; setWaterQuality?: (row: Tier) => void };
let current: Tier | undefined;
let telemetry: Record<string, number | string> = {};
export const arenaQualitySnapshot = () => telemetry;
export const arenaQualityTier = (g: Game, c: Content) => current ??
  c.qualityTiers[g.app.quality === 'low' ? 0 : g.app.quality === 'medium' ? 1 : 2];

/** The device fixes the simulation capacity at embarkation. This controller only
 * changes presentation budgets and reads the browser clock, never simulated dt. */
export function arenaQuality(g: Game, w: Wing, c: Content, island: Reflection, hero: PlayThing3D, inactive:()=>boolean) {
  const initial = g.app.quality, renderer = g.app.renderer, shadow = g.sun.shadow;
  const initialShadow = { extent:shadow.extent, mapSize:shadow.mapSize };
  const post = renderer.postProcess;
  const initialPost = { enabled:post.enabled, bloom:post.bloom, bloomLevels:post.bloomLevels, ssao:post.ssao };
  const initialShadows = renderer.shadowsEnabled;
  const scenery: Mesh3D[] = [];
  g.scene.traverse(node => {
    if (node === hero.node) return false;
    if (node instanceof Mesh3D && node.castShadow) scenery.push(node);
  });
  const deviceTier = initial === 'low' ? 0 : initial === 'medium' ? 1 : 2;
  // Fast-forward shares the main thread with hundreds of combat steps per draw.
  const ceiling = mobilePresentation() ? 0 : w.autoplay ? 1 : 2;
  const index = Math.min(ceiling, deviceTier);
  const governor = adaptiveTier(index, c.rules, ceiling);
  const originalResize = renderer.resizeToDisplaySize;
  // Fine edges on the egret need more samples than the low-cost pond and
  // shadow settings imply. Reserve a small independent budget on high-DPI
  // phones. Never upscale an already throttled frame or supersample past DPR.
  const touch = ceiling === 0 && !w.autoplay;
  let detail = touch, seen = 0, late = 0;
  let cap = c.qualityTiers[index].pixelRatio;
  // World3D also adjusts resolution for transient load. Cap its public resize
  // request before allocation so it never resizes twice in a single frame.
  renderer.resizeToDisplaySize = function(ratio = globalThis.devicePixelRatio || 1) {
    const canvas = renderer.canvas;
    if (detail && ratio >= 1 && 'clientWidth' in canvas && canvas.clientWidth && canvas.clientHeight) {
      const area = canvas.clientWidth * canvas.clientHeight;
      const budget = Math.min(1.5, globalThis.devicePixelRatio || 1, Math.sqrt(700_000 / area));
      if (budget > 1) return originalResize.call(this, budget);
    }
    return originalResize.call(this, Math.min(ratio, cap));
  };
  let frames = 0, lowerings = 0, raisings = 0, lastTime = 0;
  function apply(next: number) {
    const base = c.qualityTiers[next];
    const row = ceiling === 0 && base.phone ? { ...base, ...base.phone } : base;
    current = row;
    cap = row.pixelRatio;
    const quality = row.id === 'mid' ? 'medium' : row.id;
    // This game owns tier changes even when the starting tier matches the device default.
    g.app.setQuality(quality);
    for (const mesh of scenery) mesh.castShadow = row.shadow === 'near';
    renderer.shadowsEnabled = row.shadow !== 'contact';
    shadow.extent = 17;
    shadow.mapSize = next === 2 ? 1024 : 512;
    post.enabled = next > 0;
    post.bloom = next > 0;
    post.bloomLevels = [1, 2, 3][next];
    post.ssao = next === 2;
    island.setWaterQuality?.(row);
    telemetry = { qualityTier:row.id, frameMs:0, sampleFrames:frames, pixelRatio:cap,
      waterReflectionSize:row.reflectionSize, waterReflectionInterval:row.reflectionInterval,
      burstParticles:row.particles, damageLabelCap:row.damageLabels, lowerings, raisings };
  }
  apply(index);
  // The engine can intentionally skip gameplay updates during hit-stop or run
  // several fixed updates per draw. Measure one wall timestamp per browser frame.
  let ticket = requestAnimationFrame(sample);
  w.scenes.scope.use({ dispose() {
    cancelAnimationFrame(ticket);
    renderer.resizeToDisplaySize = originalResize;
    for (const mesh of scenery) mesh.castShadow = true;
    g.app.setQuality(initial);
    Object.assign(shadow, initialShadow);
    renderer.shadowsEnabled = initialShadows;
    Object.assign(renderer.postProcess, initialPost);
    current = undefined;
    telemetry = {};
  } });
  function sample(now:number) {
    ticket=requestAnimationFrame(sample);
    const paused = document.hidden || g.app.view?.paused || w.pause.paused || inactive();
    const ms = lastTime ? now - lastTime : 0;
    lastTime = paused ? 0 : now;
    if (paused || !ms) return;
    // Ignore isolated transitions. If at least one frame in six misses the
    // target, revert once for this arena. No mid-fight resolution oscillation.
    if (detail) {
      if (ms > c.rules.qualityDropMs) late++;
      if (++seen === 36) {
        if (late >= 6) detail = false;
        seen = late = 0;
      }
    }
    const old = governor.index, next = governor.update(ms);
    if (next !== old) {
      if (next < old) lowerings++;
      else raisings++;
      apply(next);
    }
    telemetry.sampleFrames = ++frames;
    telemetry.frameMs = ms;
    const canvas = renderer.canvas, drawn = renderer.renderSize ?? canvas;
    if ('clientWidth' in canvas && canvas.clientWidth > 0) telemetry.pixelRatio = drawn.width / canvas.clientWidth;
  }
}
