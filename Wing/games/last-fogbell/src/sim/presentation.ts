import {feel} from './catalog.ts';

export function landingCue(outcome: 'playing'|'won'|'lost', age: number, reduced: boolean) {
  const won = outcome === 'won';
  const t = Math.max(0, Math.min(1, age / feel('liftSeconds')));
  const animate = won && !reduced;
  return {
    lift: animate ? t*t*(3-2*t) : 0,
    speed: animate ? feel('liftSpeed') : 1,
    finished: outcome !== 'playing' && (won ? reduced || t === 1 : age >= .75)
  };
}

export function cargoCue(index:number, age:number, interval:number, immediate:boolean) {
  if (immediate) return 1;
  return Math.min(1, (age-index*interval)/.22);
}
