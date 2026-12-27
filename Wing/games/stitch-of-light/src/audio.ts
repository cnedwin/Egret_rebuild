import type { AudioSound, BrowserAudio, MusicOptions, PlayGame } from '@egret/2d';
import { createBrowserAudio } from '@egret/engine/web/audio';
import type { WingContext } from '@egret/wing/runtime';
import { rows } from './content.ts';
import { board, edgeOf, page } from './scenes/chrome.ts';
import { paperUi } from './scenes/paper-ui.ts';
import { safeEdges } from './scenes/screen-fit.ts';

interface Song { id: string; slot: string; play: MusicOptions; intensity: number }
interface Cue { id: string; recipe: Parameters<PlayGame['sfx']['define']>[1] }
import { callLine as speakLine, checkVoiceVolume, cutLine } from './voice.ts';
interface Pit {
  wing: WingContext;
  songs: Map<string, Song>;
  device?: BrowserAudio;
  sounds: Map<string, Promise<AudioSound>>;
  requested?: { id: string; url: string };
  line: number;
  dispose(): void;
}
const pits = new WeakMap<PlayGame['scope'], Pit>();
const voicePits = new WeakMap<WingContext,Pit>();

function bundledUrl(url: string | null, file: string): string {
  if (url) return url;
  if (/^(blob|data):/.test(import.meta.url)) return new URL('assets/'+file,document.baseURI).href;
  const module = new URL(import.meta.url);
  return new URL((module.pathname.includes('/src/')?'../':'./')+'assets/'+file,module).href;
}

function loadSound(pit: Pit, url: string) {
  let sound = pit.sounds.get(url);
  if (!sound) {
    sound = fetch(url).then(async response => {
      if (!response.ok) throw Error('Audio unavailable: '+response.status);
      return pit.device!.mixer.decode(await response.arrayBuffer());
    }).catch(error => { pit.sounds.delete(url); throw error; });
    pit.sounds.set(url,sound);
  }
  return sound;
}

export function callLine(wing: WingContext, slot: string) {
  const pit = voicePits.get(wing);
  if (!pit?.device) return speakLine(wing,slot);
  const generation = ++pit.line, mixer = pit.device.mixer;
  mixer.stopAll({bus:'voice'});
  return speakLine(wing,slot,(id,file) => {
    void loadSound(pit,bundledUrl(wing.asset('call-' + id.slice(5)),file)).then(sound => {
      if (generation === pit.line && wing.settings.values.voice && !wing.pause.paused) mixer.play(sound,{bus:'voice'});
    }).catch(() => { if (generation===pit.line && wing.settings.values.voice) wing.say('call-' + id.slice(5)); });
  });
}
/** The caption hangs from the top rail, below the stage HUD and clear of the touch controls. Its board is as wide as the
 * words need, and a long line breaks. */
export function entranceCaption(game: PlayGame, wing: WingContext, words: string) {
  const ui = paperUi(game, wing), { left, right, top } = safeEdges(game), width = right - left;
  const row = ui.box({ in: page(game), x: left, y: top + 104, width, layout: 'row', justify: 'center' });
  const panel = ui.box({ in: row, layout: 'row', padding: [8, 20, 7, 20] });
  const back = game.sprite(undefined, panel);
  ui.label({ in: panel, maxWidth: Math.min(700, width - 60), text: words, size: 21, color: 0xffeed7, align: 'center',
    wordWrap: true, ...edgeOf(0xffeed7, 21) });
  board(back.graphics, 0, 0, panel.width, panel.height, 14);
  game.after(2.15,()=>game.remove(row));
  return panel;
}

/** Only accelerated previews group recurring Foley. Soloistic cues keep their own timing. */
export function stageSounds(game: PlayGame, accelerated: () => boolean) {
  const last = new Map<string, number>();
  const gaps: Record<string, number> = { step: 190, warning: 280, light: 110, heavy: 130, hit: 100,
    'finish-hit': 100, shred: 140, land: 130, jump: 130, 'air-jump': 130, hurt: 150, block: 140 };
  let foot = 0;
  return (id: string) => {
    const now = performance.now();
    if (accelerated() && now - (last.get(id) ?? -Infinity) < (gaps[id] ?? 0)) return;
    last.set(id, now);
    game.sfx.play(id, id === 'step' ? { pitch: (++foot % 2 ? 1 : .86) } : undefined);
  };
}

export function setupAudio(game: PlayGame, wing: WingContext): void {
  for (const effect of rows<Cue>(wing, 'sounds')) game.sfx.define(effect.id, effect.recipe);
  // A wooden clack and a rising string on the catch, then the open fifth
  // rings through the held pose. Both follow the same effects bus as the steps.
  game.sfx.define('pluck', [
    {wave:'noise',from:1680,to:390,seconds:.032,volume:.2,decay:5},
    {wave:'triangle',from:293,to:587,seconds:.18,volume:.37,decay:3}
  ]);
  game.sfx.define('flourish', [
    {wave:'sine',from:880,to:880,seconds:.39,volume:.30,decay:4},
    {wave:'sine',from:1323,to:1320,seconds:.28,volume:.17,decay:4}
  ]);
  // Wing wraps the same game again for each scene. Keep one mixer and one pause listener per game scope.
  const scope = game.scope, previous = pits.get(scope);
  const songs = new Map(rows<Song>(wing,'music').map(s => [s.id,s]));
  if (previous?.wing === wing && previous.device) {
    previous.songs = songs;
    ++previous.line;
    previous.device.mixer.stopAll({bus:'voice'});
    cutLine();
    return;
  }
  if (previous) {
    // A custom disposer stays in the game scope until explicitly forgotten.
    scope.forget(previous);
    previous.dispose();
  }
  const pit: Pit = { wing, songs, sounds: new Map(), line:0, dispose() {} };
  pits.set(scope, pit);
  voicePits.set(wing,pit);
  // Long-lived, scope-owned Egret mixer. Decoded loops share the engine's gesture unlock,
  // hidden-page suspension and music bus; a scene change crossfades without a new context.
  try { pit.device = createBrowserAudio({ buses: ['music','voice'], limiter: true }); } catch { /* An audio-less host can show captions. */ }
  const mixer = pit.device?.mixer;
  mixer?.bus('music').setVolume(wing.settings.values.music);
  mixer?.bus('voice').setVolume(wing.settings.values.voice);
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  const unlisten = wing.settings.onChange((settings, change) => {
    mixer?.bus('music').setVolume(settings.music);
    mixer?.bus('voice').setVolume(settings.voice);
    if(change.languageChanged || !settings.voice) { ++pit.line; mixer?.stopAll({bus:'voice'}); }
    checkVoiceVolume(settings.voice, change.languageChanged);
  });
  let paused = false;
  // The play loop itself sleeps while paused, so listen on the wall clock.
  const timer = setInterval(() => {
    const held = game.paused || wing.pause.paused;
    if (held !== paused) {
      paused = held;
      if (held) mixer?.suspend('stage'); else mixer?.resume('stage');
    }
    if (held || (typeof document !== 'undefined' && document.hidden)) cutLine();
  }, 80);
  let disposed = false;
  pit.dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer); unlisten(); cutLine();
    ++pit.line; pit.requested = undefined; pit.device?.dispose(); pit.sounds.clear();
    if (voicePits.get(wing)===pit) voicePits.delete(wing);
    if (pits.get(scope) === pit) pits.delete(scope);
  };
  scope.use(pit);
}

export function music(game: PlayGame, id: string): void {
  const pit = pits.get(game.scope), song = pit?.songs.get(id);
  if (!pit || !song) return;
  const mixer = pit.device?.mixer;
  if (pit.wing.asset('theme-bgm')) {
    pit.requested = undefined;
    mixer?.stopMusic();
    // Wing follows the game's music requests, including on screens with a recorded override.
    game.music.intensity = song.intensity;
    void game.music.play(song.play).catch(() => {});
    return;
  }
  const url = bundledUrl(pit.wing.asset('score-' + song.slot.slice(6)),song.slot+'.wav');
  if (pit.requested?.id === id && pit.requested.url === url) return;
  // A replacement may finish before the previous recording of the same scene.
  const request = { id, url };
  pit.requested = request;
  const fallback = () => {
    if (pit.requested !== request) return;
    pit.requested = undefined;
    mixer?.stopMusic({ fade: .12 });
    game.music.intensity = song.intensity;
    void game.music.play(song.play).catch(() => {});
  };
  if (!mixer || !url) { fallback(); return; }
  const decoded = loadSound(pit,url);
  void decoded.then(sound => {
    if (pit.requested !== request) return;
    game.music.stop(.1);
    // Second form starts with a composed empty beat. Cut the first drum on that beat.
    mixer.playMusic(sound, { volume: .84, fade: id === 'boss-second' ? 0 : .20 });
  }).catch(fallback);
}
