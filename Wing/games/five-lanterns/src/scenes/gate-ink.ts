import type { Graphics } from '@egret/2d';
import { cut } from './portrait-ink.ts';

// Each group is a detachable woodcut print in a joint's local coordinates.
const black=0x1c1b24, umber=0x614136, ochre=0xa76834, amber=0xe7ac65, ivory=0xf8dcaa;
const grey=0x939394, pale=0xd7c6ab, jade=0x597c78, blue=0x324c67, water=0x80a9b4;
type Layer=[number,string];
function print(...layers:Layer[]) {
  return (g:Graphics)=>{for(const [color,path] of layers) cut(g,color,path);};
}

const masonTie=print(
  [black,'M 5 -5 Q -11 -7 -18 6 L -12 5 L -23 18 Q -12 16 -4 7 L -5 15 Q 5 7 5 -5 Z'],
  [amber,'M 2 -3 Q -11 0 -19 13 L -9 5 Z']);
const masonCoat=print(
  [black,'M -11 -24 Q -33 -27 -43 -10 L -48 10 L -43 29 L -51 58 L 40 58 L 35 23 Q 38 -8 17 -18 L 7 -24 Z'],
  [ochre,'M -13 -20 Q -32 -22 -39 -6 L -42 10 L -35 21 L -43 52 L 32 54 L 29 23 Q 31 -7 12 -14 Z'],
  [umber,'M -25 -14 Q -15 -9 -2 8 L 6 -16 L 15 -13 L 3 17 L 6 48 L -14 51 L -18 29 L -12 12 Z'],
  [amber,'M -18 -22 L -10 -23 L 2 -7 L 7 -18 L 12 -16 L 2 0 Z'],
  [black,'M -36 27 Q -11 35 29 21 L 31 28 Q 1 42 -37 34 Z'],
  [jade,'M -35 29 Q -2 36 28 24 L 28 27 Q -2 39 -35 32 Z'],
  [ivory,'M 6 27 L 13 25 L 14 31 L 8 33 Z'],
  [amber,'M -38 42 L -24 38 L -29 45 L -22 41 L -23 47 L -39 50 Z'],
  [black,'M 17 6 L 25 5 L 23 8 L 17 9 Z M 19 14 L 25 13 L 25 16 L 18 17 Z']);
const masonHead=print(
  [black,'M -21 -24 Q -41 -19 -37 -34 Q -36 -45 -21 -42 L -16 -37 Q -7 -46 7 -39 Q 17 -35 17 -21 L 23 -14 L 18 -12 L 19 -8 L 14 -5 Q 11 4 1 4 L -1 11 L -16 5 L -13 -7 Q -25 -9 -21 -24 Z'],
  [grey,'M -23 -37 Q -32 -43 -35 -33 Q -36 -23 -26 -25 Q -34 -28 -31 -34 Q -29 -39 -24 -35 Z'],
  [pale,'M -22 -25 Q -20 -40 -6 -40 Q 8 -42 14 -33 L 17 -26 Q 7 -32 4 -30 Q -5 -21 -16 -18 L -19 -10 Q -23 -15 -22 -25 Z'],
  [grey,'M -19 -26 Q -10 -38 2 -37 Q -10 -31 -18 -21 Z M -17 -17 Q -9 -30 7 -32 Q 0 -29 -7 -22 Z'],
  [amber,'M -14 -19 Q -3 -21 4 -29 Q 11 -32 14 -25 L 15 -21 L 21 -15 L 16 -14 L 17 -11 L 14 -8 Q 13 0 4 1 L 0 8 L -11 3 L -8 -9 Q -15 -8 -16 -14 Z'],
  [ivory,'M 6 -27 Q 11 -29 14 -24 L 10 -23 L 12 -19 L 9 -17 L 14 -15 L 9 -13 L 6 -8 L 0 -6 L -2 -10 L 3 -15 Z'],
  [black,'M 2 -22 Q 7 -26 14 -23 L 13 -21 L 8 -23 Z M 4 -19 L 14 -20 L 10 -17 L 8 -18 L 5 -17 Z M 10 -8 L 17 -10 L 15 -7 Z'],
  [umber,'M -1 -17 L 3 -14 L 0 -15 L -3 -13 Z M 2 -10 L 7 -13 L 4 -9 L -2 -6 Z'],
  [jade,'M -18 -30 L -32 -40 L -31 -42 L -15 -31 Z']);
const masonSleeve=print(
  [black,'M -5 -9 Q 5 -12 14 -5 L 20 6 L 13 17 L 4 29 L -13 23 L -19 7 Z'],
  [ochre,'M -5 -6 Q 4 -8 12 -2 L 16 6 L 10 14 L 3 25 L -10 19 L -15 6 Z'],
  [amber,'M -9 -1 L -3 -4 L 7 -2 L -6 1 L -9 8 Z M -9 14 L 4 20 L 2 24 L -10 18 Z']);
const masonGrip=print(
  [black,'M -6 0 L -1 -5 L 11 -3 L 20 -9 L 26 -8 L 27 -3 L 19 3 L 10 5 L 4 11 L -5 8 Z'],
  [amber,'M -4 0 L 0 -3 L 10 0 L 22 -6 L 24 -4 L 15 2 L 6 4 L 3 8 L -3 6 Z']);
const tileShield=print(
  [black,'M -12 -17 Q 1 -24 16 -23 L 35 -16 L 33 4 Q 27 21 9 32 Q -8 22 -16 7 Z'],
  [umber,'M -9 -15 Q 4 -20 16 -20 L 31 -14 L 29 5 Q 23 19 9 27 Q -6 17 -12 5 Z'],
  [amber,'M -8 -13 Q 7 -19 16 -16 L 28 -12 L 27 -8 Q 4 -15 -10 -7 Z'],
  [grey,'M -10 -4 Q 7 -10 27 -5 L 25 0 Q 8 -4 -10 2 Z'],
  [ochre,'M -8 6 Q 7 1 24 4 L 21 10 Q 7 7 -5 12 Z'],
  [pale,'M -4 15 Q 8 11 19 13 Q 16 18 9 22 Z'],
  [black,'M -2 -13 L 1 -14 L 0 -9 Z M 17 -7 L 20 -7 L 18 -1 Z M 3 3 L 6 2 L 4 8 Z']);

const boatCord=print(
  [blue,'M 5 -4 Q -11 -2 -22 11 L -16 10 Q -20 20 -34 25 Q -18 26 -7 12 L -8 20 Q 0 16 5 -4 Z'],
  [water,'M 0 0 Q -9 5 -15 11 L -8 7 Z']);
const boatCoat=print(
  [black,'M -14 -25 L 8 -24 L 26 -14 L 32 4 L 27 25 L 35 58 L -49 58 L -42 33 L -49 17 L -46 -4 L -32 -16 Z'],
  [blue,'M -16 -18 L 8 -17 L 22 -7 L 27 5 L 23 26 L 29 54 L -42 54 L -36 33 L -42 17 L -39 1 Z'],
  [water,'M 5 -19 L 15 -14 L -6 15 L -12 36 L -16 37 L -13 13 Z'],
  [black,'M -39 -11 Q -22 -22 -9 -21 L 4 -18 L 16 -22 L 29 -13 L 36 11 L 28 8 L 30 18 L 16 10 L 14 18 L 4 10 L 2 16 L -8 10 L -15 16 L -19 10 L -29 18 L -31 9 L -44 14 L -41 4 L -49 8 Z'],
  [ochre,'M -36 -10 L -13 -20 L 4 -15 L 16 -19 L 27 -11 L 32 5 L 24 0 L 26 10 L 15 4 L 13 11 L 5 4 L 2 10 L -7 3 L -15 11 L -17 3 L -26 11 L -26 4 L -39 8 L -35 -2 L -44 3 Z'],
  [amber,'M -30 -8 L -20 -14 L -35 3 Z M -17 -14 L -12 -16 L -25 4 Z M -7 -16 L -3 -14 L -14 5 Z M 1 -12 L 3 -12 L -4 2 Z M 17 -14 L 25 1 L 22 -1 Z M 24 -10 L 30 1 L 27 -2 Z'],
  [black,'M -38 28 Q -10 32 25 20 L 25 26 Q -7 39 -38 34 Z'],
  [water,'M -19 39 L -10 36 L -19 52 L -25 54 Z']);
const boatHead=print(
  [black,'M -19 -32 L 9 -35 L 16 -25 L 14 -18 L 21 -11 L 15 -9 L 16 -4 L 10 1 L 6 8 L -3 12 L -1 5 L -12 6 L -18 -6 L -22 -17 Z'],
  [ochre,'M -14 -24 L 8 -29 L 12 -23 L 11 -17 L 17 -12 L 12 -11 L 12 -6 L 7 -3 L 2 2 L -8 1 L -14 -9 Z'],
  [amber,'M 0 -21 L 12 -23 L 10 -18 L 5 -16 L 15 -12 L 10 -10 L 6 -6 L -1 -7 L -5 -10 Z'],
  [black,'M -3 -17 L 11 -21 L 8 -17 L 3 -15 Z M -2 -3 L 5 -8 L 13 -8 L 11 -3 L 7 -5 L 3 -2 Z'],
  [grey,'M -10 -1 L -3 0 L 2 -3 L 0 4 L -6 6 Z'],
  [black,'M -45 -21 Q -25 -31 -10 -49 L 2 -52 Q 19 -39 37 -32 L 42 -29 Q 18 -20 -5 -17 Q -26 -15 -45 -18 Z'],
  [ochre,'M -39 -21 Q -17 -33 -8 -46 L 1 -48 Q 16 -38 33 -31 Q 5 -19 -39 -21 Z'],
  [amber,'M -33 -22 L -6 -44 L -22 -24 Z M -12 -24 L -3 -44 L -6 -24 Z M 5 -25 L 2 -45 L 10 -27 Z M 17 -28 L 6 -44 L 23 -30 Z'],
  [blue,'M -41 -20 Q -8 -18 37 -30 L 37 -28 Q -5 -14 -40 -17 Z']);
const boatSleeve=print(
  [black,'M -8 -8 Q 4 -14 13 -4 L 19 6 L 24 9 L 17 24 L 4 28 L -8 23 L -17 9 Z'],
  [blue,'M -6 -5 Q 4 -10 11 -2 L 17 10 L 20 11 L 14 21 L 4 24 L -6 20 L -13 9 Z'],
  [water,'M -6 2 L 0 -3 L 8 0 L 2 0 Z M 9 17 L 18 10 L 14 18 L 6 21 Z']);
const boatGrip=print(
  [black,'M -6 -2 L 1 -6 L 11 -2 L 22 -10 L 29 -9 L 28 -3 L 18 5 L 9 5 L 1 12 L -6 8 Z'],
  [amber,'M -3 -1 L 1 -3 L 11 1 L 22 -6 L 26 -6 L 22 -2 L 16 2 L 8 2 L 1 8 L -2 6 Z']);
const paddle=print(
  [black,'M -31 28 L -34 24 L 12 -14 L 17 -26 L 45 -44 L 51 -41 L 47 -33 L 23 -13 L 15 -10 Z'],
  [ochre,'M -31 24 L 14 -14 L 19 -25 L 45 -41 L 47 -39 L 42 -32 L 22 -16 L 15 -12 Z'],
  [amber,'M 21 -24 L 44 -38 L 23 -19 L 17 -15 Z'],
  [water,'M -8 4 L -3 0 L 1 4 L -4 7 Z M -4 0 L 1 -4 L 5 -1 L 0 3 Z']);

export const masonParts=[masonTie,masonCoat,masonHead,masonSleeve,masonGrip,tileShield];
export const boatParts=[boatCord,boatCoat,boatHead,boatSleeve,boatGrip,paddle];
