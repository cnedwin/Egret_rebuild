import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { state, type GameState } from './state.ts';
import { restoreSave } from './rules.ts';

type Context = WingContext<Play3DGame>;

export function titleSave(progress: Pick<Context['progress'], 'load'>) {
  return progress.load<GameState>('auto') ?? progress.load<GameState>('demonstration');
}

export function resumeAt(target: GameState, saved: unknown) {
  if (!restoreSave(target, saved)) return null;
  return target.active ? 'mission' : 'home';
}

export function checkpoint(wing: Context): boolean {
  // 自动试玩使用独立槽，试玩退出或刷新不会改写打捞者自己的夜班。
  const slot = wing.autoplay ? 'demonstration' : 'auto';
  return wing.progress.save(slot, state);
}

export function resumeSession(wing: Context): boolean {
  const saved = wing.progress.load(wing.autoplay ? 'demonstration' : 'auto');
  return saved !== null && restoreSave(state, saved);
}
