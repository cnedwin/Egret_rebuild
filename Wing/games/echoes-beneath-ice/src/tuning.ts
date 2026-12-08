import { authored } from './authored.ts';

export function tuneDefault(key: string): number {
    const value = authored.tuning[key];
    if (value === undefined) throw new Error('缺少调节项 / Missing tuning value: ' + key);
    return value;
}

export function tune(wing: { tune(key: string, fallback: number): number }, key: string) {
    return wing.tune(key, tuneDefault(key));
}
