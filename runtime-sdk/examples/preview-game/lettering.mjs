// SPDX-License-Identifier: Apache-2.0
// Original pixel lettering for a HUD that can use the same texture on both hosts.
const glyphs = {
  A:[14,17,17,31,17,17,17], B:[30,17,17,30,17,17,30], C:[14,17,16,16,16,17,14],
  D:[30,17,17,17,17,17,30], E:[31,16,16,30,16,16,31], G:[14,17,16,23,17,17,14],
  I:[31,4,4,4,4,4,31], K:[17,18,20,24,20,18,17], L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17], N:[17,25,25,21,19,19,17], P:[30,17,17,30,16,16,16],
  R:[30,17,17,30,20,18,17], S:[15,16,16,14,1,1,30], T:[31,4,4,4,4,4,4],
  U:[17,17,17,17,17,17,14], W:[17,17,17,21,21,27,17], Y:[17,17,10,4,4,4,4],
  Z:[31,1,2,4,8,16,31],
  '风':[0x1fc,0x104,0x104,0x194,0x154,0x124,0x154,0x194,0x105,0x206],
  '向':[0x040,0x080,0x3ff,0x201,0x2f9,0x289,0x289,0x2f9,0x201,0x207]
};

export function makeHudAtlas() {
  const width = 288, height = 48;
  const pixels = new Uint8Array(width*height*4);
  function ink(x,y,color) {
    pixels.set([color >>> 16,(color >>> 8) & 255,color & 255,255],(y*width+x)*4);
  }
  function text(x,y,words,color) {
    for (const char of words) {
      if (char === ' ') { x += 4; continue; }
      const rows = glyphs[char], bits = rows.length === 7 ? 5 : 10;
      for (const [row,mask] of rows.entries()) for (let column = 0; column < bits; column++) {
        if (mask & (1 << (bits-column-1))) ink(x+column,y+row,color);
      }
      x += bits+1;
    }
  }
  const white = 0xf5eedb, mint = 0x80efcc;
  text(0,0,'风向',white);
  text(28,2,'WIND PENNANT',white);
  text(0,14,'PAUSE',white);
  text(36,14,'PLAY',white);
  text(68,14,'SEEK',white);
  const settings = ['CALM','BREEZE','GALE'];
  for (const [i,label] of settings.entries()) text(i*96+Math.floor((96-label.length*6)/2),27,label,mint);

  // Four signal lamps form the 2D sequence. One is lit in each frame.
  for (let frame = 0; frame < 4; frame++) for (let lamp = 0; lamp < 4; lamp++) {
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      ink(frame*32+lamp*8+x,40+y,lamp === frame ? 0xffc764 : 0x47616e);
    }
  }
  return {width,height,pixels};
}
