import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { state } from './state.ts';
export const C = { cream: 0xffedcb, gold: 0xffc36c, muted: 0x9db3a5, dark: 0x102f32, orange: 0xd5753d };
export async function image(game: PlayGame, w: WingContext, id: string, x: number, y: number, width: number, height?: number, layer?: Sprite): Promise<Sprite> {
  return game.image(w.asset(id) || `assets/${id}.png`, { x, y, width, ...(height ? { height } : {}), ...(layer ? { layer } : {}) });
}
export async function backdrop(game: PlayGame, w: WingContext): Promise<Sprite> {
  game.view.x = 0; game.view.y = 0;
  return image(game, w, 'forest', 480, 270, 960, 540);
}
export function sound(game: PlayGame, name: string): void {
  game.sfx.play(name, { volume: 0.45 }); state.audioCues++;
}
export function music(game: PlayGame): void {
  game.music.play({ mood: 'calm', tempo: 84, seed: 18 }); game.music.volume = 0.20;
}
