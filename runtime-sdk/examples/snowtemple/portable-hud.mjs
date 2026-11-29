// SPDX-License-Identifier: Apache-2.0
import {Bitmap, Sprite, createAssetRef, createAssetType, createImageData2D, createTexture, isTexture} from '@egret/engine';

// Each octal digit is one three-pixel row. The game needs only uppercase ASCII,
// digits and a slash; one small immutable atlas serves every label and health change.
const letters = {
  A:'25755', B:'65656', C:'34443', D:'65556', E:'74647', F:'74644', G:'34553', H:'55755',
  I:'72227', J:'11152', K:'55655', L:'44447', M:'57755', N:'57775', O:'25552', P:'65644',
  Q:'25573', R:'65655', S:'34216', T:'72222', U:'55557', V:'55552', W:'55775', X:'55255',
  Y:'55222', Z:'71247', '/':'11244', '0':'75557', '1':'26227', '2':'71247', '3':'71217',
  '4':'55711', '5':'74617', '6':'74657', '7':'71222', '8':'75757', '9':'75717'
};

export async function createDuelHud(engine, scope, controls, foeName = 'Blade') {
  const cells = Object.entries(letters), width = cells.length * 4;
  const pixels = new Uint8Array(width * 5 * 4);
  const glyphs = new Map();
  for (const [cell,[letter,rows]] of cells.entries()) {
    glyphs.set(letter,{x:cell*4,y:0,width:3,height:5});
    for (let y=0;y<5;y++) for (let x=0;x<3;x++)
      if (Number(rows[y]) & (4 >> x)) pixels.fill(255, 4*(y*width+4*cell+x), 4*(y*width+4*cell+x+1));
  }
  const source = createImageData2D({width,height:5,pixels});
  const type = createAssetType('portable-duel-type',isTexture);
  engine.assets.register(type,{load:()=>createTexture(source),dispose:texture=>texture.dispose()});
  const lease = scope.use(await engine.assets.acquire(createAssetRef(type,'alphabet')));
  const root = engine.stage.addChild(scope.use(new Sprite()));
  function label(center, y, scale) {
    const line = root.addChild(new Sprite()), children = [];
    line.y=y; line.scaleX=line.scaleY=scale;
    let previous;
    return value => {
      const text = String(value).toUpperCase();
      if (text===previous) return;
      previous=text;
      line.x=Math.round(center-(text.length*4-1)*scale/2);
      let used=0;
      for (let index=0;index<text.length;index++) {
        if (text[index]===' ') continue;
        const rect=glyphs.get(text[index]);
        if (!rect) throw Error('Unexpected duel label character: '+text[index]);
        const bitmap=children[used]??(children[used]=line.addChild(new Bitmap(lease)));
        bitmap.sourceRect=rect; bitmap.x=index*4; bitmap.visible=true; used++;
      }
      for (;used<children.length;used++) children[used].visible=false;
    };
  }
  const buttons = controls.map(([title,x,y,w]) => {
    root.graphics.beginFill(0x223342).drawRect(x-w/2,y-18,w,36).endFill();
    const set=label(x,y-7,3);
    set(title);
    return set;
  });
  const lin=label(95,18,3), blade=label(673,18,3), status=label(384,55,3), lesson=label(384,78,2), prompt=label(384,96,2);
  return {page:{slot:1,source,width,height:5,pixels:()=>pixels},
    update(heroHp,bladeHp,message, choices, currentLesson, awaitingCommand) {
      lin('Lin HP '+Math.ceil(heroHp)); blade(foeName+' HP '+Math.ceil(bladeHp)); status(message);
      lesson(currentLesson ? 'Lesson '+currentLesson : '');
      prompt(awaitingCommand ? 'Tap a command' : '');
      if (choices) for (let i=1;i<buttons.length;i++) buttons[i](choices[i-1] ?? controls[i][0]);
    }};
}
