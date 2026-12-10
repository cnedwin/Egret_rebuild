import type { PlayGame } from '@egret/2d';
import { rowsOf, setting } from './content.ts';
import type { WingContext } from '@egret/wing/runtime';
import type { MusicRow, Recipe } from './chapter-score.ts';

let effects = new Map<string,Recipe>();
let songs = new Map<string,MusicRow>();

// Wing can supply a fresh PlayGame wrapper for a new scene on the same canvas.
// The music transport and its user settings belong to that stage, across wrappers.
const owner=(game:PlayGame):object=>game.canvas ?? game;
const gainByGame = new WeakMap<object, () => number>();
const playing = new WeakMap<object, string>();
const replacementByGame=new WeakMap<object,()=>boolean>();
interface ScoreSession {finale:boolean;player?:{dispose():void;resolve():void}}
const scores=new WeakMap<object,ScoreSession>();
function stopScore(game:PlayGame) {
  scores.get(owner(game))?.player?.dispose();
  scores.delete(owner(game));
}

export function setupAudio(game:PlayGame, wing:WingContext):void {
  const gain=()=>setting(wing,'sfxGain');
  const custom=()=>Boolean(wing.asset('theme-bgm'));
  effects=new Map(rowsOf<{id:string;recipe:Recipe}>(wing,'sounds').map(row=>[row.id,row.recipe]));
  songs=new Map(rowsOf<MusicRow>(wing,'music').map(song=>[song.id,song]));
  // Wing restarts the native engine between scenes, stopping any previous song.
  playing.delete(owner(game));
  stopScore(game);
  replacementByGame.set(owner(game),custom);
  gainByGame.set(owner(game), gain);
  for (const [name, recipe] of effects) game.sfx.define(name, recipe);
}

export function music(game: PlayGame, mood: string, finale=false): void {
  const songData=songs.get(mood);
  if(!songData) throw new Error('缺少乐谱：'+mood);
  if (playing.get(owner(game)) === mood) {
    const active=scores.get(owner(game));
    if(songData.finale && finale && active && !active.finale) {
      active.finale=true;active.player?.resolve();
    }
    return;
  }
  stopScore(game);
  playing.set(owner(game), mood);
  for(const [cue,recipe] of effects) game.sfx.define(cue,songData.fittings?.[cue] ?? recipe);
  game.music.intensity=songData.intensity;
  // Only play the creator's native override when present. The default score
  // comes from the chapter table and must not overlap another music source.
  const custom=replacementByGame.get(owner(game)) ?? (()=>false);
  const native=()=>{
    if(!custom())return;
    void game.music.play(songData.play).catch(()=>{
      if(playing.get(owner(game))===mood)playing.delete(owner(game));
    });
  };
  if(custom() || typeof document==='undefined') {native();return;}
  const session:ScoreSession={finale};
  scores.set(owner(game),session);
  void Promise.resolve().then(async()=>{
    const {startScorePlayer}=await import('./score-player.ts');
    if(scores.get(owner(game))!==session || game.scope.state!=='open' || custom()) return;
    session.player=startScorePlayer(game,custom,()=>{
      if(scores.get(owner(game))===session && game.scope.state==='open') void native();
    },songData,session.finale);
  }).catch(()=>{}); // A missing decoder leaves gameplay and effects available.
}

export function sound(game: PlayGame, cue: string, pitch = 1): void {
  if (!effects.has(cue)) return;
  const volume = gainByGame.get(owner(game))?.() ?? 1;
  game.sfx.play(cue, { volume: Math.max(0, Math.min(1, volume)), pitch });
}

/** The isolated G on each chapter clasp resolves into a major triad at landfall. */
export function landfallChord(game: PlayGame): void {
  const session=scores.get(owner(game));
  if(session && !session.finale) {session.finale=true;session.player?.resolve();}
  for (const ratio of [1, 5/4, 3/2]) sound(game,'landfall',ratio);
}
