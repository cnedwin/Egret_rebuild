// SPDX-License-Identifier: Apache-2.0
// The skin UI in a native game: genuine engine, session and interface on the services of the test's player. A Chinese
// character is as wide here as its size and any other half as wide, so that a case can say where a line breaks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {encode,fixture} from './wing-session.fixture.mjs';

const stage = {width:360,height:640};
const wide = ({text,size}) => [...text].reduce((width,character)=>width+(character>'\u2e80'?1:.5)*size,0);

/**
 * Opens a game whose setup is `build({game, ui, egret, root})`. `player` changes the host before it starts, `skin` are
 * the options of `createSkinUi`, `language` is that of its page, and the others are those of `play`.
 */
async function open(build,{player,skin,language,...settings}={}) {
  const errors = [], drawn = [];
  let view;
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...stage,background:0x102030,...settings,async setup(game){
      const ui = egret.createSkinUi(game,{onError:error=>errors.push(error),...skin});
      view = {game,ui,egret,root:ui.screen()};
      await build(view);
    }});
  },{...stage,language});
  const {drawText,measureTextInk} = host.raster;
  Object.assign(host.raster,{
    measureText:runs=>runs.map(wide),
    measureTextInk:runs=>measureTextInk(runs).map((ink,i)=>({...ink,width:wide(runs[i]),right:wide(runs[i])})),
    drawText(width,height,runs){drawn.push(...runs.map(run=>run.text));return drawText(width,height,runs);}
  });
  player?.(host);
  const session = await start();
  let tick = 0;
  const settle = () => new Promise(resolve=>setImmediate(resolve));
  /** Lets time pass, a frame at a time. Each frame goes through the packet that a player draws. */
  async function pass(seconds) {
    for (let left = seconds*1000;left>.001;left-=20) {
      elapse(Math.min(20,left));
      encode(session,++tick);
      await settle();
    }
    return session.capture(tick);
  }
  const touch = (type,x,y,id=1) => session.input({type,id,x,y});
  async function tap(x,y) {
    touch('down',x,y);await pass(.02);
    touch('up',x,y);await pass(.02);
  }
  const key = (type,name,sample={}) => session.dispatchKey(type,{code:'Key'+name.toUpperCase(),key:name,...sample});
  return {...view,host,session,errors,drawn,pass,touch,tap,key,
    async [Symbol.asyncDispose](){await session.close();}};
}

test('words are measured by the player at the density that draws them, and break where the drawn words do',async()=>{
  const sizes = new Set();
  await using view = await open(({ui,root,egret:{textRuns}})=>{
    ui.label({in:root,name:'plain',x:10,y:10,width:100,size:20,text:'夜航灯照见归人的路'});
    ui.label({in:root,name:'latin',x:10,y:100,width:100,size:20,wordWrap:true,text:'the lamp goes home'});
    ui.label({in:root,name:'rich',x:10,y:200,width:100,size:20,text:textRuns('得<font size="40" color="#ffcc00">灯油</font>三盏')});
  },{player(host){
    const {measureText} = host.raster;
    host.raster.measureText = runs=>{for(const {size} of runs)sizes.add(size);return measureText(runs);};
  }});
  await view.pass(.2);
  // Five characters of 20 fit in 100, and ten of 10; "goes" and "home" are kept whole.
  assert.deepEqual(view.drawn.filter(text=>/[夜归]/.test(text)),['夜航灯照见','归人的路']);
  assert.deepEqual(view.drawn.filter(text=>/lamp|goes|home/.test(text)).map(text=>text.trim()),['the lamp','goes home']);
  assert.deepEqual(view.drawn.filter(text=>/[得灯三]/.test(text)&&!/夜/.test(text)),['得','灯油','三盏']);
  // The host draws two pixels to a unit, and so are words measured.
  assert.deepEqual([...sizes].sort((a,b)=>a-b),[40,80]);
  assert.deepEqual(view.errors,[]);
});

test('a line has its middle where a canvas has that of the font',async()=>{
  // The room of a line, the width of an H and the ends of an upright bar, as players tell them of these fonts, in parts
  // of the size, and the middle that Chromium gave for each.
  const fonts = {
    Arial:[.9053,.2119,.7222,-.88,.12,.2757], Helvetica:[.77,.23,.7222,-.88,.12,.3153], Futura:[1.0386,.2598,.7334,-.88,.12,.2531],
    'Yuanti SC':[1.06,.34,.674,-.8005,.1995,.36], 'Kaiti SC':[1.06,.34,.807,-.776,.224,.36], 'Wawati SC':[1.06,.34,.647,-.81,.19,.31],
    'HarmonyOS Sans':[.928,.244,.745,-.83,.096,.35],
    // One that nobody knows: the bar fills its square, or it is of another font and the line has to do.
    Square:[.9,.2,.7,-.85,.15,.35], Line:[.9,.2,.7,-.85,.15,.3182]
  };
  await using view = await open(()=>{},{player(host) {
    host.raster.measureTextInk = runs => runs.map(({text,fontFamily,size})=>{
      const [ascent,descent,width,top,bottom] = fonts[fontFamily], isBar = text==='\uff5c', told = isBar && fontFamily==='Line' ? 1.1 : ascent;
      const capital = fontFamily==='HarmonyOS Sans' ? -.732 : -.7;
      return {width:width*size,ascent:told*size,descent:descent*size,left:0,right:width*size,top:(isBar ? top : capital)*size,bottom:(isBar ? bottom : 0)*size};
    });
  }});
  for (const [name,values] of Object.entries(fonts)) {
    const up = baseline => view.ui.measureText('H',`40px ${name}`,undefined,baseline).actualBoundingBoxAscent;
    assert.ok(Math.abs((up('alphabetic')-up('middle'))/40-values[5])<.001,name);
  }
});

test('an Android phone has the middle of a line where a page there has it in the language of the game',async()=>{
  // What Chromium says on a phone whose fonts all have the same room. A page in Chinese takes the Chinese font for a name
  // that the phone lacks, as for any font; the names that Android knows keep the font that they have there.
  const cases = [
    ['zh','PingFang SC,Microsoft YaHei,sans-serif',.38], ['zh','sans-serif',.38], [undefined,'sans-serif',.38], ['zh','"KaiTi"',.38],
    ['zh','Arial',.25], ['zh',"'Helvetica Neue',Arial,sans-serif",.25], ['zh','Menlo,Consolas,monospace',.25],
    ['en','PingFang SC,Microsoft YaHei,sans-serif',.25], ['en','sans-serif',.25]
  ];
  for (const [language,family,middle] of cases) {
    await using view = await open(()=>{},{language,player(host) {
      host.raster.measureTextInk = runs => runs.map(({text,size})=>{
        const isBar = text==='\uff5c';
        return {width:.7134*size,ascent:.92773*size,descent:.24414*size,left:0,right:.7134*size,top:(isBar ? -.84 : -.715)*size,bottom:(isBar ? .115 : 0)*size};
      });
    }});
    const up = baseline => view.ui.measureText('H',`40px ${family}`,undefined,baseline).actualBoundingBoxAscent;
    assert.ok(Math.abs((up('alphabetic')-up('middle'))/40-middle)<.001,`${family} in ${language}`);
  }
});

test('a measure that the game gives itself is asked instead of the player',async()=>{
  const asked = [];
  await using view = await open(({ui,root})=>{
    ui.label({in:root,x:10,y:10,width:100,size:20,text:'夜航灯照见归人的路'});
  },{skin:{measureText(text,font,locale,baseline){
    asked.push([font,locale,baseline]);
    return {width:text.length*40,actualBoundingBoxAscent:0};
  }}});
  await view.pass(.1);
  assert.deepEqual(view.drawn,['夜航','灯照','见归','人的','路']);
  assert.deepEqual(asked[0].slice(0,2),['20px sans-serif',Intl.DateTimeFormat().resolvedOptions().locale]);
});

test('a finger of the player holds and taps a button, and a list goes with it and shows only the rows in it',async()=>{
  const told = [];
  await using view = await open(view=>{
    const {ui,root} = view;
    view.button = ui.button({in:root,x:100,y:40,width:160,height:60,text:'开始',onTap:()=>told.push('tap')});
    const area = view.area = ui.scroll({in:root,x:0,y:200,width:360,height:300,horizontal:false});
    view.list = ui.list({in:area,items:Array.from({length:500},(_,i)=>i),item(ui,root){
      root.natural({height:50});
      ui.shape({in:root,width:'100%',height:46,color:0x335577});
      const label = ui.label({in:root,left:10,centerY:0,size:20});
      return {update:i=>void(label.text='第'+i+'行')};
    },onTap:item=>told.push(item)});
  });
  await view.pass(.1);
  view.touch('down',180,70);await view.pass(.02);
  assert.equal(view.button.state,'down');
  view.touch('up',180,70);await view.pass(.02);
  assert.equal(view.button.state,'up');
  assert.deepEqual(told,['tap']);
  view.button.enabled = false;
  await view.tap(180,70);
  await view.tap(100,325);
  assert.deepEqual(told,['tap',2]);

  assert.ok(view.list.numChildren<=8,'rows made: '+view.list.numChildren);
  view.touch('down',180,450);await view.pass(.02);
  for (let y=440;y>=250;y-=10) {view.touch('move',180,y);await view.pass(.02);}
  await view.pass(.3);
  view.touch('up',180,250);
  const at = view.area.scrollY;
  assert.ok(at>=180&&at<=200,'scrolled by '+at);
  const frame = await view.pass(.5);
  assert.equal(view.area.scrollY,at,'a finger that rested throws nothing');
  assert.ok(view.list.numChildren<=8,'rows made: '+view.list.numChildren);
  assert.deepEqual(told,['tap',2],'a drag is no tap');
  // Nothing of a row is drawn above or below the area that it scrolls in.
  const rows = frame.commands.filter(({clips})=>clips?.some(({matrix,rect})=>matrix.ty===200&&rect.height===300));
  assert.ok(rows.length>10&&rows.length<=16,'drawn of rows: '+rows.length);
  assert.deepEqual(view.errors,[]);
});

test('a screen may have more texts than an atlas of labels takes by itself',async()=>{
  await using view = await open(({ui,root})=>{
    for (let i = 0;i<700;i++) ui.label({in:root,x:i%20*18,y:Math.floor(i/20)*18,size:10,text:'字'+i});
  });
  const {commands} = await view.pass(.4);
  assert.deepEqual([commands.length,view.errors],[700,[]]);
});

/** A device with a text editor, which answers when a case says so. */
function editorOf(host, hides = false) {
  const editor = {requests:[]};
  host.sharedGameCapabilities = [...host.sharedGameCapabilities,'host.textEditor',...(hides ? ['host.textEditorPassword'] : [])];
  host.host = {call(action,request,signal){
    assert.equal(action,'egret.editText');
    editor.requests.push(request);
    return new Promise((resolve,reject)=>{
      editor.answer = resolve;
      signal.addEventListener('abort',()=>{editor.closed = editor.requests.length;reject(signal.reason);},{once:true});
    });
  }};
  return editor;
}

test('an input types with the text editor of the device',async()=>{
  const told = [];
  let editor;
  await using view = await open(view=>{
    const {ui,root} = view, hear = name => ({onFocus:()=>told.push([name,'focus']),onInput:text=>told.push([name,text]),
      onBlur:text=>told.push([name,'blur',text])});
    view.name = ui.input({in:root,x:30,y:100,width:300,height:60,text:'阿芒',maxLength:6,...hear('name')});
    view.count = ui.input({in:root,x:30,y:200,width:300,height:60,inputMode:'numeric',restrict:'0-9',...hear('count')});
    view.note = ui.input({in:root,x:30,y:300,width:300,height:120,lines:true,...hear('note')});
    view.secret = ui.input({in:root,x:30,y:450,width:300,height:60,password:true,...hear('secret')});
  },{player(host){editor = editorOf(host);}});
  const {name,count,note,secret,session} = view;
  await view.pass(.1);
  await view.tap(180,130);
  assert.equal(name.editing,true);
  const [{editorId,...request}] = editor.requests;
  assert.deepEqual(request,{text:'阿芒',multiline:false,inputMode:'text',maxLength:6});
  // The device tells of what is typed as it is typed. A character outside the plane of most takes two of its units.
  session.input({type:'editorChange',id:editorId,text:'阿芒的灯'});
  assert.equal(name.text,'阿芒的灯');
  editor.answer({status:'confirmed',text:'阿芒的灯火'});
  await view.pass(.04);
  assert.deepEqual([name.editing,name.text],[false,'阿芒的灯火']);
  assert.deepEqual(told.splice(0),[['name','focus'],['name','阿芒的灯'],['name','阿芒的灯火'],['name','blur','阿芒的灯火']]);
  assert.ok(view.drawn.includes('阿芒的灯火'));

  // Putting the editor away without its button brings back what stood there.
  await view.tap(180,130);
  session.input({type:'editorChange',id:editor.requests.at(-1).editorId,text:''});
  editor.answer({status:'canceled'});
  await view.pass(.04);
  assert.deepEqual([name.editing,name.text],[false,'阿芒的灯火']);
  told.splice(0);

  await view.tap(180,230);
  assert.deepEqual([editor.requests.at(-1).inputMode,editor.requests.at(-1).digitsOnly],['tel',true]);
  session.input({type:'editorChange',id:editor.requests.at(-1).editorId,text:'12a3'});
  assert.equal(count.text,'123');
  // Another input takes the editor over, and the first keeps its words.
  await view.tap(180,360);
  assert.equal(editor.closed,3);
  assert.deepEqual([count.editing,count.text,note.editing,editor.requests.at(-1).multiline],[false,'123',true,true]);
  // The editor does not stay open behind another app; what has been typed does.
  session.input({type:'editorChange',id:editor.requests.at(-1).editorId,text:'一\n二'});
  session.pause();
  assert.deepEqual([note.editing,note.text,editor.closed],[false,'一\n二',4]);
  session.resume();
  assert.deepEqual(view.errors,[]);

  // An editor that shows what is typed takes no password. The game is told and goes on.
  await view.tap(180,480);
  assert.equal(secret.editing,false);
  assert.equal(editor.requests.length,4);
  assert.match(view.errors.splice(0).join(),/NotSupportedError: The text editor of this device does not hide/);
});

test('a password is typed with an editor that hides it, and stands on the stage as dots',async()=>{
  const told = [];
  let editor;
  await using view = await open(view=>{
    const {ui,root} = view;
    view.secret = ui.input({in:root,x:30,y:100,width:300,height:60,password:true,maxLength:8,onBlur:text=>told.push(text)});
    view.pin = ui.input({in:root,x:30,y:200,width:300,height:60,password:true,inputMode:'numeric',restrict:'0-9'});
    view.name = ui.input({in:root,x:30,y:300,width:300,height:60});
  },{player(host){editor = editorOf(host,true);}});
  const {secret,pin,name,session} = view;
  await view.pass(.1);
  view.drawn.length = 0;
  await view.tap(180,130);
  const [{editorId,...request}] = editor.requests;
  assert.deepEqual(request,{text:'',multiline:false,inputMode:'text',maxLength:8,password:true});
  session.input({type:'editorChange',id:editorId,text:'ab灯'});
  await view.pass(.04);
  editor.answer({status:'confirmed',text:'ab灯9'});
  await view.pass(.04);
  assert.deepEqual([secret.editing,secret.text,told],[false,'ab灯9',['ab灯9']]);
  assert.deepEqual([...new Set(view.drawn.flatMap(text=>[...text]))],['•']);

  await view.tap(180,230);
  assert.deepEqual([pin.editing,editor.requests.at(-1).password,editor.requests.at(-1).digitsOnly],[true,true,true]);
  editor.answer({status:'canceled'});
  await view.pass(.04);
  // Another field of the same game is not hidden.
  await view.tap(180,330);
  assert.deepEqual([name.editing,'password' in editor.requests.at(-1)],[true,false]);
  assert.deepEqual(view.errors,[]);
});

test('what an input takes away from the words is gone from the editor of the device too, and has no room there',async()=>{
  let editor, field = '';
  await using view = await open(view=>{
    const {ui,root} = view;
    view.code = ui.input({in:root,x:30,y:100,width:300,height:60,restrict:'a-z',maxLength:4});
    view.name = ui.input({in:root,x:30,y:200,width:300,height:60,maxLength:2});
  },{player(host){
    editor = editorOf(host);
    host.sharedGameCapabilities.push('host.textEditorValue');
    const {call} = host.host;
    host.host.call = (action,request,signal)=>{
      if (action!=='egret.setEditorText') return call(action,request,signal);
      assert.equal(request.editorId,editor.requests.at(-1).editorId);
      // The device takes it over where its field has what the game was told last.
      editor.wrote = request.was===field;
      if (editor.wrote) field = request.text;
      return Promise.resolve(true);
    };
  }});
  const {code,name,session} = view;
  const tell = event=>session.input({id:editor.requests.at(-1).editorId,...event}), type = text=>{field = text;tell({type:'editorChange',text});};
  await view.pass(.1);
  await view.tap(180,130);
  tell({type:'editorFocus'});
  type('a1');
  assert.deepEqual([code.text,field,editor.wrote],['a','a',true]);
  // Four letters fit into the four places that the device has, whatever else was typed among them.
  for (const next of ['2b','3','c','9','d','e']) type((field+next).slice(0,4));
  assert.deepEqual([code.text,field],['abcd','abcd']);
  editor.wrote = undefined;
  type('ab');
  assert.deepEqual([code.text,editor.wrote],['ab',undefined],'words that stay as they are typed are not written');
  // What was typed while the words were on their way is not lost: the device keeps its own, and tells them.
  field = 'ab7x';
  tell({type:'editorChange',text:'ab7'});
  assert.deepEqual([editor.wrote,field],[false,'ab7x']);
  tell({type:'editorChange',text:'ab7x'});
  assert.deepEqual([code.text,editor.wrote,field],['abx',true,'abx']);
  // The game itself may write other words.
  code.text = 'zed';
  assert.deepEqual([code.text,field],['zed','zed']);
  editor.answer({status:'confirmed',text:'zed5'});
  await view.pass(.04);
  assert.deepEqual([code.editing,code.text],[false,'zed']);

  // A character may take two units of the device, and counts as one.
  await view.tap(180,230);
  field = '';
  tell({type:'editorFocus'});
  type('😀😀😀');
  assert.deepEqual([name.text,field],['😀😀','😀😀']);
  assert.deepEqual(view.errors,[]);
});

test('the keyboard of a computer types into an input, and the game hears none of it',async()=>{
  const told = [], pressed = [];
  await using view = await open(view=>{
    const {ui,root,game} = view;
    view.name = ui.input({in:root,x:30,y:100,width:300,height:60,text:'Lan',maxLength:6,
      onInput:text=>told.push(text),onBlur:text=>told.push(['blur',text])});
    view.secret = ui.input({in:root,x:30,y:200,width:300,height:60,password:true});
    view.note = ui.input({in:root,x:30,y:300,width:300,height:120,lines:true});
    game.canvas.addEventListener('keydown',({key})=>pressed.push(key));
  },{player(host){host.keyboardAndMouse = true;}});
  const {name,secret,note,session,key} = view;
  const type = keys => {for (const one of keys) {assert.equal(key('down',one),true);assert.equal(key('up',one),true);}};
  await view.pass(.1);
  key('down','x');key('up','x');
  assert.deepEqual(pressed.splice(0),['x']);
  const still = (await view.pass(.02)).commands.length;
  await view.tap(300,130);
  assert.equal(name.editing,true);
  type(['t','e','r','n','s']);
  // Six characters are all it takes.
  assert.equal(name.text,'Lanter');
  type(['Backspace','ArrowLeft','ArrowLeft','Delete']);
  assert.equal(name.text,'Lane');
  key('down','Home');key('down','ArrowRight',{shiftKey:true});type(['P']);
  assert.equal(name.text,'Pane');
  key('down','a',{ctrlKey:true});type(['灯']);
  assert.equal(name.text,'灯');
  // It is drawn with a caret, which goes and comes back.
  view.touch('down',60,130);view.touch('up',60,130);
  const [lit,dark] = [(await view.pass(.1)).commands.length,(await view.pass(.5)).commands.length];
  assert.equal(lit-dark,1);
  type(['Enter']);
  assert.deepEqual([name.editing,name.text],[false,'灯']);
  assert.equal((await view.pass(.04)).commands.length,still);
  assert.deepEqual(told.splice(0),['Lant','Lante','Lanter','Lante','Lane','Pane','灯',['blur','灯']]);
  // Escape brings back what stood there. A press beside the field keeps what is typed.
  await view.tap(180,130);type(['x','Escape']);
  assert.equal(name.text,'灯');
  await view.tap(180,130);type(['x']);await view.tap(180,600);
  assert.deepEqual([name.editing,name.text],[false,'灯x']);

  view.drawn.length = 0;
  await view.tap(180,230);type(['a','b','c']);
  await view.pass(.04);
  assert.equal(secret.text,'abc');
  assert.deepEqual([...new Set(view.drawn.flatMap(text=>[...text]))],['•']);
  await view.tap(180,360);type(['a','Enter','b']);
  assert.equal(note.text,'a\nb');
  assert.deepEqual(pressed,[]);
  assert.deepEqual(view.errors,[]);
});

test('a player with neither says so, and an input that the game gives itself is used',async()=>{
  const opened = [];
  await using view = await open(({ui,root})=>{ui.input({in:root,x:30,y:100,width:300,height:60});});
  await view.pass(.1);
  await view.tap(180,130);
  assert.match(view.errors.splice(0).join(),/This player has neither a text editor nor a keyboard/);
  await view.pass(.1);

  const own = {open:request=>opened.push(request),commit(){},cancel(){},setValue(){},move(){},resize(){},sync(){},dispose(){},
    getSnapshot:()=>({state:'idle',value:'',composing:false})};
  await using other = await open(({ui,root})=>{ui.input({in:root,x:30,y:100,width:300,height:60,text:'a'});},{skin:{textInput:own}});
  await other.pass(.1);
  await other.tap(180,130);
  assert.deepEqual(opened.map(({value,x,y})=>[value,y>=100]),[['a',true]]);
  assert.deepEqual(other.errors,[]);
});
