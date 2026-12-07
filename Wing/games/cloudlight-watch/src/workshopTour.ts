import { content, researchStatus, type Wing } from './data.ts';

// Visit the foundry first so the next voyage demonstrates both a larger starting
// purse and the increased wave income. Every order uses the ordinary purchase button.
export function nextStudy(): string | undefined {
    return content.research.find(node=>researchStatus(node.id)==='available')?.id;
}

let decisionAt = 0, previousElapsed = Infinity;
export function workshopTour(w: Wing, dt: number, elapsed: number, selectedId: string,
    select: (id: string)=>void, buy: ()=>void, leave: ()=>void) {
    if (!w.autoplay || w.pause.paused || dt <= 0) return;
    if (elapsed < previousElapsed) decisionAt = .15;
    previousElapsed = elapsed;
    if (elapsed < decisionAt) return;
    const id = nextStudy();
    if (!id) { decisionAt=Infinity; leave(); return; }
    if (selectedId!==id) {
        select(id);
        decisionAt=elapsed+.035;
        return;
    }
    buy();
    decisionAt=elapsed+.065;
}
