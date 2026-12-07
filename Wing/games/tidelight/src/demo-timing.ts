import type { Action, Board, Segment } from './rules.ts';

/** Keep the newly combined beam visible before reversing its direction. */
export function goldExposure(demo: string | undefined, board: Board, winning: Segment[], period: number, minimum:number, rest:number) {
  if (demo !== 'mix') return undefined;
  const outlet = winning.find(edge => edge.color === 3 && edge.returnDepth !== undefined
    && board.some(piece => piece.kind === 'prism' && piece.cell === edge.from));
  if (!outlet) return undefined;
  const flight = (outlet.returnDepth! + 1) * period;
  return { phase: outlet.sourceDepth, period, lead: Math.max(minimum, flight + rest) };
}

/** Distinct rotations commute. On the mixing lesson seat the incoming
 * beams before turning the prism, using the same two shortest-path moves. */
export function demonstrationTurn(demo: string | undefined, board: Board, path: Action[]) {
  if (demo === 'mix' && path.length === 2 && path.every(a => a.kind === 'rotate')
      && board[path[0].piece].kind === 'prism' && !board[path[1].piece].kind) return path[1];
  return path[0];
}
