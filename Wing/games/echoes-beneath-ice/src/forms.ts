import { catalog } from './data.ts';
import type { GameState } from './state.ts';

/** 奖励顺序即习剑顺序。同节点同触发的数值相加，费用最终钳到零。 */
export function formValue(s: GameState, effect: string, node: string) {
    let value = 0;
    for (const id of s.learnedForms) {
        const form = catalog.swordForms.find(f => f.id === id);
        if (form?.effect === effect && form.node === node) value += form.value;
    }
    return value;
}


export function learnedEffect(s: GameState, effect: string, node: string) {
    return catalog.swordForms.find(form =>
        form.effect === effect && form.node === node && s.learnedForms.includes(form.id));
}
