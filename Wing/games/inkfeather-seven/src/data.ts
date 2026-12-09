import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { compileContent, type Content } from './content.ts';

export type Game = Play3DGame;
export type Wing = WingContext<Game>;
export function groundWashUrl(w: Wing) {
  return w.asset('ground-wash') || new URL('../assets/ground-wash.jpg', import.meta.url).href;
}
export function headlandsUrl(w: Wing) {
  return w.asset('ink-headlands') || new URL('../assets/ink-headlands.png', import.meta.url).href;
}
export function localName(w: Wing, row: {zh:string; en:string}): string {
  return w.language === 'en' ? row.en : row.zh;
}
// Match the shipped slot files when running without an override in Wing.
const jpegSheets = new Set(['ground-wash','front-wash','report-paper','lake-panorama','map-temple','map-lake','case-lining','card-paper']);
export function artUrl(w: Wing, id: string) {
  const extension = jpegSheets.has(id) || id.startsWith('art-') || id.startsWith('portrait-') ? '.jpg' : '.png';
  return w.asset(id) || new URL('../assets/' + id + extension, import.meta.url).href;
}

export function loadContent(w: Wing): Content {
  return compileContent(id => w.table(id));
}
