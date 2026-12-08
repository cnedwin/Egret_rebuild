import type { WingContext } from '@egret/wing/runtime';

type TimingKey = 'cardBeat'|'sealBeat'|'leadMs'|'capMs'|'settleMs'|'revealMs'|'poemHoldMs'|'restMs';
type Timing = Record<TimingKey,number>;
let defaults: Partial<Timing> = {};
let controls: Pick<WingContext,'tune'> | undefined;

export function configureTiming(values: Partial<Timing>, wing?: Pick<WingContext,'tune'>): void {
  defaults = values;
  controls = wing;
}

export function timing(key: TimingKey): number {
  let value = defaults[key];
  try { value = controls?.tune(key,value) ?? value; } catch { /* Use the published slider value. */ }
  if (!Number.isFinite(value)) throw new Error('tuning.json 缺少参数 ' + key);
  return value!;
}
