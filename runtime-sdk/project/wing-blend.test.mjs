// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {wingBlend} from './wing-blend.mjs';
import {opacityInLight} from './wing-glow.mjs';

const toLight = code => code <= .04045 ? code/12.92 : ((code+.055)/1.055)**2.4;
const toCode = light => light <= .0031308 ? 12.92*light : 1.055*light**(1/2.4)-.055;
const codes = color => [color>>>16,color>>>8&255,color&255].map(value=>value/255);
const mean = color => codes(color).reduce((sum,value)=>sum+value)/3;
/** How far, of 255, what a player shows is from what a page shows: over grounds from black to white, for each channel. */
function apart(color,authored,given) {
  const found = [];
  for (let ground=0;ground<=20;ground++) for (const code of codes(color)) {
    const page = authored*code+(1-authored)*ground/20, player = toCode(given*toLight(code)+(1-given)*toLight(ground/20));
    found.push(255*Math.abs(page-player));
  }
  return {most:Math.max(...found),mean:found.reduce((sum,value)=>sum+value)/found.length};
}

async function open(build,options={},tint=true) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,setup:game=>build({game,egret})});
  });
  draws(host);
  if (!tint) host.sharedGameCapabilities = host.sharedGameCapabilities.filter(name=>name!=='ui.spineTintScreen');
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,{...renderer,spineTintScreen:tint});return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
/** A shape that a game draws, on the stage. */
function shape({game,egret},draw) {
  const made = new egret.Shape();
  draw(made.graphics);
  game.browser.stage.addChild(made);
  return made;
}

/**
 * The three codes that a player shows at a point of the stage, for a frame of rectangles, pictures of one colour, and
 * shapes that stand where they are drawn.
 */
function shownAt({commands,materials,geometries,regions,pages},x,y) {
  let light = [0,0,0];
  for (const {kind,rect,matrix,regionIndex,geometryIndex,materialIndex,opacity,fillColor,fillAlpha} of commands) {
    if (kind==='barrier') continue;
    const {blend,light:tint,dark} = materials[materialIndex], draw = color=>{
      const alpha = color[3]*tint[3]*opacity;
      light = light.map((under,i)=>{
        const own = (color[i]*tint[i]+(1-color[i])*dark[i])*alpha;
        return blend==='add-accumulate' ? under+own : own*(blend==='multiply-factor' ? under : 1)+under*(1-alpha);
      });
    };
    if (kind==='rect') {
      if (x>rect.x&&y>rect.y&&x<rect.x+rect.width&&y<rect.y+rect.height) draw([...codes(fillColor).map(toLight),fillAlpha]);
      continue;
    }
    if (kind==='image') {
      const [u,v] = [(x-matrix.tx)/matrix.a,(y-matrix.ty)/matrix.d], {source} = pages[regions[regionIndex].pageIndex];
      const dot = copyImageData2DPixels(source).slice(0,4);
      if (u>rect.x&&v>rect.y&&u<rect.x+rect.width&&v<rect.y+rect.height) draw([...dot].map((value,i)=>i===3 ? value/255 : toLight(value/255)));
      continue;
    }
    const {positions:p,indices,lightColors} = geometries[geometryIndex], {source,builtin} = pages[regions[regionIndex].pageIndex];
    const dot = builtin ? [1,1,1,1] : [...copyImageData2DPixels(source).slice(0,4)].map((value,i)=>i===3 ? value/255 : toLight(value/255));
    for (let i=0;i<indices.length;i+=3) {
      const [a,b,c] = indices.slice(i,i+3), area = (p[2*b]-p[2*a])*(p[2*c+1]-p[2*a+1])-(p[2*c]-p[2*a])*(p[2*b+1]-p[2*a+1]);
      const u = ((p[2*b]-x)*(p[2*c+1]-y)-(p[2*c]-x)*(p[2*b+1]-y))/area, v = ((p[2*c]-x)*(p[2*a+1]-y)-(p[2*a]-x)*(p[2*c+1]-y))/area;
      if (Math.min(u,v,1-u-v)>=0) draw([0,1,2,3].map(j=>dot[j]*(u*lightColors[4*a+j]+v*lightColors[4*b+j]+(1-u-v)*lightColors[4*c+j])));
    }
  }
  return light.map(value=>255*toCode(Math.min(1,value)));
}
const drawsOf = ({commands})=>commands.filter(({kind})=>kind!=='barrier');
const blendsOf = frame=>drawsOf(frame).map(({materialIndex})=>frame.materials[materialIndex].blend);
/** What a page shows of a colour that covers a part of a ground, and how far what a player shows is from it. */
const mixed = (ground,color,opacity)=>ground.map((code,i)=>code*(1-opacity)+255*codes(color)[i]*opacity);
const off = (shown,page)=>Math.max(...shown.map((code,i)=>Math.abs(code-page[i])));
/** Two grounds side by side, of which nothing is the mean. */
function halves(scene,left=0x18243c,right=0xe8e0c8) {
  shape(scene,graphics=>graphics.beginFill(left).drawRect(0,0,160,200).endFill());
  shape(scene,graphics=>graphics.beginFill(right).drawRect(160,0,160,200).endFill());
}

test('a dark fill looks in a player nearly as in a page over any ground, and a bright one much nearer than before',()=>{
  for (const opacity of [.05,.1,.25,.4,.5,.62,.75,.9]) {
    for (const color of [0,0x080a1a,0x120e30]) {
      const {most,mean:usual} = apart(color,opacity,opacityInLight(mean(color),opacity));
      assert.ok(most<20&&usual<6,[color,opacity,most,usual].join());
    }
    for (const color of [0xffffff,0xfff2d9]) assert.ok(apart(color,opacity,opacityInLight(mean(color),opacity)).mean<
      .6*apart(color,opacity,opacity).mean,color+' '+opacity);
    // One opacity cannot do for three channels that want different ones. It is no worse than before.
    for (const color of [0xff3333,0x3366ff,0x808080,0xffcc4d]) assert.ok(apart(color,opacity,opacityInLight(mean(color),opacity)).mean<
      apart(color,opacity,opacity).mean+1,color+' '+opacity);
  }
  assert.ok(apart(0,.62,.62).most>60);
  for (const value of [0,.2,.46,.5,.8,1]) assert.ok(opacityInLight(value,0)===0&&opacityInLight(value,1)===1,String(value));
});

test('a mesh of a picture that is half there at its corners looks nearly as in a page, and stays the same mesh',async()=>{
  const colour = 0xb8b0e8, dot = [...codes(colour).map(code=>255*code),255], usual = [];
  for (const [ground,limit] of [[0x3a2a50,5],[0x10182c,8],[0xa8d0e0,5]]) for (const [part,opacity] of [[.3,1],[.5,1],[.8,1],[.9,.5]]) {
    const build = async scene=>{
      shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
      const {game,egret} = scene, texture = await game.browser.textureFromPixels(4,4,Uint8Array.from({length:64},(_,i)=>dot[i%4]));
      const made = new egret.Mesh2D(texture,egret.createTexturedGeometry2D({positions:Float32Array.of(20,20,220,20,20,180),uvs:Float32Array.of(0,0,1,0,0,1),
        lightColors:Float32Array.from({length:12},(_,i)=>i%4===3 ? part : 1),indices:Uint16Array.of(0,1,2)}));
      made.alpha = opacity;
      game.browser.stage.addChild(made);
    };
    const page = mixed(codes(ground).map(code=>255*code),colour,part*opacity);
    await using view = await open(build);
    const [first,second] = [view.frame(),view.frame()];
    assert.ok(off(shownAt(first,60,60),page)<limit,[ground.toString(16),part,opacity,off(shownAt(first,60,60),page)].join());
    const [one,other] = [first,second].map(frame=>frame.geometries[drawsOf(frame).at(-1).geometryIndex]);
    assert.equal(one,other);
    await using plain = await open(build,{blendSpace:'linear'});
    usual.push(off(shownAt(plain.frame(),60,60),page));
  }
  assert.ok(Math.max(...usual)>25,String(Math.max(...usual)));
});

test('over one ground a fill is one draw that looks in a player as in a page, in each of its three codes',async()=>{
  for (const ground of [0,0x18243c,0x7090a0,0xe8e0c8,0xffffff]) for (const [color,opacity] of [[0x080a1a,.62],[0x24423f,.5],[0x00ff00,.5],[0xff3333,.4],[0xffffff,.4],[0,.35]])
    for (const isRound of [false,true]) {
      let made;
      await using view = await open(scene=>{
        shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
        made = shape(scene,graphics=>{
          graphics.beginFill(color,opacity);
          if (isRound) graphics.drawRoundRect(40,20,120,60,30,30);
          else graphics.drawRect(40,20,120,60);
          graphics.endFill();
        });
      });
      for (const alpha of [1,.5,1]) {
        made.alpha = alpha;
        const frame = view.frame(), page = mixed(codes(ground).map(code=>255*code),color,opacity*alpha), shown = shownAt(frame,90.3,50.1);
        assert.deepEqual(blendsOf(frame),['normal','normal']);
        assert.ok(off(shown,page)<1.5,[ground.toString(16),color.toString(16),opacity*alpha,isRound,shown,page].join());
      }
    }
});

test('a fill at rest is the same draw from frame to frame, and a game that asks for linear light gets what it draws',async()=>{
  const veil = scene=>shape(scene,graphics=>graphics.beginFill(0x080a1a,.62).drawRect(0,0,30,30).endFill());
  const last = ({commands})=>commands.findLast(({kind})=>kind==='rect');
  let ground, made;
  await using view = await open(scene=>{
    ground = shape(scene,graphics=>graphics.beginFill(0x7090a0).drawRect(0,0,320,200).endFill());
    made = veil(scene);
  });
  // The encoder keeps the bytes of a command that is the same object as in the frame before.
  const rect = last(view.frame());
  assert.equal(last(view.frame()),rect);
  // A ground that hardly changes leaves it so.
  ground.graphics.clear().beginFill(0x7292a2).drawRect(0,0,320,200).endFill();
  assert.equal(last(view.frame()),rect);
  ground.graphics.clear().beginFill(0x203040).drawRect(0,0,320,200).endFill();
  const darker = last(view.frame());
  assert.notEqual(darker,rect);
  made.alpha = .5;
  assert.ok(last(view.frame()).opacity<darker.opacity);
  await using plain = await open(veil,{blendSpace:'linear'});
  const kept = last(plain.frame());
  assert.ok(Math.abs(kept.opacity*kept.fillAlpha-.62)<1e-6);
});

test('a fill that covers much of the stage looks in a player nearly as in a page, in each of its three codes',async()=>{
  const bands = 10, wide = design.width/bands, grey = i=>Math.round(255*(i+.5)/bands);
  for (const [color,opacity] of [[0x24423f,.5],[0x24423f,.25],[0x080a1a,.62],[0xff3333,.4],[0x5b8db8,.5],[0xf9e3a9,.55],[0xffffff,.4]])
    for (const isRound of [false,true]) {
      let made;
      await using view = await open(scene=>{
        for (let i=0;i<bands;i++) shape(scene,graphics=>graphics.beginFill(0x010101*grey(i)).drawRect(i*wide,0,wide,200).endFill());
        made = shape(scene,graphics=>{
          graphics.beginFill(color,opacity);
          if (isRound) graphics.drawRoundRect(0,20,320,160,30,30);
          else graphics.drawRect(0,20,320,160);
          graphics.endFill();
        });
      });
      const label = [color.toString(16),opacity,isRound].join(), frame = view.frame(), first = drawsOf(frame);
      assert.deepEqual(first.slice(bands).map(({materialIndex})=>frame.materials[materialIndex].blend),['multiply-factor','add-accumulate'],label);
      const near = (value,cover)=>{
        const off = Array.from({length:bands},(_,i)=>shownAt(value,(i+.5)*wide,100).map((code,j)=>
          Math.abs(code-255*codes(color)[j]*cover-grey(i)*(1-cover)))).flat(), one = apart(color,cover,opacityInLight(mean(color),cover));
        const usual = off.reduce((sum,distance)=>sum+distance)/off.length;
        assert.ok(Math.max(...off)<21&&usual<.9*one.mean,[label,cover,Math.max(...off),usual,one.mean].join());
      };
      near(frame,opacity);
      // The encoder keeps the bytes of a command that is the same object as in the frame before, and the player those of a shape.
      const same = view.frame(), [last] = drawsOf(same).slice(-1);
      if (isRound) assert.equal(same.geometries[last.geometryIndex],frame.geometries[first.at(-1).geometryIndex]);
      else assert.deepEqual(drawsOf(same).map((command,i)=>command===first[i]),Array(bands+2).fill(true));
      made.alpha = .5;
      near(view.frame(),opacity/2);
      made.alpha = 1;
      near(view.frame(),opacity);
    }
});

test('what is black stays black under a black fill, and nearly so under a dark one',async()=>{
  for (const [color,opacity,most] of [[0,.5,0],[0,.9,0],[0x080a1a,.62,12],[0x120e30,.75,10]]) {
    await using view = await open(scene=>{
      halves(scene,0);
      shape(scene,graphics=>graphics.beginFill(color,opacity).drawRect(0,0,320,200).endFill());
    });
    const more = shownAt(view.frame(),100,100).map((code,i)=>code-255*codes(color)[i]*opacity);
    assert.ok(Math.min(...more)>=-1e-9&&Math.max(...more)<=most,[color.toString(16),opacity,more].join());
  }
});

test('over two grounds a fill is one draw where it is small, black, over itself, in the group of an effect, or where a player has no tint',async()=>{
  const blends = frame=>blendsOf(frame).slice(2);
  const fill = (scene,color,opacity,{x,width,height}={x:0,...design})=>shape(scene,graphics=>graphics.beginFill(color,opacity).drawRect(x,0,width,height).endFill());
  await using view = await open(scene=>{
    halves(scene);
    fill(scene,0x24423f,.5,{x:145,width:30,height:30});
    fill(scene,0,.5);
    fill(scene,0x24423f,.5).renderEffect = {blurRadius:2};
    fill(scene,0x24423f,.5);
    fill(scene,0x24423f,1);
    fill(scene,0x24423f,.5);
  });
  assert.deepEqual(blends(view.frame()),['normal','multiply-factor','normal','multiply-factor','add-accumulate','normal','normal']);
  await using older = await open(scene=>{
    halves(scene);
    fill(scene,0x24423f,.5);
  },{},false);
  assert.deepEqual(blends(older.frame()),['normal']);
  // What one disc adds would be there twice where the other one covers it.
  const discs = distance=>open(scene=>{
    halves(scene);
    shape(scene,graphics=>graphics.beginFill(0xf0e0c0,.8).drawCircle(130,100,40).drawCircle(130+distance,100,40).endFill());
  });
  await using over = await discs(50);
  assert.deepEqual(blends(over.frame()),['normal']);
  await using beside = await discs(90);
  assert.deepEqual(blends(beside.frame()),['multiply-factor','add-accumulate']);
  // The stage of a game with a world is drawn over it, and has no ground of its own.
  await using authored = await open(scene=>{fill(scene,0x24423f,.5);},{blendSpace:'linear'});
  assert.deepEqual(blendsOf(wingBlend(true)({...authored.frame(),clearAlpha:0,outputAlpha:'premultiplied'})),['multiply-factor','add-accumulate']);
});

test('a small fill of a strong colour over two grounds is two draws as well, up to so many of a frame',async()=>{
  const draws = async(count,color=0x00ff00)=>{
    await using view = await open(scene=>{
      // Each fill has one ground under its upper half, and the other one under its lower.
      for (let i=0;i<7;i++) shape(scene,graphics=>graphics.beginFill([0x18243c,0xe8e0c8][i%2]).drawRect(0,30*i,320,30).endFill());
      for (let i=0;i<count;i++) shape(scene,graphics=>graphics.beginFill(color,.5).drawRoundRect(20+i%10*28,20+30*Math.floor(i/10),20,20,8,8).endFill());
    });
    const frame = view.frame();
    return {count:drawsOf(frame).length-7,codes:shownAt(frame,33.1,24.3)};
  };
  const few = await draws(1), many = await draws(49), page = mixed(codes(0x18243c).map(code=>255*code),0x00ff00,.5);
  assert.deepEqual([few.count,(await draws(48)).count,many.count,(await draws(1,0x24423f)).count],[2,96,49,1]);
  assert.ok(off(few.codes,page)<6&&off(many.codes,page)>30,String([few.codes,many.codes]));
});

test('a shape and the line around it are two draws each, one over the other, and one for a colour that covers all, or over one ground',async()=>{
  const open2 = (fill,line,color=0x18243c)=>open(scene=>{
    shape(scene,graphics=>graphics.beginFill(color).drawRect(0,0,320,200).endFill());
    shape(scene,graphics=>graphics.lineStyle(8,0xff0000,line).beginFill(0x00ff00,fill).drawRect(40,40,60,40).endFill());
  });
  const blends = frame=>blendsOf(frame).slice(1), two = ['multiply-factor','add-accumulate'], ground = codes(0x18243c).map(code=>255*code);
  for (const [fill,line,expected] of [[.5,.5,['normal',...two]],[1,.4,['normal',...two]],[.5,1,['normal','normal']],[1,1,['normal']]]) {
    await using view = await open2(fill,line);
    const frame = view.frame(), inside = mixed(ground,0x00ff00,fill);
    assert.deepEqual(blends(frame),expected);
    // Beside the line, under its inner half, and under its outer one.
    for (const [x,y,page] of [[61.3,57.1,inside],[61.3,42.1,mixed(inside,0xff0000,line)],[61.3,37.7,mixed(ground,0xff0000,line)]])
      assert.ok(off(shownAt(frame,x,y),page)<24,[fill,line,y,shownAt(frame,x,y),page].join());
  }
  await using over = await open(scene=>{
    halves(scene);
    shape(scene,graphics=>graphics.lineStyle(8,0xff0000,.5).beginFill(0x00ff00,.5).drawRect(130,40,60,40).endFill());
  });
  assert.deepEqual(blendsOf(over.frame()).slice(2),[...two,...two]);
  // More colours than a shape and its lines have stay as they are.
  await using many = await open(scene=>{
    shape(scene,graphics=>{for (let i=0;i<5;i++) graphics.beginFill([0xff0000,0x00ff00][i%2],.5).drawRoundRect(40*i,40,30,40,8,8).endFill();});
  });
  assert.deepEqual(blendsOf(many.frame()),['normal']);
});

test('a shape of many colours that stays as it is looks as in a page, each colour over what is under it',async()=>{
  // A dial: its shadow, its ring, its face, a pale part of the face, and two marks.
  const draws = [[0x4b3a32,.14,6,80],[0xf2b441,1,0,80],[0xfff8ea,1,0,60],[0x8fd3e8,.28,0,40],[0xffffff,.55,-70,8],[0x5b8db8,.55,20,12]];
  let made, under, ground = 0xdcefe6;
  await using view = await open(scene=>{
    under = shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
    made = shape(scene,graphics=>{for (const [color,opacity,down,radius] of draws) graphics.beginFill(color,opacity).drawCircle(160,100+down,radius).endFill();});
  });
  const page = (x,y,alpha)=>draws.reduce((under,[color,opacity,down,radius])=>
    Math.hypot(x-160,y-100-down)<radius ? mixed(under,color,opacity*alpha) : under,codes(ground).map(code=>255*code));
  const apart = (frame,alpha=1)=>Math.max(...[[160.3,183.1],[225.3,100.7],[212.3,100.7],[180.3,90.7],[160.3,30.1],[160.3,120.7]].map(([x,y])=>
    off(shownAt(frame,x,y),page(x,y,alpha))));
  const mesh = frame=>frame.geometries[drawsOf(frame).at(-1).geometryIndex];
  // One that changes with every frame is not worth it.
  assert.ok(apart(view.frame())>10);
  const frame = view.frame();
  assert.deepEqual(blendsOf(frame),['normal','normal']);
  assert.ok(apart(frame)<3,String(apart(frame)));
  assert.equal(mesh(view.frame()),mesh(frame));
  // Where the ground changes little by little it is right in each frame, and not only in every other one.
  for (const [next,limit] of [[0xccdfd6,3],[0xbccfc6,3],[0xacbfb6,3]]) {
    under.graphics.clear().beginFill(next).drawRect(0,0,320,200).endFill();
    ground = next;
    const found = apart(view.frame());
    assert.ok(found<limit,[next.toString(16),found].join());
    view.frame();
  }
  for (const alpha of [.9,.8,.7]) {
    made.alpha = alpha;
    assert.notEqual(mesh(view.frame()),mesh(frame));
  }
  assert.ok(apart(view.frame(),.7)<3,String(apart(view.frame(),.7)));
});

test('a shape that has a gradient has its other fills over what is under each as well, and small ones beside each other too',async()=>{
  const ground = 0x10182c, base = codes(ground).map(code=>255*code);
  const look = async(draw,places,limit)=>{
    await using view = await open(scene=>{
      shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
      shape(scene,draw);
    });
    view.frame();
    const frame = view.frame();
    for (const [x,y,...fills] of places) {
      const page = fills.reduce((under,[color,opacity])=>mixed(under,color,opacity),base), found = off(shownAt(frame,x,y),page);
      assert.ok(found<limit,[x,y,found].join());
    }
  };
  // A sky from one colour to another, a pale cloud half over it, a green box that is half there, and a line around it.
  await look(graphics=>graphics.beginLinearGradientFill(20,0,20,100,[{offset:0,color:0x4060c0},{offset:1,color:0x4060c0}]).drawRect(20,0,120,100).endFill()
    .beginLinearGradientFill(20,0,20,100,[{offset:0,color:0xe04020},{offset:1,color:0x2040e0}]).drawRect(200,0,100,100).endFill()
    .beginFill(0xffffff,.3).drawRect(40,20,60,60).endFill().beginFill(0x00ff00,.5).drawRect(40,120,100,60).endFill().beginFill(0xff0000,.5).drawRect(40,120,100,6).endFill(),
  [[70.3,50.1,[0x4060c0,1],[0xffffff,.3]],[90.3,150.1,[0x00ff00,.5]],[90.3,123.1,[0x00ff00,.5],[0xff0000,.5]]],4);
  // A wall of small dots in one shape, two of them where it is looked at once.
  const colors = [0xff8080,0x80ff80,0x8080ff], dots = Array.from({length:120},(_,i)=>[8+(i%40)*7.8,20+Math.floor(i/40)*12,colors[i%3]]);
  await look(graphics=>{for (const [x,y,color] of dots) graphics.beginFill(color,.7).drawCircle(x,y,3.6).endFill();},
    dots.map(([x,y,color])=>[x+.1,y+.2,[color,.7]]),4);
});

test('what is all but gone at the end of a fade leaves the ground as it is, and does not stop the game',async()=>{
  const ground = 0x808080, page = codes(ground).map(code=>255*code);
  for (const rest of [2**-53,1e-17,1e-300]) for (const [kind,draw,alpha] of [
    ['a shape',graphics=>graphics.beginFill(0xffffff).drawCircle(160,100,60).endFill(),rest],
    ['a rectangle',graphics=>graphics.beginFill(0x3060c0,rest).drawRect(100,40,120,120).endFill(),1],
    ['a part of a shape',graphics=>graphics.beginFill(ground).drawRect(100,40,120,120).endFill().beginFill(0x3060c0,rest).drawCircle(160,100,40).endFill(),1]
  ]) {
    await using view = await open(scene=>{
      shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
      shape(scene,draw).alpha = alpha;
    });
    view.frame();
    assert.ok(off(shownAt(view.frame(),160.3,100.7),page)<1,[kind,rest].join());
  }
});

test('a gradient, a picture and a group that are all but gone, or all but whole, do not stop the game',async()=>{
  // What is left where a tenth is taken away ten times, and what is there after as many are added, among others.
  const few = [2**-53,1.3877787807814457e-16,1e-17,1e-14], parts = [...few,...few.map(part=>1-part),.3], colors = [0,0x1d3532,0x808080,0xc03020,0xffffff];
  const soft = (color,alpha,end)=>[{offset:0,color,alpha},{offset:1,color,alpha:end}], plain = i => [1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,parts[i],0];
  for (const ground of colors) {
    let step = 0;
    const shapes = [];
    await using view = await open(async scene=>{
      const {game,egret} = scene, texture = await game.browser.loadTexture('assets/a.png'), group = new egret.DisplayObjectContainer();
      shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
      colors.forEach((color,row)=>[
        (graphics,part)=>graphics.beginRadialGradientFill(20,20+30*row,14,soft(color,part,0)).drawCircle(20,20+30*row,14).endFill(),
        (graphics,part)=>graphics.beginLinearGradientFill(40,0,90,0,soft(color,part,.7)).drawRect(40,10+30*row,50,20).endFill(),
        (graphics,part)=>graphics.beginFill(color,.5).drawRect(100,10+30*row,50,20).endFill()
          .beginLinearGradientFill(105,0,145,0,soft(color^0xffff,part,1)).drawRect(105,12+30*row,40,16).endFill()
      ].forEach(draw=>shapes.push({draw,made:shape(scene,()=>{})})));
      const picture = new egret.Bitmap(texture);
      group.addChild(picture);
      group.addChild(shapes[1].made);
      game.browser.stage.addChild(group);
      shapes.push({draw(){[picture.alpha,group.renderEffect] = [parts[step],{colorMatrix:plain(step)}];},made:shape(scene,()=>{})});
    });
    // A shape that stays for a frame is made for the ground under it.
    for (;step<parts.length;step++) {
      for (const {draw,made} of shapes) draw(made.graphics.clear(),parts[step]);
      for (let i=0;i<3;i++) view.frame();
    }
  }
});

test('a frame that has no room for a second draw of its fills has one of each, and the next one that has room does not',async()=>{
  const told = [], many = 4000, wide = 60;
  let dots;
  await using view = await open(async scene=>{
    const texture = await scene.game.browser.textureFromPixels(2,2,new Uint8Array(16).fill(255));
    halves(scene,0,0xffffff);
    for (let i=0;i<wide;i++) shape(scene,graphics=>graphics.beginFill(0x24423f,.02).drawRect(0,0,320,200).endFill());
    dots = Array.from({length:many},(_,i)=>{
      const made = scene.game.browser.stage.addChild(new scene.egret.Bitmap(texture));
      made.x = i%320;
      return made;
    });
  },{onWarning:({code})=>told.push(code)});
  const count = ()=>drawsOf(view.frame()).length-2;
  assert.deepEqual([count(),count()],[many+wide,many+wide]);
  for (const dot of dots.slice(9)) dot.visible = false;
  assert.deepEqual([count(),count()],[9+2*wide,9+2*wide]);
  assert.deepEqual(told,[]);
});

test('shapes with many corners have two draws as far as the packet has room for them, and what covers most for its bytes comes first',async()=>{
  // Discs beside each other that are one shape, over two grounds.
  const discs = (scene,rows)=>shape(scene,graphics=>{
    graphics.beginFill(0x24423f,.5);
    for (let i=0;i<20*rows;i++) graphics.drawCircle(8+16*(i%20),8+16*Math.floor(i/20),7);
    graphics.endFill();
  });
  const told = [], blends = async(...all)=>{
    await using view = await open(scene=>{
      halves(scene);
      for (const rows of all) discs(scene,rows);
      shape(scene,graphics=>graphics.beginFill(0x24423f,.5).drawRect(0,0,320,200).endFill());
    },{onWarning:({code})=>told.push(code)});
    view.frame();
    return blendsOf(view.frame()).slice(2);
  };
  const two = ['multiply-factor','add-accumulate'];
  assert.deepEqual(await blends(2),[...two,...two]);
  assert.deepEqual(await blends(2,6),[...two,...two,...two]);
  assert.deepEqual(await blends(2,12),[...two,'normal',...two]);
  assert.deepEqual(told,[]);
});

test('a small fill that stays is told with its ground from the second frame on, and one that moves is not',async()=>{
  let made;
  await using view = await open(scene=>{
    shape(scene,graphics=>graphics.beginFill(0xffffff).drawRect(0,0,320,200).endFill());
    made = shape(scene,graphics=>graphics.beginFill(0x8fd3e8,.42).drawRect(0,0,7,7).endFill());
  });
  const page = mixed([255,255,255],0x8fd3e8,.42), apart = frame=>off(shownAt(frame,3.5,3.6),page), last = frame=>drawsOf(frame).at(-1);
  assert.ok(apart(view.frame())>5);
  const frame = view.frame();
  assert.ok(apart(frame)<1.5,String(apart(frame)));
  for (let i=0;i<70;i++) assert.equal(last(view.frame()),last(frame));
  for (let i=0;i<4;i++) {
    made.x += 1;
    assert.ok(apart(view.frame())>5);
  }
  assert.ok(apart(view.frame())<1.5);
});

test('the corners of a shape that cover nothing or all stay, and those between are for linear light',async()=>{
  let made;
  await using view = await open(scene=>{
    shape(scene,graphics=>graphics.beginFill(0x808080).drawRect(0,0,320,200).endFill());
    made = shape(scene,graphics=>graphics.lineStyle(2,0xe0a04a).beginFill(0x120e30,.75).drawRoundRect(10,10,120,40,20,20).endFill());
    const across = new scene.egret.Matrix();
    across.createGradientBox(40,40,0,180,80);
    shape(scene,graphics=>graphics.beginGradientFill('linear',[0xffffff,0xffffff,0xffffff],[0,.3,1],[0,128,255],across).drawCircle(200,100,20).endFill());
    shape(scene,graphics=>graphics.beginFill(0,.4).drawCircle(200,150,14).endFill()).alpha = .5;
  },{},false);
  const opacities = frame=>frame.commands.filter(({kind})=>kind==='mesh').map(({geometryIndex,opacity})=>{
    const {lightColors} = frame.geometries[geometryIndex];
    return [opacity,[...new Set(Array.from(lightColors.filter((_,i)=>i%4===3),value=>value.toFixed(3)))].sort()];
  });
  // A shape of one colour is made for a ground that is a step brighter than the one that it has.
  const frame = view.frame(), [panel,disc,shade] = opacities(frame), of = (color,opacity)=>opacityInLight(mean(color),opacity,.625);
  assert.deepEqual(panel,[1,[opacityInLight(mean(0x120e30),.75).toFixed(3),'1.000']]);
  assert.equal(disc[0],1);
  assert.deepEqual([disc[1][0],disc[1].at(-1)],['0.000','1.000']);
  assert.ok(disc[1].includes(of(0xffffff,.3).toFixed(3)),disc[1].join());
  assert.deepEqual(shade[1],[of(0,.4).toFixed(3)]);
  // What a shape covers as a whole is told with the ground that it has, a grey here.
  assert.ok(Math.abs(shade[0]*of(0,.4)-opacityInLight(0,.2,mean(0x808080)))<1e-6);
  const mesh = value=>value.geometries[value.commands.find(({kind})=>kind==='mesh').geometryIndex], still = mesh(view.frame());
  assert.equal(mesh(view.frame()),still);
  made.visible = false;
  assert.equal(opacities(view.frame()).length,2);
});

test('a soft circle looks as in a page over the ground that it has, and is one mesh for all its draws',async()=>{
  const color = 0x3c6ea0, places = [[0xd6edf1,80],[0x808080,240]], circles = [];
  const soft = (scene,x,y)=>shape(scene,graphics=>graphics.beginRadialGradientFill(x,y,60,
    [{offset:0,color,alpha:.5},{offset:1,color,alpha:0}]).drawCircle(x,y,60).endFill());
  const isCircle = ({kind})=>kind==='mesh';
  for (const isShared of [false,true]) {
    circles.length = 0;
    await using view = await open(scene=>{
      for (const [ground,x] of places) shape(scene,graphics=>graphics.beginFill(ground).drawRect(x-80,0,160,200).endFill());
      for (const [,x] of places) circles.push(isShared ? Object.assign(soft(scene,0,0),{x,y:100}) : soft(scene,x,100));
    });
    const frame = view.frame();
    if (isShared) {
      const meshOf = frame=>frame.commands.filter(isCircle).map(({geometryIndex})=>frame.geometries[geometryIndex]), [mesh,other] = meshOf(frame);
      assert.equal(mesh,other);
      const [one,two] = frame.commands.filter(isCircle).map(({opacity})=>opacity);
      assert.ok(one>.95&&two<one,[one,two].join());
      // It stays the same for as long as its grounds are near to those that it had.
      circles[0].x += 15;
      assert.deepEqual(meshOf(view.frame()),[mesh,mesh]);
      continue;
    }
    for (const [ground,x] of places) for (const far of [0,15,30,45]) {
      const part = .5*(1-far/60), page = codes(color).map((code,i)=>255*(code*part+codes(ground)[i]*(1-part))), player = shownAt(frame,x+far+.3,100.2);
      // One opacity is right for the mean of the three codes.
      const off = Math.abs(page.reduce((sum,value,i)=>sum+value-player[i],0))/3;
      assert.ok(off<3,[ground.toString(16),far,off,page,player].join(' '));
    }
  }
});

test('a gradient looks in a player as in a page all along it, and not at its two ends only',async()=>{
  const wide = 256, codeOf = {fades:0,glows:1};
  for (const [kind,code] of Object.entries(codeOf)) for (const blendSpace of ['srgb','linear']) {
    await using view = await open(scene=>{
      const across = new scene.egret.Matrix();
      across.createGradientBox(wide,100,0,0,0);
      shape(scene,graphics=>graphics.beginFill(0x405068).drawRect(0,0,320,200).endFill());
      const made = shape(scene,graphics=>graphics.beginGradientFill('linear',[code*0xffffff,code*0xffffff],[0,.8],[0,255],across).drawRect(0,0,wide,100).endFill());
      if (kind==='glows') made.sharedMaterial = scene.egret.createSharedMaterial2D({blend:'add-accumulate'});
    },{blendSpace});
    // What a shape is drawn over is known once it comes again.
    view.frame();
    const frame = view.frame();
    const off = Math.max(...Array.from({length:60},(_,i)=>{
      const x = 4.2*i+1.3, alpha = .8*x/wide, page = kind==='glows' ? Math.min(255,0x50+255*alpha) : 0x50*(1-alpha);
      return Math.abs(shownAt(frame,x,40.7)[1]-page);
    }));
    assert.ok(blendSpace==='srgb' ? off<8 : off>15,[kind,blendSpace,off].join());
  }
});

test('a picture that fades looks in a player as in a page over one ground, and nearly so over others and without tints',async()=>{
  for (const ground of [0,0x18243c,0x7090a0,0xe8e0c8,0xffffff]) for (const color of [0x285ac8,0xf0c070,0x101010,0xffffff]) for (const opacity of [.25,.5,.8]) {
    const page = mixed(codes(ground).map(code=>255*code),color,opacity), label = [ground.toString(16),color.toString(16),opacity];
    const build = isWhole=>async scene=>{
      if (isWhole) shape(scene,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200).endFill());
      else halves(scene,ground,ground^0xffffff);
      const dots = Uint8Array.from({length:64},(_,i)=>[...codes(color).map(code=>255*code),255][i%4]);
      const made = scene.game.browser.stage.addChild(new scene.egret.Bitmap(await scene.game.browser.textureFromPixels(4,4,dots)));
      Object.assign(made,{x:100,y:50,width:80,height:80,alpha:opacity});
    };
    await using view = await open(build(true));
    const frame = view.frame();
    assert.equal(drawsOf(frame).length,2);
    assert.ok(off(shownAt(frame,130,90),page)<1.5,[...label,shownAt(frame,130,90),page].join());
    const [last] = drawsOf(view.frame()).slice(-1);
    assert.equal(drawsOf(view.frame()).at(-1),last);
    // Where there is more than one ground, or a player has no tint, it is one opacity for three codes.
    for (const [isWhole,tint] of [[true,false],[false,true]]) {
      await using other = await open(build(isWhole),{},tint);
      const given = other.frame();
      assert.equal(drawsOf(given).length,isWhole ? 2 : 3);
      assert.ok(off(shownAt(given,130,90),page)<(isWhole ? 30 : 60),[...label,isWhole,shownAt(given,130,90),page].join());
    }
  }
});

test('the soft dots of a picture get the opacity for linear light, and words do not',async()=>{
  const color = [40,90,200], dots = [[...color,255],[...color,128],[0,0,0,60],[0,0,0,0]].flat();
  for (const blendSpace of ['srgb','linear']) {
    const isPage = blendSpace==='srgb', of = (value,opacity)=>isPage ? opacityInLight(value,opacity) : opacity;
    let picture;
    await using view = await open(async({game,egret})=>{
      picture = new egret.Bitmap(await game.browser.textureFromPixels(4,1,Uint8Array.from(dots)));
      game.browser.stage.addChild(picture);
      picture.width = picture.height = 60;
      game.text('words',{x:100,y:100,size:20});
    },{blendSpace});
    const isOwn = source=>source.width===4&&source.height===1;
    const drawn = ()=>{
      const {commands,regions,pages} = view.frame();
      return commands.find(({kind,regionIndex})=>kind==='image'&&isOwn(pages[regions[regionIndex].pageIndex].source));
    };
    assert.equal(drawn().opacity,1);
    picture.alpha = .5;
    const {opacity} = drawn();
    assert.ok(isPage ? opacity<.4 : opacity===.5,String(opacity));

    const pages = view.session.currentPages(), own = pages.find(({source})=>isOwn(source));
    assert.equal(view.session.currentPages(),pages);
    const given = own.pixels();
    dots.forEach((value,i)=>assert.ok(i%4<3 ? given[i]===value : Math.abs(given[i]-255*of((dots[i-3]+dots[i-2]+dots[i-1])/765,value/255))<=4,i+': '+given[i]));
    // Words are drawn by the player as its own mixing needs them.
    const words = pages.filter(({slot})=>slot>=192);
    assert.ok(words.length>0);
    for (const page of words) assert.deepEqual(page.pixels(),copyImageData2DPixels(page.source));
  }
});

test('a group that the colour matrix of its effect makes half there looks in a player nearly as in a page over its ground',async()=>{
  const matrix = [.42,.1,.05,0,6,.12,.26,.05,0,0,.1,.08,.2,0,0], colors = [[90,130,70],[60,50,150]], ground = codes(0xf6d488);
  let group, inner;
  await using view = await open(async({game,egret})=>{
    const {stage} = game.browser, add = async(parent,color,x)=>Object.assign(parent.addChild(new egret.Bitmap(
      await game.browser.textureFromPixels(4,4,Uint8Array.from({length:64},(_,i)=>[...color,255][i%4])))),{x,y:40,scaleX:20,scaleY:20});
    shape({game,egret},graphics=>graphics.beginFill(0xf6d488).drawRect(0,0,320,200).endFill());
    group = stage.addChild(new egret.Sprite());
    inner = group.addChild(new egret.Sprite());
    await add(inner,colors[0],40);
    await add(group,colors[1],140);
  });
  const entered = ()=>view.frame().commands.filter(({reason})=>reason==='effect-enter');
  const seen = colors.map(color=>[0,5,10].map(row=>(color.reduce((sum,value,i)=>sum+matrix[row+i]*value,matrix[row+4]))/255));
  for (const alpha of [.94,.6,.25]) {
    group.renderEffect = {colorMatrix:[...matrix,0,0,0,alpha,0]};
    const [command] = entered(), given = command.effect.colorMatrix[18];
    assert.deepEqual(command.effect.colorMatrix.filter((_,i)=>i!==18),[...matrix,0,0,0,0]);
    const most = cover=>Math.max(...seen.flatMap(color=>color.map((code,i)=>
      255*Math.abs(toCode(toLight(code)*cover+toLight(ground[i])*(1-cover))-code*alpha-ground[i]*(1-alpha)))));
    assert.ok(most(given)<9&&most(given)<most(alpha)/2,[alpha,given,most(given),most(alpha)].join());
  }
  // What is in another group is over what is under that one, and an effect that covers all stays as it is.
  group.renderEffect = {colorMatrix:[...matrix,0,0,0,1,0]};
  inner.renderEffect = {colorMatrix:[...matrix,0,0,0,.5,0]};
  const [outer,own] = entered().map(({effect})=>effect.colorMatrix[18]);
  assert.equal(outer,1);
  const [mean,under] = [seen[0],ground].map(color=>color.reduce((sum,code)=>sum+code)/3);
  assert.ok(Math.abs(own-opacityInLight(mean,.5,under))<.02,String(own));
});

test('each soft dot is told from the clear and the solid ones, in a large picture from a look at it here and there',async()=>{
  const wide = 300, few = new Uint8Array(4*256*8), many = new Uint8Array(4*wide*wide), rare = new Uint8Array(4*wide*wide);
  // All the opacities, of eight colours from a dark to a bright one.
  for (let i = 0; i < few.length/4; i++) few.set([(i>>8)*36,i*7%256,(i>>8)*31,i%256],4*i);
  for (let i = 0; i < wide*wide; i++) for (const dots of [many,rare]) dots.set([i%256,255,i%7*40,i%3 ? 255 : 0],4*i);
  for (const i of [1,62,61*700,wide*wide-1]) many.set([250,240,230,128],4*i);
  rare.set([250,240,230,128],4*62);
  const pictures = [[256,8,few],[wide,wide,many],[wide+1,wide,Uint8Array.from({length:4*(wide+1)*wide},(_,i)=>rare[i]??0)]];
  await using view = await open(async({game,egret})=>{
    for (const [width,height,dots] of pictures) game.browser.stage.addChild(new egret.Bitmap(await game.browser.textureFromPixels(width,height,dots)));
  });
  view.frame();
  for (const [width,height,dots] of pictures) {
    const given = view.session.currentPages().find(({source})=>source.width===width&&source.height===height).pixels(), wanted = dots.slice();
    if (width!==wide+1) for (let at = 0; at < dots.length; at += 4) if (dots[at+3]>0&&dots[at+3]<255) {
      const grey = Math.floor((dots[at]+dots[at+1]+dots[at+2]+25)/51)/15;
      wanted[at+3] = Math.round(255*opacityInLight(grey,dots[at+3]/255));
    }
    assert.ok(Buffer.from(given).equals(Buffer.from(wanted)),`${width}x${height}`);
  }
});

test('a page that draws the frames itself gets them as they were captured, for the way in which it mixes colours',async()=>{
  const {host,open:start,elapse} = fixture('2d',({play,egret})=>play({...design,setup:game=>{
    shape({game,egret},graphics=>graphics.beginFill(0x080a1a,.62).drawRect(0,0,320,200).endFill());
  }}));
  // Such a host tells what it can when it opens a game, and no native player stands behind it.
  const all = host.sharedGameCapabilities;
  delete host.sharedGameCapabilities;
  for (const [mixes,recipe] of [[['ui.srgbBlend'],'egret.srgb-pma/1'],[[],'egret.linear-srgb-pma/1']]) {
    const session = await start({capabilities:[...all,...mixes],present:frame=>frame});
    elapse(20);
    const frame = session.present(1), {opacity,fillAlpha} = frame.commands.find(({kind})=>kind==='rect');
    assert.deepEqual([frame.colorRecipe,opacity*fillAlpha],[recipe,.62]);
    assert.equal(session.present(1),frame);
    await session.close();
  }
});
