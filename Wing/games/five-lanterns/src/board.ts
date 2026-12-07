export const width = 8;
export interface Wave { before:number[]; after:number[]; cleared:number[]; drops?:string[] }
export interface Move { a:number; b:number; cleared:number[] }

export function adjacent(a:number,b:number):boolean {
  return Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < 64 && b < 64 &&
    Math.abs(a % width - b % width) + Math.abs((a >> 3) - (b >> 3)) === 1;
}

/** A set makes a cross pay for its centre once. Sort for the drop system's reading order. */
export function findMatches(board:number[]):number[] {
  const result = new Set<number>();
  for (let i=0; i<64; i++) {
    const color = board[i];
    if (i % width < 6 && color === board[i+1] && color === board[i+2]) {
      result.add(i); result.add(i+1); result.add(i+2);
    }
    if (i < 48 && color === board[i+8] && color === board[i+16]) {
      result.add(i); result.add(i+8); result.add(i+16);
    }
  }
  return [...result].sort((a,b)=>a-b);
}

export function inspectSwap(board:number[],a:number,b:number):number[] {
  if (!adjacent(a,b) || board[a] === board[b]) return [];
  const preview=board.slice();
  [preview[a],preview[b]]=[preview[b],preview[a]];
  const cleared=findMatches(preview);
  return cleared.includes(a) || cleared.includes(b) ? cleared : [];
}

export function legalMoves(board:number[]):Move[] {
  const moves:Move[]=[];
  for (let a=0;a<64;a++) {
    for (const b of [a+1,a+8]) {
      const cleared=inspectSwap(board,a,b);
      if (cleared.length) moves.push({a,b,cleared});
    }
  }
  return moves;
}

export function validBoard(value:unknown):value is number[] {
  return Array.isArray(value) && value.length===64 && value.every(e=>Number.isInteger(e) && e>=0 && e<5);
}

export function shuffle<T>(arr:T[],random:()=>number):T[] {
  for(let i=arr.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [arr[i],arr[j]]=[arr[j],arr[i]];
  }
  return arr;
}

/** Preserve the original colours when possible. A stable generated board also handles edited stages. */
export function playableBoard(input:number[],random:()=>number):number[] {
  let board=input.slice();
  if(validBoard(board)){
    for(let attempt=0;attempt<64;attempt++){
      if(!findMatches(board).length && legalMoves(board).length) return board;
      shuffle(board,random);
    }
  }
  do {
    board=[];
    for(let i=0;i<64;i++){
      const choices=[0,1,2,3,4].filter(c =>
        !(i%8>=2 && board[i-1]===c && board[i-2]===c) &&
        !(i>=16 && board[i-8]===c && board[i-16]===c));
      board.push(choices[Math.floor(random()*choices.length)]);
    }
  } while(!legalMoves(board).length);
  return board;
}

export function fall(before:number[],cleared:number[],random:()=>number):number[] {
  const removed=new Set(cleared);
  const after=before.slice();
  for(let col=0;col<8;col++){
    let write=7;
    for(let row=7;row>=0;row--){
      const cell=row*8+col;
      if(!removed.has(cell)) after[8*write--+col]=before[cell];
    }
    for(let row=0;row<=write;row++) after[8*row+col]=Math.floor(random()*5);
  }
  return after;
}
