import type { WingContext } from '@egret/wing/runtime';

export function text(wing: WingContext, key: string, params: Readonly<Record<string,string|number>> = {}): string {
  return wing.text(key, params);
}
