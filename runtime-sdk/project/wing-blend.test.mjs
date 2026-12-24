// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {opacityInLight,wingBlend} from './wing-blend.mjs';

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

/** The three codes that a player shows at a point of the stage, for a frame of rectangles and shapes that stand where they are drawn. */
function shownAt({commands,materials,geometries},x,y) {
  let light = [0,0,0];
  for (const {kind,rect,geometryIndex,materialIndex,opacity,fillColor,fillAlpha} of commands) {
    if (kind==='barrier') continue;
    const {blend,light:tint} = materials[materialIndex], draw = color=>{
      const alpha = color[3]*tint[3]*opacity;
      light = light.map((under,i)=>{
        const own = color[i]*tint[i]*alpha;
        return blend==='add-accumulate' ? under+own : own*(blend==='multiply-factor' ? under : 1)+under*(1-alpha);
      });
    };
    if (kind==='rect') {
      if (x>rect.x&&y>rect.y&&x<rect.x+rect.width&&y<rect.y+rect.height) draw([...codes(fillColor).map(toLight),fillAlpha]);
      continue;
    }
    const {positions:p,indices,lightColors} = geometries[geometryIndex];
    for (let i=0;i<indices.length;i+=3) {
      const [a,b,c] = indices.slice(i,i+3), area = (p[2*b]-p[2*a])*(p[2*c+1]-p[2*a+1])-(p[2*c]-p[2*a])*(p[2*b+1]-p[2*a+1]);
      const u = ((p[2*b]-x)*(p[2*c+1]-y)-(p[2*c]-x)*(p[2*b+1]-y))/area, v = ((p[2*c]-x)*(p[2*a+1]-y)-(p[2*a]-x)*(p[2*c+1]-y))/area;
      if (Math.min(u,v,1-u-v)>=0) draw([0,1,2,3].map(j=>u*lightColors[4*a+j]+v*lightColors[4*b+j]+(1-u-v)*lightColors[4*c+j]));
    }
  }
  return light.map(value=>255*toCode(Math.min(1,value)));
}
const drawsOf = ({commands})=>commands.filter(({kind})=>kind!=='barrier');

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

test('the fills of a game that mixes colours by their codes are given to the player for linear light',async()=>{
  const veil = scene=>shape(scene,graphics=>graphics.beginFill(0x080a1a,.62).drawRect(0,0,30,30).endFill());
  const near = (actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' '+expected);
  let made;
  await using view = await open(scene=>{made = veil(scene);});
  const [rect] = view.frame().commands.filter(({kind})=>kind==='rect');
  near(rect.opacity*rect.fillAlpha,opacityInLight(mean(0x080a1a),.62));
  assert.ok(rect.opacity>.8);
  // The encoder keeps the bytes of a command that is the same object as in the frame before.
  assert.equal(view.frame().commands.find(({kind})=>kind==='rect'),rect);
  made.alpha = .5;
  const fading = view.frame().commands.find(({kind})=>kind==='rect');
  near(fading.opacity*fading.fillAlpha,opacityInLight(mean(0x080a1a),.31));
  await using plain = await open(veil,{blendSpace:'linear'});
  const kept = plain.frame().commands.find(({kind})=>kind==='rect');
  near(kept.opacity*kept.fillAlpha,.62);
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
      shape(scene,graphics=>graphics.beginFill(0).drawRect(0,0,320,200).endFill());
      shape(scene,graphics=>graphics.beginFill(color,opacity).drawRect(0,0,320,200).endFill());
    });
    const off = shownAt(view.frame(),100,100).map((code,i)=>code-255*codes(color)[i]*opacity);
    assert.ok(Math.min(...off)>=-1e-9&&Math.max(...off)<=most,[color.toString(16),opacity,off].join());
  }
});

test('a fill is one draw where it is small, black, over itself, in the group of an effect, or where a player has no tint',async()=>{
  const blends = frame=>drawsOf(frame).map(({materialIndex})=>frame.materials[materialIndex].blend);
  const fill = (scene,color,opacity,{width,height}=design)=>shape(scene,graphics=>graphics.beginFill(color,opacity).drawRect(0,0,width,height).endFill());
  await using view = await open(scene=>{
    fill(scene,0x24423f,.5,{width:30,height:30});
    fill(scene,0,.5);
    fill(scene,0x24423f,.5).renderEffect = {blurRadius:2};
    fill(scene,0x24423f,1);
    fill(scene,0x24423f,.5);
  });
  assert.deepEqual(blends(view.frame()),['normal','multiply-factor','normal','normal','multiply-factor','add-accumulate']);
  await using older = await open(scene=>{fill(scene,0x24423f,.5);},{},false);
  assert.deepEqual(blends(older.frame()),['normal']);
  // What one disc adds would be there twice where the other one covers it.
  const discs = distance=>open(scene=>{
    shape(scene,graphics=>graphics.beginFill(0xf0e0c0,.8).drawCircle(60,100,40).drawCircle(60+distance,100,40).endFill());
  });
  await using over = await discs(50);
  assert.deepEqual(blends(over.frame()),['normal']);
  await using beside = await discs(90);
  assert.deepEqual(blends(beside.frame()),['multiply-factor','add-accumulate']);
  // The stage of a game with a world is drawn over it, and has no ground of its own.
  await using authored = await open(scene=>{fill(scene,0x24423f,.5);},{blendSpace:'linear'});
  assert.deepEqual(blends(wingBlend(true)({...authored.frame(),clearAlpha:0,outputAlpha:'premultiplied'})),['multiply-factor','add-accumulate']);
});

test('a small fill of a strong colour is two draws as well, up to so many of a frame',async()=>{
  const draws = async(count,color=0x00ff00)=>{
    await using view = await open(scene=>{
      shape(scene,graphics=>graphics.beginFill(0x18243c).drawRect(0,0,320,200).endFill());
      for (let i=0;i<count;i++) shape(scene,graphics=>graphics.beginFill(color,.5).drawRoundRect(20+i%10*28,20+30*Math.floor(i/10),20,20,8,8).endFill());
    });
    const frame = view.frame();
    return {count:drawsOf(frame).length-1,codes:shownAt(frame,33.1,27.3)};
  };
  const few = await draws(1), many = await draws(49);
  assert.deepEqual([few.count,(await draws(48)).count,many.count,(await draws(1,0x24423f)).count],[2,96,49,1]);
  const apart = codes => Math.max(...codes.map((code,i)=>Math.abs(code-[12,145.5,30][i])));
  assert.ok(apart(few.codes)<6&&apart(many.codes)>40,String([few.codes,many.codes]));
});

test('a shape and the line around it are two draws each, one over the other, and one for a colour that covers all',async()=>{
  const open2 = (fill,line,color=0x18243c)=>open(scene=>{
    shape(scene,graphics=>graphics.beginFill(color).drawRect(0,0,320,200).endFill());
    shape(scene,graphics=>graphics.lineStyle(8,0xff0000,line).beginFill(0x00ff00,fill).drawRect(40,40,60,40).endFill());
  });
  const blends = frame=>drawsOf(frame).slice(1).map(({materialIndex})=>frame.materials[materialIndex].blend), two = ['multiply-factor','add-accumulate'];
  const mix = (under,color,opacity)=>under.map((code,i)=>code*(1-opacity)+255*codes(color)[i]*opacity), ground = codes(0x18243c).map(code=>255*code);
  for (const [fill,line,expected] of [[.5,.5,[...two,...two]],[1,.4,['normal',...two]],[.5,1,[...two,'normal']],[1,1,['normal']]]) {
    await using view = await open2(fill,line);
    const frame = view.frame(), inside = mix(ground,0x00ff00,fill);
    assert.deepEqual(blends(frame),expected);
    // Beside the line, under its inner half, and under its outer one.
    for (const [x,y,page] of [[61.3,57.1,inside],[61.3,42.1,mix(inside,0xff0000,line)],[61.3,37.7,mix(ground,0xff0000,line)]]) {
      const off = shownAt(frame,x,y).map((code,i)=>Math.abs(code-page[i]));
      assert.ok(Math.max(...off)<24,[fill,line,y,shownAt(frame,x,y),page].join());
    }
  }
  // More colours than a shape and its lines have stay as they are.
  await using many = await open(scene=>{
    shape(scene,graphics=>{for (let i=0;i<5;i++) graphics.beginFill([0xff0000,0x00ff00][i%2],.5).drawRoundRect(40*i,40,30,40,8,8).endFill();});
  });
  assert.deepEqual(drawsOf(many.frame()).map(({materialIndex})=>many.frame().materials[materialIndex].blend),['normal']);
});

test('a frame that has no room for a second draw of its fills has one of each, and the next one that has room does not',async()=>{
  const told = [], many = 4000, wide = 60;
  let dots;
  await using view = await open(async scene=>{
    const texture = await scene.game.browser.textureFromPixels(2,2,new Uint8Array(16).fill(255));
    for (let i=0;i<wide;i++) shape(scene,graphics=>graphics.beginFill(0x24423f,.1).drawRect(0,0,320,200).endFill());
    dots = Array.from({length:many},(_,i)=>{
      const made = scene.game.browser.stage.addChild(new scene.egret.Bitmap(texture));
      made.x = i%320;
      return made;
    });
  },{onWarning:({code})=>told.push(code)});
  const count = ()=>drawsOf(view.frame()).length;
  assert.deepEqual([count(),count()],[many+wide,many+wide]);
  for (const dot of dots.slice(9)) dot.visible = false;
  assert.deepEqual([count(),count()],[9+2*wide,9+2*wide]);
  assert.deepEqual(told,[]);
});

test('the corners of a shape that cover nothing or all stay, and those between are for linear light',async()=>{
  let made;
  await using view = await open(scene=>{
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
  const frame = view.frame(), [panel,disc,shade] = opacities(frame), of = (color,opacity)=>opacityInLight(mean(color),opacity);
  assert.deepEqual(panel,[1,[of(0x120e30,.75).toFixed(3),'1.000']]);
  assert.equal(disc[0],1);
  assert.deepEqual([disc[1][0],disc[1].at(-1)],['0.000','1.000']);
  assert.ok(disc[1].includes(of(0xffffff,.3).toFixed(3)),disc[1].join());
  assert.deepEqual(shade[1],[of(0,.4).toFixed(3)]);
  assert.ok(Math.abs(shade[0]*of(0,.4)-of(0,.2))<1e-6);
  const mesh = value=>value.geometries[value.commands.find(({kind})=>kind==='mesh').geometryIndex];
  assert.equal(mesh(view.frame()),mesh(frame));
  made.visible = false;
  assert.equal(opacities(view.frame()).length,2);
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

test('a picture that is half there, and the soft dots of one, get the opacity for linear light',async()=>{
  const color = [40,90,200], dots = [[...color,255],[...color,128],[0,0,0,60],[0,0,0,0]].flat(), grey = 330/765;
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
    const half = drawn();
    // Three of the four dots cover something: the mean of what they show is what counts.
    const shown = (grey*(255+128))/(255+128+60);
    assert.ok(Math.abs(half.opacity-of(shown,.5))<.02,half.opacity+' '+of(shown,.5));
    assert.equal(drawn(),half);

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
