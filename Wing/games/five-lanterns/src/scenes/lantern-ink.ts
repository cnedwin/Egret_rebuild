import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import { cut } from './portrait-ink.ts';
import { unit } from './relay.ts';
import { fine } from './pen.ts';

const soot=0x531525, lacquer=0xac1820, orange=0xff621f, gold=0xffbc42, paper=0xffed94, hot=0xffffdc;

/** The lower rim and three flame cuts follow the 45px cinnabar print.
 * Leave the original outline, dark troughs and reflected sky on the tip exposed. */
export function enamel(p:Graphics) {
  cut(p,soot,'M -16 7 Q -11 17 1 17 Q 14 17 18 6 Q 16 21 2 21 Q -13 21 -16 7 Z');
  cut(p,0xe24a21,'M -15 6 Q -10 15 0 16 L -5 18 Q -13 16 -15 6 Z');
  cut(p,gold,'M -12 14 Q 0 23 15 12 Q 11 18 4 19 L 0 21 L -4 19 Z');
  cut(p,orange,'M 0 13 Q -7 8 -1 0 L 1 -7 Q 7 2 3 7 Q 10 6 11 1 Q 12 12 0 15 Z');
  cut(p,hot,'M -1 12 Q -5 6 0 2 L 1 -2 Q 6 4 2 10 L 6 8 Q 4 12 0 14 Z');
  cut(p,0xffd078,'M -12 1 Q -12 8 -4 10 L -2 14 Q -11 13 -12 1 Z M -4 -8 L 1 -19 L 3 -16 Z');
  cut(p,paper,'M 7 15 Q 14 11 16 3 Q 17 11 7 15 Z');
}

export function wick(p:Graphics) {
  cut(p,lacquer,'M 0 5 Q -13 -1 -7 -15 L -5 -11 Q 1 -19 -1 -30 Q 13 -18 7 -11 L 11 -15 Q 12 1 0 5 Z');
  cut(p,gold,'M 0 3 Q -10 -5 -4 -10 L -3 -7 Q 4 -16 2 -23 Q 10 -14 5 -8 L 9 -11 Q 8 0 0 3 Z');
  cut(p,hot,'M 0 2 Q -5 -5 0 -8 L 2 -14 Q 7 -4 0 2 Z');
}

/** Petals share a hinge at the foot of the wick. Each wing is tessellated only once. */
function wing(p:Graphics) {
  cut(p,soot,'M -1 1 C 2 -16 14 -14 15 -30 C 24 -17 20 -13 17 -9 L 27 -15 Q 24 4 -1 1 Z');
  cut(p,orange,'M 0 0 C 0 -11 15 -15 15 -26 Q 23 -10 9 -5 Q 18 -5 24 -12 Q 19 2 0 0 Z');
  cut(p,paper,'M 0 0 Q 4 -10 15 -19 Q 15 -9 6 -5 Q 13 -4 19 -7 Q 13 0 0 0 Z');
  cut(p,gold,'M 17 -22 Q 20 -15 15 -11 L 18 -16 Z');
}
export function lampFlower(g:PlayGame,parent:Sprite){
  const root=g.sprite(undefined,parent);
  const left=g.sprite(fine(wing),root),right=g.sprite(fine(wing),root);
  left.scaleX=-1;
  const heart=g.sprite(fine(wick),root);
  const foot=g.sprite(fine(p=>{
    cut(p,lacquer,'M -21 -5 Q 0 0 21 -5 L 13 2 L 4 3 L 0 7 L -5 3 L -14 2 Z');
    cut(p,gold,'M -20 -5 Q 0 -1 20 -5 L 13 -1 L 3 1 L 0 5 L -3 1 L -13 -1 Z');
    cut(p,hot,'M -8 -2 L 7 -2 L 0 1 Z');
  }),root);
  const unfold=(open:number)=>{
    left.rotation=28-open*56;
    right.rotation=-28+open*56;
    foot.scaleX=.34+.66*open;
    heart.scaleY=.72+.48*open;
    heart.y=-1-2*open;
  };
  unfold(0);
  return {root,unfold};
}

/** Seal rising from the same foot as the blossom, with a separate capstone. */
export function gateSeal(g:PlayGame,parent:Sprite){
  const root=g.sprite(undefined,parent);
  const rows=[0,1,2].map(i=>g.sprite(fine(p=>{
    cut(p,0x542737,'M -20 -4 L -5 -13 L 0 -10 L 8 -17 L 20 -4 L 16 3 L -16 3 Z');
    cut(p,i===2?0xffc457:0xca672b,'M -18 -4 L -5 -11 L 0 -7 L 8 -14 L 18 -4 L 15 1 L -15 1 Z');
    cut(p,paper,'M -18 -4 L -5 -11 L 0 -7 L 8 -14 L 18 -4 L 8 -10 L 1 -3 L -5 -7 Z');
    cut(p,0x89392a,'M -17 -3 L 0 0 L 17 -3 L 14 1 L -14 1 Z');
  }),root));
  return {root,unfold(open:number){
    for(const [i,row] of rows.entries()){
      const n=unit(open*1.4-i*.2);
      row.y=-i*10*n;
      row.scaleX=(1.24-i*.17)*(.35+.65*n);
      row.scaleY=.4+.6*n;
    }
  }};
}

// Short split tails point away from the moving tip at (0,0).
export function brush(p:Graphics,color:number) {
  cut(p,color,'M -45 -5 Q -24 -1 -9 -6 Q 1 -6 4 0 Q -3 11 -33 3 L -15 2 Z');
  cut(p,0xffdc7c,'M -37 -4 L -6 -3 L 4 0 Q -3 5 -25 3 L -9 1 Z');
  cut(p,hot,'M -18 -1 L -3 -3 L 4 0 L -3 2 Z');
}
