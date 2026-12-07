import { chooseHand, chooseTurn, currentEncounter, currentHost, scoreCards } from './rules.ts';
import { state } from './state.ts';

/** When the posted rule closes the last position, rehearse the visible line with
 * every legal arrangement of the owned stones (at most 5!). A tie leaves the
 * current arrangement in place. The same decision drives touch replay and tests. */
export function chooseTableTurn() {
  const ids = chooseHand();
  let order = [...state.sealOrder];
  if (ids.length && order.length > 1 && currentEncounter().hasEdict &&
      currentHost().edict.operation === 'freezeRightSeal') {
    let best = scoreCards(ids,order)!.total;
    function rehearse(prefix: string[], remaining: string[]): void {
      if (!remaining.length) {
        const points = scoreCards(ids,prefix)!.total;
        if (points > best) { best = points; order = prefix; }
        return;
      }
      for (const seal of remaining) {
        rehearse([...prefix,seal],remaining.filter(id => id !== seal));
      }
    }
    rehearse([],order);
  }
  const turn = chooseTurn(ids,order);
  return {...turn,sealOrder:turn.action === 'play' ? order : [...state.sealOrder]};
}
