import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { state, currentLevel } from './state.ts';
import { DEFAULT_FEEL, forecastPlayer, overlaps, type Input, type Feel } from './rules.ts';
export function autoplay(_dt: number, _game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  // scenes.step() may already have disposed this frame's game during goto().
  // Clock configuration belongs in setup of the new, live game instead.
  if (wing.scenes.current === 'title') void wing.scenes.goto('level');
}
export function steer(mode: 'win' | 'hurt' | 'lose' = 'win', feel: Feel = DEFAULT_FEEL, boarSpeed = 76): Input {
  state.autoplayActions++;
  if (mode === 'lose' || (mode === 'hurt' && state.hits === 0)) return { move: 1, jump: false, held: false };
  if (state.player.x > currentLevel().goal.x - 38) return { move: state.player.x > currentLevel().goal.x + 20 ? -1 : 0, jump: false, held: true };
  return planInput(feel, boarSpeed);
}
function planInput(feel: Feel, boarSpeed: number): Input {
  type Route = { p: typeof state.player; first: Input; value: number };
  const level = currentLevel();
  let routes: Route[] = [{ p: { ...state.player }, first: { move: 1, jump: false, held: true }, value: 0 }];
  let best = routes[0];
  for (let depth = 0; depth < 12; depth++) {
    const next: Route[] = [];
    for (const route of routes) for (const move of [1, 0]) for (const jump of route.p.grounded ? [false, true] : [false]) {
      const input = { move, jump, held: true };
      let p = route.p, safe = true;
      for (let step = 0; step < 6; step++) {
        p = forecastPlayer(p, 1 / 60, { ...input, jump: jump && step === 0 }, feel);
        const box = { x: p.x - 16, y: p.y - 22, w: 32, h: 44 };
        if (p.y > 590 || level.spikes.some(s => overlaps(box, s))) { safe = false; break; }
        const time = depth * 0.1 + (step + 1) / 60;
        if (state.boars.some(b => {
          const left = b.left + 28, right = b.right - 28, span = Math.max(1, right - left);
          const phase = ((b.x - left + b.facing * boarSpeed * time) % (2 * span) + 2 * span) % (2 * span);
          const x = left + (phase <= span ? phase : 2 * span - phase);
          return overlaps(box, { x: x - 29, y: b.y - 22, w: 58, h: 44 });
        })) { safe = false; break; }
      }
      if (!safe) continue;
      const first = depth === 0 ? input : route.first;
      const value = p.x + (426 - p.y) * 0.035 - (jump ? 0.3 : 0);
      next.push({ p, first, value });
    }
    next.sort((a, b) => b.value - a.value);
    const unique = new Set<string>();
    routes = next.filter(r => { const k = `${Math.round(r.p.x / 10)},${Math.round(r.p.y / 12)},${Math.round(r.p.vy / 100)}`; if (unique.has(k)) return false; unique.add(k); return true; }).slice(0, 10);
    if (!routes.length) break;
    best = routes[0];
  }
  return best.first;
}
